# CLF internacional: cobro con Wompi (Nequi, PSE, Bancolombia, tarjeta) en Colombia

Fecha: 17/12/2026 · Estado: aprobado por Daniel el 17/12; actualizado el mismo día a «varios medios por fotógrafo, elige el comprador».

## Para qué

Colombia es el país con más fotógrafos de afuera registrados (13 de 39 entre el 12 y el 16/12/2026). Allí el comprador paga sobre todo con Nequi, PSE y el botón Bancolombia, y hoy CLF solo cobra con Mercado Pago. Queremos que el fotógrafo colombiano pueda cobrar con Wompi (la pasarela de Bancolombia, dueña de Nequi), así el comprador paga con lo que usa todos los días.

Éxito: un fotógrafo colombiano conecta su cuenta de Wompi, un comprador paga con Nequi y el pedido se entrega igual que con Mercado Pago, con la comisión descontada del saldo.

## Decisiones de Daniel

- Si el comprador intenta pagar de nuevo mientras su pago anterior se confirma, **se frena el segundo intento** durante 30 minutos (sección 4 bis).
- El fotógrafo puede tener **varios medios conectados a la vez** (en Colombia: Mercado Pago y Wompi) y **el comprador elige** con cuál pagar (decisión del 17/12, reemplaza «elige uno de los dos»). Con un solo medio conectado, el comprador va directo como hoy.
- Cada fotógrafo cobra con **su propia cuenta de Wompi**: el dinero le llega directo; CLF no lo toca.

## Objetivos

1. En «Cobros internacionales», un fotógrafo con país Colombia ve los dos medios (Mercado Pago y Wompi) y puede conectar uno, el otro o los dos; cada uno se conecta y desconecta por separado.
2. Si el fotógrafo tiene los dos, el comprador elige al pagar: «Nequi, PSE, Bancolombia o tarjeta (Wompi)» o «Mercado Pago». Con Wompi, paga en la página de Wompi (Web Checkout) en pesos colombianos.
3. El molde sirve para sumar después otros medios (Flow en Chile, PayPal) sin rehacer la elección ni la confirmación.
3. El pago aprobado se confirma solo y dispara lo mismo que hoy: entrega, correos, espejo de impresión, comisión en USD del saldo, adelanto de regalo (primeros 50), aviso de saldo bajo/ventas pausadas, primera venta para Meta.
4. Textos: ayuda de cobros internacionales, /internacional, correo de bienvenida y DNX Bot (`lib/bot/guia/conocimiento.ts`).

## No objetivos

- Cobrar con Nequi directo (API Nequi Conecta): solo daría Nequi y no tiene documentación abierta.
- Cobrar con una cuenta de DNX y repartir después: CLF tendría dinero de terceros (choca con el esquema fiscal confirmado).
- Wompi en otros países (Wompi Panamá, El Salvador): después, si funciona en Colombia.
- Construir el cobro al comprador con PayPal propio (hoy tampoco existe; ver «Hallazgo»).
- Devoluciones automáticas desde CLF: la devolución la hace el fotógrafo en su panel de Wompi.

## Anti-objetivos (sería un fracaso aunque funcione)

- Que un pedido se marque pagado sin que Wompi confirme el monto y la moneda exactos.
- Que un mismo pago se confirme dos veces (dos entregas o dos comisiones).
- Que conectar Wompi rompa a quien ya cobra con Mercado Pago.
- Que la clave privada o los secretos del fotógrafo queden a la vista (registros, pantallas, respuestas).

## Hallazgo que condiciona el diseño

Hoy la página de pago internacional solo sabe cobrar con Mercado Pago (`lib/mercadopago/album-order-mp-preference.ts`, rama `shouldUseIntlFlow`). Un fotógrafo con PayPal conectado no puede vender: `resolveIntlCollectorToken` devuelve null y la venta queda «pausada». Wompi es, por lo tanto, el primer medio de pago al comprador distinto de Mercado Pago. El diseño separa lo común («este pedido quedó pagado») de lo propio de cada medio, para que PayPal pueda sumarse después con el mismo molde.

## Caminos considerados

