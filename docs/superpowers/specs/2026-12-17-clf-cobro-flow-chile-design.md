# CLF internacional: Webpay en Chile a través de Flow (agregado al diseño de varios medios)

Fecha: 17/12/2026 · Estado: propuesta para sumar al diseño de varios medios por país (`2026-12-17-clf-cobro-wompi-colombia-design.md`). Pedido de Daniel: «agregá Webpay en Chile si lo creés necesario y si se pueden validar los pagos automáticamente».

## ¿Hace falta?

Sí. En Chile la página de pago de Mercado Pago (Checkout Pro) ofrece tarjeta de crédito/débito, saldo de Mercado Pago y cuotas sin tarjeta, pero **no Webpay**, que es como paga la mayoría de los chilenos en internet (y la transferencia bancaria no está confirmada). Chile tiene 10 fotógrafos de afuera registrados (7 desde el 12/12).

## Con qué conectarlo: Flow (cuenta propia de cada fotógrafo)

| Opción | Qué cobra | Para el fotógrafo | Elegida |
|---|---|---|---|
| **Flow** | Webpay (Transbank), Onepay, Mach, Servipag, transferencia (Khipu/Etpay) | Cuenta propia; mayor de edad con cuenta bancaria; sin costo de alta; ~2,89–3,19 % + IVA (a confirmar) | **Sí** |
| Webpay Plus directo (Transbank) | Solo Webpay | Pide iniciación de actividades en el SII, cuenta corriente a su nombre y una certificación técnica por comercio: inviable para fotógrafos chicos | No |
| Webpay Plus Mall (Transbank) | Webpay repartido entre comercios | Contrato de marketplace de DNX con Transbank; DNX pasaría a ser parte del cobro (choca con el esquema fiscal) | No |
| Khipu solo | Transferencia | Comisión baja, pero sin tarjetas ni Webpay | No (Flow ya lo incluye) |

Flow encaja en el mismo molde que Wompi y Mercado Pago propio: cada fotógrafo abre su cuenta, pega sus claves (API Key y Secret Key) y el dinero le llega directo; CLF solo descuenta la comisión del saldo en USD.

## ¿Se valida el pago automáticamente? Sí

- Al crear el pago (`POST {base}/payment/create`, base `https://www.flow.cl/api` o `https://sandbox.flow.cl/api`) se manda `urlConfirmation` y `urlReturn`. Cada pedido se firma con HMAC-SHA256 usando la Secret Key del fotógrafo (parámetro `s`).
- Flow avisa a `urlConfirmation` con un `token` (el aviso no viene firmado: no se confía en él). CLF consulta `GET payment/getStatus?token=…` firmado con la clave del fotógrafo y solo confirma si `status = 2` (pagado), `currency = CLP` y `amount` coincide exacto con el pedido.
- Al volver el comprador (`urlReturn`) se hace la misma consulta. Y la revisión periódica del diseño de Wompi aplica igual con `payment/getStatusByCommerceId` (por número de pedido), por si se pierden los dos avisos.
- A diferencia de Wompi, el aviso de Flow **no necesita configuración en el panel del fotógrafo**: la dirección de aviso va en cada pago. Se usa `urlConfirmation = https://www.compramelafoto.com/api/payments/flow/confirmacion`; el pedido se identifica por `commerceOrder = clf-{orderId}-{intento}`.

Con esto, la confirmación es automática y segura por tres caminos (aviso, regreso, revisión), igual que con Mercado Pago.

## Qué agrega al diseño de varios medios

- País Chile: medios habilitados `MERCADOPAGO_OWN` y `FLOW_OWN`.
- Secreto `FLOW_OWN`: `{ apiKey, secretKey }`. Prueba al conectar: una consulta firmada (p. ej. `merchant/list` o `payment/getStatusByCommerceId` con un número inexistente) que devuelva «no encontrado» y no «firma inválida».
- Enum `DnxPaymentProvider`: agregar `FLOW` (además de `WOMPI`). `CheckoutPaymentSource` / medio del pedido: `FLOW`.
- Intentos de pago: misma tabla de intentos y misma regla de frenar el segundo intento 30 minutos.
- Monto: CLP no tiene decimales (`minorUnitDigits("CLP") = 0`): `amount` = `order.totalCents` tal cual. Flow exige un mínimo por pago (confirmar; si el pedido no llega, avisar al comprador).
- Ruta pública nueva `app/api/payments/flow/confirmacion` (POST con `token`), sin sesión; solo consulta y confirma.
- Devoluciones: desde el panel de Flow del fotógrafo (igual que Wompi).
- Textos: ayuda de cobros internacionales («Chile: Mercado Pago o Flow (Webpay, Mach, transferencia)»), /internacional, correo de bienvenida a Chile y `lib/bot/guia/conocimiento.ts`.
- Interruptor propio `CLF_INTL_FLOW_ENABLED`, apagado en producción hasta probar con una cuenta sandbox de Flow.

## Orden sugerido

Construir primero la base de varios medios + Wompi (Colombia, 17 fotógrafos). Flow reutiliza todo y queda como una pieza más: nuevo secreto, nueva prueba de claves, armado del pago, consulta de estado y ruta de aviso.

## A confirmar en la documentación de Flow (no con Daniel)

- Fórmula exacta de la firma (orden de los parámetros) y nombre del parámetro.
- Si una persona sin iniciación de actividades en el SII puede cobrar con Flow y con qué límites.
- Comisión vigente y monto mínimo por pago.
- Valores de `status` (1 pendiente, 2 pagado, 3 rechazado, 4 anulado según la documentación pública).

Fuentes: [Flow API](https://developers.flow.cl/en/api), [Flow – inicio rápido](https://developers.flow.cl/en/docs/quick-start), [Flow – transferencias y comisiones](https://web.flow.cl/Guía de transferencias bancarias con Flow.pdf), [Mercado Pago Chile – Checkout Pro](https://www.mercadopago.cl/developers/es/docs/woocommerce/payments-configuration/checkout-pro), [Webpay para PYMEs 2026](https://klevo.cl/blog/webpay-pymes-requisitos-2026/), [Webpay vs Mercado Pago, Flow y Khipu en Chile](https://antdigitalagency.com/blogs/news/webpay-mercado-pago-flow-khipu-shopify-chile).
