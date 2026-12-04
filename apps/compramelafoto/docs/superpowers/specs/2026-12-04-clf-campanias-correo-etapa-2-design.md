
## Bandeja de respuestas del fotógrafo (agregado 04/12)

- Cada envío lleva como "responder a" una dirección firmada propia: `respuestas+<sendId>.<firma>@compramelafoto.com`.
- Resend Inbound recibe la respuesta; el webhook de correos recibidos la reconoce por esa dirección y la guarda en `ClfPhotographerInboxMessage` en vez de mandarla a la bandeja del administrador.
- El fotógrafo recibe un aviso por correo y ve/contesta la conversación en `/fotografo/campanias/respuestas`. Su respuesta sale desde CLF con las cabeceras de hilo, así el cliente la ve en la misma conversación.
- Mientras `RESEND_INBOUND_WEBHOOK_SECRET` no esté configurado, las campañas siguen usando el correo del fotógrafo como "responder a" y la pantalla lo avisa.
