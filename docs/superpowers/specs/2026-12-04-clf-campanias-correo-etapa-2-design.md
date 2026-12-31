# CLF créditos — Etapa 2: campañas de correo del fotógrafo

Fecha: 2026-12-04. Sigue las reglas del punto 9 del diseño de la etapa 1
(`2026-12-04-clf-creditos-etapa-1-billetera-design.md`).

## Qué hace

El fotógrafo arma una campaña (asunto, texto, botón opcional a un álbum o a su página) y la manda a
los clientes que **marcaron la casilla** "Quiero recibir novedades de [fotógrafo]"
(`ClfPhotographerNewsConsent`, sin dar de baja). Se paga en créditos por destinatario. Las
plantillas y avisos automáticos que ya existen siguen gratis.

## Reglas

- **Audiencia:** sólo permisos vigentes de ese fotógrafo. Los compradores anteriores a la casilla
  no entran (lo más estricto; vale igual para el exterior).
- **Tope por destinatario:** como mucho 2 campañas del mismo fotógrafo cada 30 días. Quien ya llegó
  al tope queda afuera de esa campaña y **no se cobra**.
- **Precio:** por destinatario efectivo, en la moneda de la billetera. Por defecto $ 30 (ARS) o
  US$ 0,03 (USD); configurable en `SystemSettings` clave `clf_campaign_price_per_recipient`
  (`{"ARS":3000,"USD":3}`, en centavos). Se cobra al encolar, una sola vez por campaña
  (`SERVICE`, `externalRef` `campaign:<id>`). Sin saldo suficiente (sin contar el adelanto) no sale.
- **Remitente:** "Nombre del fotógrafo vía CompraMeLaFoto" desde `CLF_CAMPAIGNS_FROM_EMAIL`
  (pensado para un subdominio sólo de campañas; si falta, usa `EMAIL_FROM`). "Responder a" es el
  correo del fotógrafo, así las respuestas le llegan directo (la bandeja en el panel es otra etapa).
- **Baja:** cada correo trae enlace de baja de ese fotógrafo y de baja de todos, más el encabezado
  `List-Unsubscribe`. El enlace va firmado (HMAC con `CLF_CAMPAIGNS_SECRET` o `CRON_SECRET`).
- **Estructura fija:** asunto, texto, botón. Sin adjuntos ni HTML libre (el texto se escapa).
- **Revisión de spam:** se bloquean asuntos o textos con palabras típicas de spam, muchas
  mayúsculas o muchos signos de exclamación; el fotógrafo ve el motivo y corrige.
- **Menores:** el correo va al adulto que compró. La pantalla recuerda no usar fotos ni datos de
  menores en promociones.
- **Frecuencia del fotógrafo:** como mucho 1 campaña por semana.
- **Envío:** la misma tarea que manda las campañas del administrador (`process-email-campaigns`),
  a 8 por segundo.

## Rebotes, quejas y devoluciones

- Aviso de Resend en `/api/email-marketing/resend-webhook` (eventos `email.bounced` y
  `email.complained`, firma en `RESEND_WEBHOOK_SECRET`). Marca el envío como rebotado o con queja;
  una queja da de baja al cliente de ese fotógrafo en el acto.
- Pausa automática: con quejas por encima del 0,3 % o rebotes por encima del 5 % (con 20 envíos o
  más) en 30 días, el fotógrafo no puede mandar campañas nuevas y ve el motivo.
- Al cerrar una campaña se devuelven en créditos los correos que no se pudieron mandar.

## Interruptor

`CLF_CAMPAIGNS_ENABLED=1` (servidor) y `NEXT_PUBLIC_CLF_CAMPAIGNS_ENABLED=1` (menú). Apagado.

## Queda para después

- Foto en la plantilla (portada del álbum).
- Bandeja de respuestas dentro del panel.

## Bandeja de respuestas del fotógrafo (agregado 04/12)

- Cada envío lleva como "responder a" una dirección firmada propia: `respuestas+<sendId>.<firma>@compramelafoto.com`.
- Resend Inbound recibe la respuesta; el webhook de correos recibidos la reconoce por esa dirección y la guarda en `ClfPhotographerInboxMessage` en vez de mandarla a la bandeja del administrador.
- El fotógrafo recibe un aviso por correo y ve/contesta la conversación en `/fotografo/campanias/respuestas`. Su respuesta sale desde CLF con las cabeceras de hilo, así el cliente la ve en la misma conversación.
- Mientras `RESEND_INBOUND_WEBHOOK_SECRET` no esté configurado, las campañas siguen usando el correo del fotógrafo como "responder a" y la pantalla lo avisa.