| Camino | A favor | En contra | Elegido |
|---|---|---|---|
| **A. Wompi con la cuenta propia de cada fotógrafo** (Web Checkout) | Mismo modelo que Mercado Pago propio; dinero directo al fotógrafo; Nequi + PSE + Bancolombia + tarjeta con una sola conexión | Primer medio no-MP: hay que generalizar la confirmación del pedido | **Sí** |
| B. Wompi con cuenta de DNX + «Pagos a terceros» | El fotógrafo no abre cuenta | CLF retiene dinero ajeno; problema fiscal; más riesgo | No |
| C. API de Nequi directa | Marca conocida | Solo Nequi; sin documentación pública; pensada para el propio comercio | No |

Dentro de A, para confirmar el pago se eligió **consulta activa** (volver de Wompi + revisión periódica) en lugar de depender de los avisos (eventos) de Wompi, porque los eventos se configuran a mano en el panel de cada fotógrafo y es un paso que muchos no harían. Los eventos quedan como mejora opcional (ver «Etapa 2»).

## Cómo funciona

### 1. Conectar la cuenta (fotógrafo)

- `countries.ts`: Colombia pasa a admitir dos medios. Propuesta: agregar `altProviders?: CollectionProvider[]` al país (`CO`: `["WOMPI_OWN"]`), y que `resolveCollectionAccess` devuelva `providers: IntlCollectionProvider[]` (el principal primero). El resto de los países no cambia.
- `collection-secret.ts`: nuevo medio `WOMPI_OWN` con `{ publicKey, privateKey, integritySecret, eventsSecret? }`.
  - Validación de forma: en PROD, `publicKey` empieza con `pub_prod_` y `privateKey` con `prv_prod_`; en TEST, `pub_test_` / `prv_test_`. Mensajes en castellano como los de Mercado Pago.
  - `collectionSecretLast4`: últimos 4 de la clave pública.
- `collection-check.ts`: probar las claves contra Wompi antes de guardar.
  - `GET {base}/v1/merchants/{publicKey}` (base `https://production.wompi.co` o `https://sandbox.wompi.co`): confirma que la clave pública existe y trae nombre del comercio; se guarda como `accountLabel`, y `accountCountryCode = "CO"`.
  - Para la clave privada: una consulta que la requiera (p. ej. listar transacciones con un rango de fechas corto). Si falla con 401, «la clave privada no corresponde».
  - El secreto de integridad no se puede probar contra Wompi; se valida su forma (empieza con `prod_integrity_` / `test_integrity_`, a confirmar en la documentación).
- `collection-vault.ts`: guardar cifrado como los demás. `DnxEncryptedCredential.provider` es el enum de Postgres `DnxPaymentProvider`: agregar `WOMPI` con `ALTER TYPE` (sección 5) y dejar de convertir «todo lo que no es PayPal» en `MERCADOPAGO`.
- Hoy tres lugares convierten cualquier medio desconocido en `MERCADOPAGO_OWN` (`toProvider` en `collection-access.ts`, `getActiveCollectionAccount` y la vista en `collection-account-service.ts`), y el aviso `row.provider !== access.provider` diría que una cuenta Wompi «no corresponde a Colombia». Hay que reconocer `WOMPI_OWN` en los tres y comparar contra `access.providers`.
- `connectCollectionAccount`: aceptar el medio si está en `access.providers`. Conectar un medio reemplaza solo la cuenta anterior **del mismo medio**; la del otro medio sigue activa. El índice único pasa de «una ACTIVE por fotógrafo» a «una ACTIVE por fotógrafo y medio» (sección 5).
- `disconnectCollectionAccount(userId, provider)`: desconecta solo ese medio.
- Estado de la pantalla: lista de cuentas (una por medio) en lugar de una sola.
- **Adelanto**: hoy `ensureAdvanceGranted` solo corre al conectar `MERCADOPAGO_OWN`. Cambiar a «cualquier medio con el que se pueda cobrar» (`MERCADOPAGO_OWN` o `WOMPI_OWN`).
- Pantalla `components/fotografo/CobrosInternacionalesSection.tsx` + `IntlCollectionInstructions.tsx`: una tarjeta por medio disponible en su país («Mercado Pago» y «Wompi: Nequi, PSE, Bancolombia y tarjeta»), cada una con su estado (conectada o no), su botón «Conectar» / «Desconectar» y sus pasos para sacar las claves (Wompi: panel comercios.wompi.co › Desarrolladores). Un texto arriba explica que con los dos conectados el comprador elige.

