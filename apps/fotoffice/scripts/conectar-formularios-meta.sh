#!/bin/bash
# Conecta los formularios instantáneos de Meta (página DNX Fotografía) con FOTOFFICE.
#
# Antes de correrlo: copiá al portapapeles el token del Explorador de la API Graph
# (app «FOTOFFICE DNX Estudio», página DNX Fotografía). Durante el script te va a pedir la
# «Clave secreta de la app» (panel de la app → Configuración de la app → Básica → Mostrar):
# se copia y se aprieta Enter; el script la lee del portapapeles sin mostrarla.
#
# El script:
#   1. canjea el token por el de la página DNX Fotografía, que no vence;
#   2. suscribe la página a la app (campo leadgen);
#   3. guarda en Vercel (producción) META_FORMULARIOS_TOKEN, META_FORMULARIOS_WORKSPACE_ID y
#      un token de verificación nuevo, META_FORMULARIOS_VERIFY_TOKEN, y vuelve a publicar FOTOFFICE;
#   4. suscribe la app al webhook de formularios.
# Nunca muestra tokens ni claves en pantalla, y al terminar vacía el portapapeles.
set -euo pipefail

APP_ID="2188321802064982"
PAGE_ID="1536487129734892"                 # DNX Fotografía
WORKSPACE_ID="cmv5z6qxwwmmhf0q5gp8qja1j"   # DNX Estudio en FOTOFFICE
PROYECTO="fotoffice-dnxsuite"
WEBHOOK="https://fotoffice.com/api/webhooks/meta-formularios"
GRAPH="https://graph.facebook.com/v21.0"
DIR_FOTOFFICE="$(cd "$(dirname "$0")/.." && pwd)"

