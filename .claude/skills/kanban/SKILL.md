---
name: kanban
description: Mueve issues entre las columnas del tablero "Kanban uax-lush_project" (TODO, In Development, In Revision, Next Release, Done), crea la rama de un issue y comenta en él. Úsala al empezar un issue, abrir su PR, fusionarlo en develop o llevarlo a main.
---

# Kanban del repositorio

Tablero `Kanban uax-lush_project` del usuario `pinchiguillo`, repositorio `pinchiguillo/uax-lush_project`.

## IDs del tablero

| Dato | Valor |
|---|---|
| Proyecto (número 4, owner `pinchiguillo`) | `PVT_kwHOA5R95s4BoCsS` |
| Campo Status | `PVTSSF_lAHOA5R95s4BoCsSzhmkj7c` |
| TODO | `f75ad846` |
| In Development | `47fc9ee4` |
| In Revision | `94531c69` |
| Next Release | `1db18071` |
| Done | `98236657` |

Si el tablero cambia, vuelve a consultarlos (solo lectura):

```bash
gh project field-list 4 --owner pinchiguillo --format json
```

## Cuándo mover cada issue

| Momento | Columna |
|---|---|
| Se empieza a trabajar (se crea la rama) | In Development |
| Se abre el PR a `develop` | In Revision |
| El PR se fusiona en `develop` | Next Release |
| El cambio llega a `main` en una release | Done |

## Pasos

1. Crear la rama desde el issue (sale de `develop`; para un hotfix usa `hotfix/<n>-<slug>`):

```bash
gh issue develop <n> --base develop --name feature/<n>-<slug> --checkout
```

2. Buscar el ID del item del issue en el tablero (no es el número del issue):

```bash
gh project item-list 4 --owner pinchiguillo --limit 200 --format json \
  --jq '.items[] | select(.content.number==<n>) | .id'
```

3. Mover de columna con el ID del item y el de la opción de destino:

```bash
gh project item-edit \
  --project-id PVT_kwHOA5R95s4BoCsS \
  --id <item-id> \
  --field-id PVTSSF_lAHOA5R95s4BoCsSzhmkj7c \
  --single-select-option-id <option-id>
```

4. Comentar en el issue para dejar constancia del cambio:

```bash
gh issue comment <n> --repo pinchiguillo/uax-lush_project --body "Movido a In Revision: PR #<pr>."
```

Para comprobar la columna actual de un issue:

```bash
gh project item-list 4 --owner pinchiguillo --limit 200 --format json \
  --jq '.items[] | select(.content.number==<n>) | .status'
```

## Reglas

- El PR va a `develop` y enlaza el issue (`Issue: #<n>`). `Closes #<n>` solo cierra en la rama por defecto (`main`): va en el PR de release de `develop` a `main`, uno por issue incluido. `main` solo recibe releases desde `develop`.
- Para probar la skill usa un issue temporal creado para ello y, al terminar, sácalo del tablero y ciérralo. Nunca muevas issues reales para probar: cada movimiento de un issue real refleja el estado real del trabajo.
- Si `gh` pide permisos del proyecto, ejecuta `gh auth refresh -s project`.
