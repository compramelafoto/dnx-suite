#!/usr/bin/env bash
# Traba del DNX Bot: un cambio en lo que ven los fotógrafos o los compradores de CompraMeLaFoto
# tiene que actualizar la guía del bot (apps/compramelafoto/lib/bot/) o decir por qué no hace falta.
#
# Uso: guia-del-bot.sh <sha base> <sha del PR>   (la descripción del PR llega en PR_BODY)
# Se destraba con una línea en la descripción del PR que empiece con «Bot: no cambia», por ejemplo:
#   Bot: no cambia nada que explique (arreglo interno)
set -euo pipefail

base="$1"
cabeza="$2"
app="apps/compramelafoto"

archivos="$(git diff --name-only "$base...$cabeza")"

# Pantallas del fotógrafo y del comprador, y correos. No cuentan el admin, las rutas de API,
# las pruebas ni los textos internos.
visibles="$(printf '%s\n' "$archivos" | grep -E "^$app/(app|components|emails)/" \
  | grep -vE "^$app/(app/admin|app/api|components/admin)/" \
  | grep -vE '\.(test|spec)\.[jt]sx?$|\.md$' || true)"

if [ -z "$visibles" ]; then
  echo "Este cambio no toca pantallas de CompraMeLaFoto: no hace falta actualizar el DNX Bot."
  exit 0
fi

if printf '%s\n' "$archivos" | grep -qE "^$app/lib/bot/"; then
  echo "Este cambio actualiza la guía del DNX Bot. Bien."
  exit 0
fi

if printf '%s\n' "${PR_BODY:-}" | grep -qiE '^[[:space:]>*_-]*bot:[[:space:]]*no cambia'; then
  echo "La descripción dice que el DNX Bot no necesita cambios:"
  printf '%s\n' "${PR_BODY:-}" | grep -iE '^[[:space:]>*_-]*bot:[[:space:]]*no cambia' | head -1
  exit 0
fi

cat <<'MSG'
Este cambio toca pantallas de CompraMeLaFoto pero no actualiza lo que sabe el DNX Bot.

Hacé una de estas dos cosas:
  1. Si cambia algo que el bot explica o debería explicar (pasos, botones, reglas, plazos, precios,
     pantallas nuevas): actualizá apps/compramelafoto/lib/bot/guia/conocimiento.ts (y, si afecta a
     quien compra, lib/bot/comprador/guia.ts; si cambió una ruta del panel, lib/bot/rutas-panel.ts).
  2. Si no cambia nada que el bot explique (arreglo interno, estilo, un error), agregá a la
     descripción del PR una línea que empiece con «Bot: no cambia», diciendo por qué.

Archivos de pantalla tocados:
MSG
printf '%s\n' "$visibles" | sed 's/^/  - /' | head -30
echo "::error title=DNX Bot sin actualizar::Este cambio toca pantallas de CompraMeLaFoto y no actualiza la guía del DNX Bot. Actualizala o agregá «Bot: no cambia …» a la descripción del PR."
exit 1
