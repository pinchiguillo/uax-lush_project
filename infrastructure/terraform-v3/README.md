# infra_almacenes · Terraform v3

Implementa el diagrama `INFRA-INGENIERIA DE SOFTWARE.png`:

```
Usuarios -> Cloudflare (DNS, TLS, WAF) -> túnel -> ECS Fargate [app Django + cloudflared]  (subred privada + NACL + SG)
                                                      |-> ElastiCache + RDS                (subred de datos + NACL + SG)
                                                      '-> NAT gateway (subred pública) -> Internet gateway (solo salida)
Servicios: Cognito, IAM, Secrets Manager (+KMS), CloudWatch (+SNS), Auto scaling, S3 + Glacier, ECR
```

## Estructura

```
modules/
  platform/     une todos los módulos (el único código que cambia de un entorno a otro son los valores)
  network/      VPC 172.16.0.0/16, subred pública (NAT), privada (app) y de datos, route tables, NACL, VPC endpoints
  security/     security groups de mínimo privilegio (app sin entrada; RDS y caché solo aceptan a la app)
  secrets/      clave KMS + token del túnel en Secrets Manager
  ecr/          repositorios app y backup (cifrados, escaneo al subir, limpieza de imágenes antiguas)
  cognito/      user pool, login gestionado, app client OAuth2, grupos
  database/     RDS PostgreSQL 16 cifrado, contraseña gestionada por RDS, copias diarias
  cache/        ElastiCache Valkey con TLS y token AUTH
  ecs_cluster/  cluster + roles IAM de ejecución y de tarea
  app_service/  servicio Fargate (app + cloudflared) con auto scaling 2-6
  backup/       bucket S3 (Deep Archive) + tarea pg_dump + EventBridge Scheduler semanal
  monitoring/   SNS + alarmas CloudWatch
envs/
  floci/        provider apuntando a Floci (http://localhost:4566)
  aws/          provider real (eu-west-1), con default_tags y backend S3 opcional
backup-image/   Dockerfile y script de la copia semanal
scripts/        probar-floci.sh
```

## Qué cambia respecto a la versión anterior

| Antes | Ahora |
|---|---|
| Sin NACL | NACL en la subred privada y en la de datos |
| Sin ECR | Repositorios `almacenes/app` y `almacenes/backup` |
| Salida por IPv6 sin NAT (por defecto) | Subred pública + NAT + Internet gateway, como el diagrama |
| VPC 10.0.0.0/16 | VPC 172.16.0.0/16, como las route tables del diagrama |
| ElastiCache en la subred de la app | ElastiCache y RDS en la subred de datos, cada uno con su propio security group |
| App con salida total a Internet | Salida solo a 443, túnel (7844), DNS, PostgreSQL y Valkey |
| Un módulo repetido en cada entorno | Un módulo `platform` compartido; los entornos solo ponen valores |
| Protección de borrado a mano | Un interruptor `protect_data` (false en Floci, true en AWS) |

Buenas prácticas aplicadas: versiones de providers fijadas, variables con descripción y validación,
`default_tags`, secretos solo por variable de entorno, cifrado con KMS en todo, S3 con bloqueo público y solo HTTPS,
IAM de mínimo privilegio, `.gitignore` (el `.terraform.lock.hcl` sí se versiona).

## Probar en Floci

Necesitas Docker, Terraform 1.6 o superior y AWS CLI v2. Todo desde `infra_v3`:

```bash
docker compose up -d
docker build -t almacenes-backup:1 backup-image
cd envs/floci
cp terraform.tfvars.example terraform.tfvars
terraform init
terraform plan
terraform apply
cd ../..
./scripts/probar-floci.sh
```

Si Floci da error con `aws_network_acl`, pon `enable_nacls = false` en `terraform.tfvars` y repite el `apply`.

Para borrar todo: `terraform destroy` y `docker compose down`.

Para usar las credenciales de Floci en tu terminal:
`export AWS_ACCESS_KEY_ID=test AWS_SECRET_ACCESS_KEY=test AWS_DEFAULT_REGION=us-east-1`

### Lanzar la copia semanal ahora

```bash
cd envs/floci
aws --endpoint-url http://localhost:4566 ecs run-task --cluster almacenes \
  --task-definition almacenes-backup --launch-type FARGATE \
  --network-configuration "awsvpcConfiguration={subnets=[$(terraform output -raw private_subnet_id)],securityGroups=[$(terraform output -raw app_sg_id)]}"
aws --endpoint-url http://localhost:4566 s3 ls s3://almacenes-backups-000000000000/rds/
```

### Subir una imagen al ECR de Floci

```bash
cd envs/floci
terraform output ecr_repository_urls
aws --endpoint-url http://localhost:4566 ecr get-login-password | docker login --username AWS --password-stdin <host de la url>
docker tag almacenes-django:dev <url del repositorio app>:dev
docker push <url del repositorio app>:dev
```

Luego pon esa URL en `app_image` dentro de `terraform.tfvars` y haz `terraform apply`.

## Cloudflare y AWS real

- **Túnel:** crea un túnel en Cloudflare Zero Trust, copia el token y úsalo con
  `export TF_VAR_cloudflare_tunnel_token="eyJh..."`; en `terraform.tfvars` pon `enable_tunnel = true`.
  En el túnel, el *public hostname* apunta a `http://localhost:<puerto de la app>`.
