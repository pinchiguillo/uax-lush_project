# cognito-local

Emulador local del user pool de Cognito (`jagregory/cognito-local`) para probar el
login de punta a punta sin AWS. Lo levanta `make up` dentro del stack de
`infrastructure/compose.yml` y publica su puerto en `127.0.0.1`.

| | Valor |
|---|---|
| Endpoint | `http://localhost:9102` (desde el stack, `http://cognito-local:9229`) |
| User pool id | `local_lush` |
| App client id | `lushlocalclient00001` |
| Issuer de los tokens | `http://localhost:9102/local_lush` |
| JWKS | `http://localhost:9102/local_lush/.well-known/jwks.json` |

El puerto publicado es `COGNITO_LOCAL_PORT` (9102 por defecto; no el 9229 habitual de
cognito-local, que es también el del inspector de Node y de workerd). El `config.json`
se genera en cada arranque con `IssuerDomain` = `http://localhost:COGNITO_LOCAL_PORT`,
así que el `iss` de los tokens sigue al puerto, igual que `COGNITO_ISSUER` en la API.

## Cuenta de prueba

Sembrada ya confirmada en `db/local_lush.json`:

| Correo | Contraseña | sub |
|---|---|---|
| `claude@lush.test` | `claude@1` | `c1a0de00-0000-4000-8000-000000000001` |

Solo existe en cognito-local.

## Qué emula y qué no

- Sí: alta, login con usuario y contraseña (`USER_PASSWORD_AUTH`), refresco de
  tokens, `GetUser`, `Admin*` y JWKS propio.
- El refresco con `GetTokensFromRefreshToken`, el que usa Amplify 6.22 o posterior,
  no lo implementa cognito-local. Lo pone `refresh-shim.js`, que escucha en el 9229 y
  lo traduce a `InitiateAuth` con `REFRESH_TOKEN_AUTH`. Dentro del contenedor el shim
  escucha en el 9229 y cognito-local queda detrás, en `127.0.0.1:9230`.
- No: SRP (el cliente tiene que usar `USER_PASSWORD_AUTH`), hosted UI, proveedores
  externos ni envío de correos.

Las altas nuevas quedan `UNCONFIRMED`. El código de confirmación del alta y el de
recuperación de contraseña salen en `docker compose -f infrastructure/compose.yml logs cognito-local`.

`auth/` usa estas operaciones con `fetch`: `InitiateAuth` (`USER_PASSWORD_AUTH` y
`REFRESH_TOKEN_AUTH`), `RespondToAuthChallenge`, `ForgotPassword`, `ConfirmForgotPassword`,
`SignUp`, `ConfirmSignUp`, `ResendConfirmationCode` y `RevokeToken`. No usa `GlobalSignOut`
(cognito-local no lo tiene).
La 5.3.0 sí trae `/oauth2`, pero no se usa: el cliente no tiene `CallbackURLs`.

La 5.3.0 no implementa `ResendConfirmationCode`: responde «Unsupported x-amz-target header»
y el registro se traga el error a propósito. En local, registrarse con un correo que ya tiene
cuenta no reenvía ningún código ni muestra ningún error. No es un fallo de `auth/`: Cognito
sí tiene esa operación.

## Datos

El seed se copia al volumen `cognitodata` solo si el fichero no existe, así que las
altas sobreviven a `make down`/`make up`. Para volver al seed, con el stack parado:
`docker volume rm infrastructure_cognitodata` (o `make clear`, que borra todo).