ok()   { printf '  \033[32m✓\033[0m %s\n' "$1"; }
mal()  { printf '  \033[31m✗ %s\033[0m\n' "$1"; exit 1; }
paso() { printf '\n\033[1m%s\033[0m\n' "$1"; }
campo() { python3 -c 'import json,sys
try:
  d=json.load(sys.stdin); print(d.get(sys.argv[1],"") if isinstance(d,dict) else "")
except Exception: print("")' "$1"; }
error_meta() { python3 -c 'import json,sys
try:
  e=json.load(sys.stdin).get("error",{}); print(e.get("message","(sin detalle)"))
except Exception: print("(respuesta no válida)")'; }
guardar_env() { # nombre valor
  vercel env rm "$1" production --yes >/dev/null 2>&1 || true
  printf '%s' "$2" | vercel env add "$1" production --sensitive >/dev/null 2>&1 \
    || printf '%s' "$2" | vercel env add "$1" production >/dev/null 2>&1 \
    || mal "No pude guardar $1 en Vercel."
}

paso "1/6 Leyendo el token que copiaste"
USER_TOKEN="$(pbpaste | tr -d '[:space:]')"
[[ "$USER_TOKEN" == EA* ]] || mal "En el portapapeles no hay un token de Meta (empieza con EA). Copialo del Explorador y volvé a correr el script."
ok "Token leído (no se muestra)"

paso "2/6 Clave secreta de la app"
echo "  Abrí https://developers.facebook.com/apps/$APP_ID/settings/basic/ → «Clave secreta de la app» → Mostrar → copiala."
while true; do
  printf '  Cuando la tengas copiada, apretá Enter acá (no hace falta pegarla): '
  read -r _; echo
  APP_SECRET="$(pbpaste | tr -d '[:space:]')"
  [[ "$APP_SECRET" =~ ^[0-9a-f]{32}$ ]] && break
  echo "  ✗ Lo copiado no parece la clave secreta (son 32 letras y números). Tocá «Mostrar», copiala y volvé a apretar Enter."
done
R="$(curl -s -G "$GRAPH/$APP_ID" --data-urlencode fields=name --data-urlencode access_token="$APP_ID|$APP_SECRET")"
[ -n "$(echo "$R" | campo name)" ] || mal "Meta no aceptó la clave secreta: $(echo "$R" | error_meta)"
ok "Clave de la app correcta (no se muestra)"

paso "3/6 Sacando el token permanente de la página DNX Fotografía"
R="$(curl -s -G "$GRAPH/oauth/access_token" --data-urlencode grant_type=fb_exchange_token \
  --data-urlencode client_id="$APP_ID" --data-urlencode client_secret="$APP_SECRET" --data-urlencode fb_exchange_token="$USER_TOKEN")"
LARGO="$(echo "$R" | campo access_token)"
[ -n "$LARGO" ] || mal "Meta no canjeó el token: $(echo "$R" | error_meta). Si pasó más de una hora, generá uno nuevo en el Explorador."
R="$(curl -s -G "$GRAPH/$PAGE_ID" --data-urlencode fields=access_token,name --data-urlencode access_token="$LARGO")"
PAGE_TOKEN="$(echo "$R" | campo access_token)"
[ -n "$PAGE_TOKEN" ] || mal "No pude sacar el token de la página: $(echo "$R" | error_meta). ¿Marcaste la página DNX Fotografía al dar los permisos?"
R="$(curl -s -G "$GRAPH/debug_token" --data-urlencode input_token="$PAGE_TOKEN" --data-urlencode access_token="$APP_ID|$APP_SECRET")"
echo "$R" | python3 -c 'import json,sys
d=json.load(sys.stdin).get("data",{}); s=d.get("scopes",[])
faltan=[p for p in ("leads_retrieval","pages_manage_metadata","pages_show_list") if p not in s]
print("  permisos:", ", ".join(s))
print("  vence:", "nunca" if d.get("expires_at",1)==0 else d.get("expires_at"))
sys.exit(1 if faltan else 0)' || mal "Al token le faltan permisos (leads_retrieval, pages_manage_metadata o pages_show_list)."
ok "Token de la página listo"

paso "4/6 Suscribiendo la página DNX Fotografía a la app"
R="$(curl -s -X POST "$GRAPH/$PAGE_ID/subscribed_apps" --data-urlencode subscribed_fields=leadgen --data-urlencode access_token="$PAGE_TOKEN")"
[ "$(echo "$R" | campo success)" = "True" ] || mal "Meta no suscribió la página: $(echo "$R" | error_meta)"
ok "Página suscripta (leadgen)"

paso "5/6 Guardando las variables en Vercel y volviendo a publicar FOTOFFICE"
cd "$DIR_FOTOFFICE"
VERIFY_TOKEN="$(openssl rand -hex 24)"
guardar_env META_FORMULARIOS_TOKEN "$PAGE_TOKEN";              ok "META_FORMULARIOS_TOKEN guardado"
guardar_env META_FORMULARIOS_WORKSPACE_ID "$WORKSPACE_ID";     ok "META_FORMULARIOS_WORKSPACE_ID guardado"
guardar_env META_FORMULARIOS_VERIFY_TOKEN "$VERIFY_TOKEN";     ok "META_FORMULARIOS_VERIFY_TOKEN guardado"
ULTIMO="$( (vercel ls "$PROYECTO" --prod 2>&1 | grep 'Ready' | grep -Eo 'https://[^ ]+\.vercel\.app' | head -1) || true)"
[ -n "$ULTIMO" ] || mal "No encontré la última publicación de FOTOFFICE. Avisale a Claude."
echo "  Publicando de nuevo (tarda unos minutos)…"
vercel redeploy "$ULTIMO" --target=production >/dev/null 2>&1 || mal "Vercel no pudo volver a publicar. Avisale a Claude."
for i in $(seq 1 40); do
  ECO="$(curl -s -G "$WEBHOOK" --data-urlencode hub.mode=subscribe --data-urlencode hub.verify_token="$VERIFY_TOKEN" --data-urlencode hub.challenge=4242 || true)"
  [ "$ECO" = "4242" ] && break
  sleep 15
done
[ "$ECO" = "4242" ] || mal "FOTOFFICE todavía no tomó las variables nuevas. Esperá unos minutos y volvé a correr el script."
ok "FOTOFFICE publicado con las variables nuevas"

paso "6/6 Suscribiendo la app al webhook de formularios"
R="$(curl -s -X POST "$GRAPH/$APP_ID/subscriptions" --data-urlencode object=page --data-urlencode callback_url="$WEBHOOK" \
  --data-urlencode fields=leadgen --data-urlencode verify_token="$VERIFY_TOKEN" --data-urlencode include_values=true \
  --data-urlencode access_token="$APP_ID|$APP_SECRET")"
[ "$(echo "$R" | campo success)" = "True" ] || mal "Meta no suscribió la app: $(echo "$R" | error_meta)"
ok "App suscripta al webhook de formularios"

printf '' | pbcopy
unset USER_TOKEN LARGO PAGE_TOKEN APP_SECRET VERIFY_TOKEN
printf '\n\033[32mListo.\033[0m Avisale a Claude para que pruebe un formulario.\n'