- **AWS real:** en `envs/aws` crea un `terraform.tfvars` con `app_hostname`, `app_image`, `backup_image` y `alarm_email`,
  y descomenta el `backend "s3"` de `versions.tf` para guardar el estado en remoto.
  `terraform apply` crea RDS con protección de borrado: para destruir, cambia `protect_data` a `false` en `envs/aws/main.tf`.

## Notas de Floci

- La red no se enruta: NAT, IGW, NACL y endpoints son registros. Los contenedores salen a Internet por Docker.
- ElastiCache devuelve `localhost:6379`; desde las tareas se llega por la IP del contenedor de Floci.
- Las transiciones de ciclo de vida de S3 se guardan pero no se aplican; la copia ya se sube con clase DEEP_ARCHIVE.
- El correo de las alarmas (SNS) no sale de verdad.
- **Los contenedores de una tarea no comparten red** (en Fargate sí). `cloudflared` no llega al backend por
  `localhost`, así que en Floci la ruta del túnel apunta a `http://lush-backend:8000`. El servicio de systemd
  `lush-tunnel-alias` (`scripts/lush-tunnel-alias.sh` y `.service`) conecta cada contenedor `app` a la red
  `lush-tunnel` con el alias `lush-backend`, y cada `cloudflared` a esa misma red, en cuanto Floci los
  arranca. Así sobrevive a redespliegues y a reinicios de la VM. Es una red añadida: no toca la conexión del
  backend con Postgres y Valkey. Instalación en la VM:

  ```bash
  sudo install -m 0755 scripts/lush-tunnel-alias.sh /usr/local/bin/
  sudo install -m 0644 scripts/lush-tunnel-alias.service /etc/systemd/system/
  sudo systemctl daemon-reload && sudo systemctl enable --now lush-tunnel-alias
  journalctl -u lush-tunnel-alias   # una línea por contenedor conectado
  ```

## Entorno develop-floci: la VM `lush-deploy` (#141, #142)

Es un entorno de desarrollo: Floci en la VM, publicado por el túnel `lush` de Cloudflare.

| Hostname | Destino | Qué es |
| --- | --- | --- |
| `https://lush-api.routes.dcs.codes` | `http://lush-backend:8000` | API del backend (tareas de ECS) |
| `https://lush-cognito.routes.dcs.codes` | Worker `lush-cognito-floci` → `http://floci:4566` | Cognito para los frontends |

**Worker de Cognito (solo develop-floci).** En AWS el frontend llama directamente al Cognito público de
Amazon. Floci no lo emula: no está publicado, no responde a la petición previa de CORS (`OPTIONS` da 405) y su
`4566` es la API entera de AWS sin autenticación real (Secrets Manager, ECS, `Admin*`...). El Worker
(`cognito-worker/worker.js`) va delante de la ruta del túnel: contesta el `OPTIONS`, añade CORS para los
frontends y solo deja pasar las operaciones que usa `auth/` y las claves públicas (JWKS); el resto da 403.
La ruta del túnel envía `Host: localhost:4566`, que es como Floci elige Cognito. No existe en AWS ni en Terraform.

- **Desplegarlo:** en el panel de Cloudflare, Workers → `lush-cognito-floci` → Edit code (pegar
  `worker.js`) → Deploy. Ruta del Worker: `lush-cognito.routes.dcs.codes/*` en la zona `dcs.codes`. La URL
  `workers.dev` está desactivada. Crear la ruta del Worker **antes** que la del túnel: sin él, Floci quedaría
  expuesto entero.
- **Altas:** `cognito_allow_self_signup = true` solo en Floci. El correo de verificación no sale: Floci lo
  guarda en su SES emulado, `GET http://localhost:4566/_aws/ses` en la VM (o por túnel SSH).
- **Datos de prueba:** `sudo scripts/seed-floci.sh <correo>` en la VM crea el usuario en Cognito y la
  organización de demostración. Rol de backoffice: `docker exec <tarea app> python manage.py grant_staff <correo> admin`.
- **Frontends en local contra este entorno:** `VITE_API_URL=https://lush-api.routes.dcs.codes`,
  `VITE_COGNITO_ENDPOINT=https://lush-cognito.routes.dcs.codes/` y el `client_id` del pool, en los puertos
  5290 (app), 5291 (backoffice) y 5292 (auth), que son los orígenes que admiten el Worker y el CORS de la API.

### Backend

- API: `https://lush-api.routes.dcs.codes` (túnel `lush` de Cloudflare, ruta a `http://lush-backend:8000`).
- Imagen: se sube al registry de Floci por túnel SSH (ver «Registry» en el README de la raíz):
  `ssh -fN -L 5100:127.0.0.1:5100 lush-deploy` y
  `make push-backend PUBLISH_REGISTRY=localhost:5100/000000000000/us-east-1/almacenes BACKEND_REPO=app`.
  En `terraform.tfvars`, `app_image = "localhost:5100/000000000000/us-east-1/almacenes/app:<VERSION>"`.
- `terraform apply` se ejecuta en la VM con el estado de `~flavii/infra_v3/envs/floci`. El token del túnel
  está en `envs/floci/tunnel.auto.tfvars` de la VM (permisos 600, fuera de Git; `*.auto.tfvars` está en el
  `.gitignore`). Ya estaba en texto plano en el `terraform.tfstate`, que guarda el valor del secreto.
- Comprobación: `curl https://lush-api.routes.dcs.codes/health` (200) y `/health/deep` (todo en `ok`).
