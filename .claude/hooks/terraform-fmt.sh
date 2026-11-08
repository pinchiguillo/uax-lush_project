#!/usr/bin/env bash
# Hook PostToolUse: formatea con terraform fmt los .tf editados por Claude.
# Nunca bloquea la edición. Si terraform fmt falla, sale con 2: en PostToolUse eso no
# deshace nada, pero hace que Claude vea el aviso de stderr.
set -u

# El evento llega como JSON por stdin; nos interesa tool_input.file_path
fichero=$(jq -r '.tool_input.file_path // empty' 2>/dev/null) || exit 0

# Solo ficheros .tf existentes y con terraform instalado
[[ "$fichero" == *.tf ]] || exit 0
[[ -f "$fichero" ]] || exit 0
command -v terraform >/dev/null 2>&1 || exit 0

# Si el formateo falla (p. ej. sintaxis inválida), se avisa a Claude
if ! terraform fmt "$fichero" >/dev/null 2>&1; then
  echo "terraform fmt ha fallado en $fichero (¿sintaxis inválida?)" >&2
  exit 2
fi
exit 0
