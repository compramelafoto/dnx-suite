#!/bin/zsh
# Carga la clave y el secreto de la aplicación de SmugMug: en .env.local (para probar acá) y en
# Vercel (para producción).
#
# Las dos mitades salen de https://api.smugmug.com/api/developer/apply — hay que registrar la
# aplicación una sola vez, como «FotOffice», tipo «Application», y SmugMug devuelve una «API Key»
# y un «API Secret».
#
# Se piden de a una, con la pantalla tapada: no quedan en el historial de la terminal ni en el
# chat. Nada de pegarlas en otro lado.
set -euo pipefail

cd "$(dirname "$0")/.."
# Normalmente el `.env.local` de al lado. Corriendo desde un worktree, que no tiene uno, se le
# puede pasar la ruta del checkout de verdad con FOTOFFICE_ENV_LOCAL.
ENV_LOCAL="${FOTOFFICE_ENV_LOCAL:-.env.local}"

echo "Claves de la aplicación de SmugMug para FotOffice."
echo "Se sacan de https://api.smugmug.com/api/developer/apply (una sola vez)."
echo

pedir() {
  local etiqueta="$1"
  local valor=""
  while [[ -z "$valor" ]]; do
    printf '%s (no se ve lo que escribís): ' "$etiqueta"
    read -rs valor
    echo
    if [[ -z "$valor" ]]; then
      echo "  Quedó vacío. Probá de nuevo."
    fi
  done
  echo "  Recibí ${#valor} caracteres."
  REPLY_SECRETO="$valor"
}

pedir "API Key"
CLAVE="$REPLY_SECRETO"
pedir "API Secret"
SECRETO="$REPLY_SECRETO"
unset REPLY_SECRETO

# En .env.local, reemplazando lo que hubiera.
touch "$ENV_LOCAL"
chmod 600 "$ENV_LOCAL"
/usr/bin/sed -i '' '/^SMUGMUG_API_KEY=/d;/^SMUGMUG_API_SECRET=/d' "$ENV_LOCAL"
printf 'SMUGMUG_API_KEY=%s\n' "$CLAVE" >> "$ENV_LOCAL"
printf 'SMUGMUG_API_SECRET=%s\n' "$SECRETO" >> "$ENV_LOCAL"
echo
echo "Guardadas en $ENV_LOCAL (permisos 600)."

echo
printf '¿Las subo también a Vercel (producción y preview)? [s/N]: '
read -r SUBIR
if [[ "$SUBIR" == "s" || "$SUBIR" == "S" ]]; then
  for ENTORNO in production preview; do
    for PAR in "SMUGMUG_API_KEY:$CLAVE" "SMUGMUG_API_SECRET:$SECRETO"; do
      NOMBRE="${PAR%%:*}"
      VALOR="${PAR#*:}"
      # `vercel env add` lee el valor de la entrada estándar: así no aparece en la línea de comandos.
      printf '%s' "$VALOR" | npx vercel env add "$NOMBRE" "$ENTORNO" --force >/dev/null 2>&1 \
        && echo "  $NOMBRE → $ENTORNO: listo" \
        || echo "  $NOMBRE → $ENTORNO: no se pudo (¿estás logueado con 'npx vercel login'?)"
    done
  done
  echo
  echo "Ojo: las variables nuevas entran recién en el próximo despliegue."
fi

unset CLAVE SECRETO
echo
echo "Listo. Ahora se puede conectar la cuenta desde Configuración → Integraciones → SmugMug."