### 2. Crear el pedido

- `intl-order-service.ts` (`createIntlAlbumOrder`): hoy pide el token de Mercado Pago y la moneda de la cuenta (`mpAccountCurrency`). Generalizar con `resolveIntlCollectors(userId)` que devuelva la lista de medios con los que se puede cobrar (`{ provider: "MERCADOPAGO_OWN", accountId, accessToken }`, `{ provider: "WOMPI_OWN", accountId, secret }`), solo los que cobran en la moneda del álbum (Wompi: COP). Se puede vender si hay al menos uno.
- El pedido se crea con el medio que eligió el comprador (viene en el pedido; si no viene y hay uno solo, ese). Se guarda en `checkoutPaymentSource` (`MERCADO_PAGO` o `WOMPI`), y la cuenta de Wompi usada queda en cada intento (`ClfWompiAttempt.collectionAccountId`).
- Si el comprador cambia de medio al reintentar, `checkoutPaymentSource` se actualiza en ese momento (siempre que no haya un intento Wompi pendiente, ver 4 bis). La confirmación consulta con las claves de esa cuenta aunque el fotógrafo la haya desconectado (**decisión de Claude**: el pago ya ocurrió en esa cuenta; solo se consulta, nunca se cobra de nuevo, y solo dentro de las 48 h). Al desconectar con pedidos Wompi pendientes, la pantalla avisa que esos pedidos se siguen confirmando.

### 3. Llevar al comprador a pagar

**Elección del medio (pantalla del comprador).** En el resumen de compra (`app/a/[id]/comprar/resumen/page.tsx`), si el álbum tiene más de un medio para cobrar, antes del botón de pago aparece la elección:

```
¿Cómo quieres pagar?
( ) Nequi, PSE, Bancolombia o tarjeta     ← Wompi
( ) Mercado Pago (tarjeta, saldo de MP)
[ Pagar $ 45.000 COP ]
```

- Los medios disponibles salen de un dato público del álbum (sin claves): `intlPaymentOptions: Array<{ provider, label }>`, en el mismo pedido de datos que ya usa el resumen o en uno nuevo liviano.
- Orden: Wompi primero en Colombia (es lo que más usan). Sin elección marcada, el botón queda deshabilitado; con una sola opción no se muestra la elección.
- El medio elegido viaja en el POST de pedido (`intlPaymentProvider`). La página de reintento (`/pago/reintentar/[orderId]`) y el aviso de pedido pendiente muestran la misma elección.

**Mercado Pago:** sin cambios (preferencia con la clave propia).

**Wompi:**

- En la rama internacional de `album-order-mp-preference.ts`, si el medio es Wompi se arma la dirección del Web Checkout en lugar de la preferencia de Mercado Pago, y se devuelve en el mismo campo `initPoint` (el cliente ya redirige a esa dirección; no cambia la pantalla del comprador). Conviene sacar la decisión a una función nueva `lib/international/intl-checkout.ts` y dejar `album-order-mp-preference.ts` solo para Mercado Pago.
- Dirección: `https://checkout.wompi.co/p/` con `public-key`, `currency=COP`, `amount-in-cents`, `reference`, `signature:integrity`, `redirect-url`.
  - `amount-in-cents` = `order.totalCents` tal cual: COP ya se guarda en centavos (`minorUnitDigits` devuelve 2 para COP).
  - `reference` = `clf-{orderId}-{intento}`, único por intento (Wompi no acepta repetir una referencia pagada). Cada intento se guarda (ver «Intentos y doble pago»).
  - `signature:integrity` = SHA-256 de `reference + amount-in-cents + currency + integritySecret` (fórmula a confirmar en docs.wompi.co antes de programar, con una prueba en sandbox).
  - `redirect-url` = `https://www.compramelafoto.com/pago/wompi/retorno?orderId={id}` (página nueva, ver 4).
