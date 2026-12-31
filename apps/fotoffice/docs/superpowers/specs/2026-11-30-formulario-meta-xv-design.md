# Formularios instantáneos de Meta para XV (prueba de captación)

Fecha: 30/11/2026. Pedido de Daniel: probar, además de los anuncios que abren WhatsApp, anuncios de
«Clientes potenciales» con formulario instantáneo (preguntas de opción múltiple), que lleguen al bot
y al circuito de presupuesto con aprobación por Telegram.

## Circuito

1. La persona toca el anuncio y completa el formulario dentro de Facebook o Instagram (nombre,
   teléfono y correo vienen del perfil; el resto se elige tocando).
2. Meta avisa a `https://fotoffice.com/api/webhooks/meta-formularios` (campo `leadgen` de la página).
3. FOTOFFICE pide las respuestas a Meta y da de alta la consulta **como si fuera el formulario del
   sitio** (`origenDelAlta: "WEB"`, `formSlug: "formulario-meta"`, origen «Facebook» si existe):
   aviso al equipo, acuse por correo, presupuesto armado y aprobación por Telegram (la fila guarda
   el teléfono como `waId`).
4. La pantalla final del formulario tiene un botón a WhatsApp (`wa.me/5493413419869` con un texto
   armado). Cuando la persona escribe, el bot encuentra el formulario por el número y recibe en la
   situación lo que contestó (`bloqueParaElBot`): no vuelve a preguntar, pide sólo lo que falta (día
   exacto) y, si la cotización está en preparación, no cotiza.
5. Daniel aprueba en Telegram: la cotización sale por WhatsApp si la persona escribió (ventana de 24 h
   abierta) y por correo si dejó uno. Si no escribió ni dejó correo, Telegram avisa «sin canal».

No hay migración: todo lo del formulario vive en `ServiceSalesLead.metaJson.metaFormulario`.

## Formulario sugerido (Administrador de anuncios)

Tipo: **Mayor intención**. Preguntas:

- Nombre completo, teléfono y correo (precompletados por Meta).
- ¿Qué tipo de evento es? XV / Boda / Otro.
- ¿En qué mes es la fiesta? (lista de meses).
- ¿Qué necesitás? Solo fotos / Fotos y video.
- ¿Cuánto pensás invertir? Menos de $500.000 / $500.000 a $750.000 / $750.000 a $1.000.000 / Más de $1.000.000 / Todavía no sé.

Las preguntas se reconocen por palabras de su texto (`campoDe`): evento/tipo, mes/fecha/cuándo,
necesitás/servicio/video, presupuesto/invertir. Si se cambia el texto conviene mantener esas palabras.
Lo que no se reconoce se guarda igual como «otras respuestas».

Pantalla final: botón «Abrir WhatsApp» → `https://wa.me/5493413419869?text=Hola!%20Complet%C3%A9%20el%20formulario%20de%20XV`.

## Configuración en Meta y Vercel (una sola vez)

1. App «FOTOFFICE DNX Estudio» → Webhooks → objeto **Page** → URL de arriba, token de verificación
   = `WHATSAPP_WEBHOOK_VERIFY_TOKEN` → suscribir el campo `leadgen`.
2. Token de la página que corre los anuncios (DNX Fotografía) con `leads_retrieval` y
   `pages_manage_metadata` (usuario del sistema FOTOFFICE con la página asignada).
3. Suscribir la página a la app: `POST /{page-id}/subscribed_apps?subscribed_fields=leadgen`.
4. Vercel (FOTOFFICE, producción): `META_FORMULARIOS_TOKEN` (el token del paso 2, sensible) y
   `META_FORMULARIOS_WORKSPACE_ID` = id de DNX Estudio. Redeploy.
5. Probar con la herramienta de prueba de anuncios para clientes potenciales de Meta.

## Cómo se mide

Campaña aparte (objetivo Clientes potenciales) con los mismos videos que mejor funcionan, ~$5.000 por
día, 14 días, sin apagar la de WhatsApp. Se compara presupuestos enviados y contrataciones, no el costo
por formulario.