- La dirección se arma en el servidor; el secreto de integridad nunca sale al navegador.

### 4. Confirmar el pago

Función común nueva `finalizeIntlAlbumOrderPaid({ orderId, provider, paymentRef, amountMinor, currency })` que hace lo que hoy hace la aprobación de Mercado Pago para pedidos internacionales: marcar pagado una sola vez, `runAlbumOrderPaidSideEffects`, `applyIntlCommission`, referidos. La aprobación de Mercado Pago pasa a llamarla para la parte internacional (sin cambiar su comportamiento; sus pruebas actuales deben seguir pasando).

Wompi llega a esa función por dos caminos, los dos con la clave del fotógrafo:

1. **Al volver**: `/pago/wompi/retorno` recibe `id` (transacción) de Wompi. El servidor consulta `GET {base}/v1/transactions/{id}`, comprueba que la `reference` sea la del pedido, `status = APPROVED`, `currency = COP` y `amount_in_cents` exacto; si todo coincide, confirma. Si está `PENDING` (PSE puede tardar), muestra «Estamos esperando la confirmación del banco» y refresca sola cada pocos segundos. `DECLINED`/`ERROR`/`VOIDED`: «El pago no se completó» con botón para intentar de nuevo.
2. **Revisión periódica** (por si el comprador cierra la ventana): cron cada 5 minutos que toma pedidos internacionales Wompi en PENDING con referencia y de menos de 48 h, consulta `GET {base}/v1/transactions?reference={ref}` con la clave privada del fotógrafo, y confirma los aprobados. Después de 48 h deja de consultar.

Doble confirmación: la función común marca pagado con `updateMany where id = … and status != PAID` y sigue solo si actualizó 1 fila (la aprobación de Mercado Pago hoy lee y hace `update`, sin esa protección: la función nueva la agrega). El número de transacción de Wompi es único. `applyIntlCommission` ya es única por pedido.

Alcance de la función común: la aprobación de Mercado Pago mezcla preventas, pagos duplicados por `mpPaymentId` y auditoría. **Decisión de Claude**: en esta etapa la función común la usa solo Wompi y se arma reutilizando las piezas ya separadas (`runAlbumOrderPaidSideEffects`, `applyIntlCommission`, referidos); la aprobación de Mercado Pago no se toca. Unificarlas queda para cuando se sume PayPal.

La revisión diaria `app/api/cron/reconcile-mp-pending-orders` consulta en Mercado Pago los pedidos PENDING/FAILED: debe dejar afuera los que tengan `paymentProvider = "WOMPI"`.

### 4 bis. Intentos y doble pago (decidido por Daniel el 17/12: frenar el segundo intento)

Con PSE un intento puede quedar pendiente un rato. Si el comprador vuelve a «Pagar», se crea otro intento y los dos podrían aprobarse: el comprador pagaría dos veces.

- La revisión periódica consulta **todos** los intentos pendientes del pedido, no solo el último.
- El freno cubre los dos medios: con un intento Wompi pendiente de menos de 30 minutos, tampoco se puede ir a pagar con Mercado Pago ese pedido.
- Pago doble entre medios: si un pedido ya está pagado por un medio y llega la aprobación del otro (por ejemplo, Mercado Pago aprueba después de Wompi), no se entrega ni se cobra comisión de nuevo; se marca como pago duplicado y se avisa al fotógrafo para que lo devuelva. Hay que revisar que la aprobación de Mercado Pago haga eso cuando el pedido ya está PAID con otro medio (hoy maneja duplicados por `mpPaymentId`).
- **Decisión de Daniel**: mientras haya un intento pendiente de menos de 30 minutos, «Pagar» no abre un intento nuevo; muestra «Tu pago anterior todavía se está confirmando con el banco» y deja reintentar después. Si aun así se aprueban dos, el pedido se entrega una vez, el segundo intento queda marcado «pago duplicado» y se avisa al fotógrafo (y al admin) para que lo devuelva desde Wompi.

### 5. Base de datos

Migración aditiva (aplicar a mano antes del deploy, como las demás de CLF):

- `ALTER TYPE "CheckoutPaymentSource" ADD VALUE 'WOMPI'` (el pedido ya tiene `checkoutPaymentSource`; no hace falta columna nueva).
- Índice único de `ClfIntlCollectionAccount`: reemplazar `ClfIntlCollectionAccount_one_active_per_user` (migración `20270127090000`) por uno único parcial sobre `(userId, provider)` donde `status = 'ACTIVE'`.
- Tabla nueva `ClfWompiAttempt` (id, orderId, reference @unique, amountInCents, status, wompiTransactionId @unique?, createdAt, checkedAt), un registro por intento de pago.
- `ALTER TYPE "DnxPaymentProvider" ADD VALUE 'WOMPI'`.
- `ClfIntlCollectionAccount.provider` es texto: no necesita cambio de tipo; actualizar el comentario.

### 6. Devoluciones y contracargos

La devolución se hace desde el panel de Wompi del fotógrafo. En esta etapa CLF no la detecta sola: el admin puede marcar el pedido como devuelto y devolver la comisión con `refundIntlCommission` (ver si ya hay una acción de admin; si no, queda para la etapa 2). La ayuda lo explica.

### 7. Textos y bot

- `/ayuda/cobros-internacionales`: sección «Colombia: Mercado Pago o Wompi», pasos para abrir Wompi como «Independiente» (cédula + RUT + cuenta bancaria o Nequi) y dónde copiar las claves.
- `/internacional`: Colombia muestra «Mercado Pago o Wompi (Nequi, PSE, Bancolombia)».
- Correo de bienvenida: a los de Colombia, la línea de que pueden elegir Wompi.
- `lib/bot/guia/conocimiento.ts`: medio por país, qué es Wompi, qué claves pide, que el dinero va directo, que la devolución se hace en Wompi. Correr las pruebas del bot.
- Informe del admin (`/admin/ventas-internacionales`, `/admin/clf-internacional`): mostrar el medio de cada fotógrafo y de cada venta.

## Etapa 2 (no entra ahora)

- **Chile con Flow (Webpay, Mach, Onepay, Servipag, transferencia)**: diseño aparte en `docs/superpowers/specs/2026-12-17-clf-cobro-flow-chile-design.md`. Se construye después de Wompi, como un medio más (`FLOW_OWN`) sobre las mismas piezas: varias cuentas por fotógrafo, elección del comprador, intentos, freno de 30 min y confirmación común.

- Eventos de Wompi (aviso instantáneo): dirección propia por fotógrafo `/api/payments/wompi/eventos/{token}` verificada con su secreto de eventos; el fotógrafo la pega en su panel.
- Detectar devoluciones y anulaciones solas.
- Cobro al comprador con PayPal propio usando la misma función común.

## Restricciones

- Next.js de esta versión: leer `node_modules/next/dist/docs/` antes de crear la página de retorno y la ruta del cron.
- Las claves del fotógrafo solo se descifran en el servidor y nunca se registran en los logs.
- Sin staging: se prueba en local con claves `pub_test_`/`prv_test_` de una cuenta sandbox de Wompi (la abre Daniel o un fotógrafo de prueba) antes de publicar. Hasta tener esa prueba, Wompi queda detrás de un interruptor (`CLF_INTL_WOMPI_ENABLED`) apagado en producción.
- Migración aplicada a mano antes del deploy.

## Lo que queda a criterio de quien construye

- Nombres exactos de funciones y archivos nuevos.
- Cómo se muestra el selector de medio (mientras sea claro para alguien que no es técnico).
- Intervalo exacto del cron (5 minutos sugerido) y ventana de 48 h.

## Preguntas abiertas que se resuelven con la documentación de Wompi (no con Daniel)

- Fórmula exacta de la firma de integridad y forma del secreto.
- Qué consulta sirve para probar la clave privada sin efectos.
- Si `GET /v1/transactions/{id}` pide autenticación.
- Mínimo de monto por pago (si un pedido chico no se puede cobrar, avisar al comprador).
