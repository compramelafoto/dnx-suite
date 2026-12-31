# QR único de entrega y etiqueta única (CLF)

Fecha: 2026-12-06 · Rama: `feat/clf-qr-unico-de-entrega` · Absorbe el PR 1213 (`feat/clf-etiquetas-al-laboratorio`).

## Por qué

Hoy cada sobre impreso lleva un QR, pero hay **dos páginas de QR con reglas distintas**
(`/escolar/entrega/[token]` y `/pedido/entrega/[codigo]`) y **tres generadores de etiquetas**
(escolar vieja 2×3 en `/api/fotografo/escuelas/pedidos/[orderId]/labels`, escolar de lotes 3×8 en
`lib/design-v2/produccion.ts`, sobres de pedidos comunes 3×8 en `lib/print-batches/impresos.ts`).

Problemas concretos:
- El QR escolar le muestra a **cualquiera** (sin sesión) alumno, curso, escuela y las fotos, y le
  deja marcar «Entregado» desde «Para imprimir» (antes de imprimirse).
- Ninguna página reconoce al **cliente** ni al **admin de la escuela**: los dos son «anónimos».
- El admin de la plataforma es «fotógrafo» en el QR escolar y «anónimo» en el común.

Daniel quiere un solo criterio para todo tipo de impresión (escolar, pedido común, canje), que lo
que se ve dependa de **quién tiene la sesión iniciada**, y dejar la base para un **validador rápido**
de sobres (etapa 2, fuera de este diseño).

## Objetivos

1. Una sola página de QR para todos los sobres, que decide qué mostrar según quién escanea.
2. Una sola etiqueta (diseño y generador) para todos los sobres.
3. Las reglas de «quién ve qué y quién puede hacer qué» en un único módulo puro, con pruebas.
4. Registro de «En poder de la escuela» cuando un admin de la escuela escanea.

## No objetivos

- El validador rápido con cámara (etapa 2; este diseño deja la API lista para él).
- Cambiar el embudo de pasos de Pedidos escolares o de Impresiones.
- Rehacer el centro de descargas: se reutiliza.

## Anti-objetivos (sería un fracaso aunque funcione)

- Que un QR ya impreso deje de abrir.
- Que alguien sin sesión vea fotos, curso o el nombre completo de un chico.
- Que la vista previa de WhatsApp o de un lector de QR marque algo solo.

## Quién escanea y qué ve (decidido por Daniel)

| Actor | Qué ve | Qué puede hacer |
|---|---|---|
| **Sin sesión** | Estado, nombre del fotógrafo, nombre abreviado («Juan P.»). Sin fotos, sin curso, sin escuela, sin número de pedido | Nada. Botón «Iniciar sesión» que vuelve al QR |
| **Cliente del pedido** | Todo su pedido con fotos (con marca de agua) y qué incluye | Descargar sus digitales si las compró (enlace al centro de descargas existente). «Confirmar que lo recibí» cuando está «Listo para entregar» / «Listo para retirar» |
| **Admin de la escuela** (sólo escolar) | Todo el pedido con fotos e información | Al abrir con sesión queda registrado **«En poder de la escuela»** (quién y cuándo), visible como observación en «Para entregar». Puede marcar «Entregado» |
| **Fotógrafo dueño** | Todo, más los diseños | «Listo para entregar» y «Entregado» |
| **Laboratorio** (sólo pedidos comunes del lote) | Pedido, fotógrafo, nombre del cliente (nunca correo ni teléfono), álbum, estado, aviso «PAGADO — no cobrar», contenido del sobre y fotos con marca de agua (lo del PR 1213) | «Entregado», sólo si retira el cliente en el laboratorio |
| **Laboratorio** (sobres escolares de un lote escolar) | Alumno, cliente (sólo nombre), curso, escuela, contenido y fotos con marca de agua | «Listo para entregar» (cuando el laboratorio lo envía a la escuela). **No le avisa nada a la familia** (decidido por Daniel). Se encuentra el lote vía `PrintBatchEntry` por diseño o `schoolCopiesJobId` |
| **Admin de la plataforma** | Todo | Todo lo del fotógrafo |

Orden para decidir el actor (el primero que aplica): admin de plataforma → fotógrafo dueño →
laboratorio (cuenta o cookie del lote) → admin de la escuela → cliente → sin sesión.

Nombre de la acción del fotógrafo: **«Listo para entregar»** en todos lados. En pedidos comunes con
retiro en el laboratorio el estado se sigue llamando «Listo para retirar» para el cliente.

## Contenido de la etiqueta (decidido por Daniel)

Un solo generador, A4 3×8, misma geometría (`geometriaDeEtiqueta`), QR a la derecha.

- **Escolar:** alumno (grande) · «Compró: <cliente>» · curso · escuela · lo que incluye
  («2× 13x18 · 1× 15x21 · 3 digitales») · número de pedido · QR.
- **Común:** «<Fotógrafo> + <Cliente>» (grande) · marca «RETIRA EL CLIENTE» + laboratorio si aplica ·
  `Pedido #N · lote` · álbum · contenido · QR.
- Nunca correo, teléfono ni total.

Se borra la etiqueta escolar vieja 2×3 y su botón pasa a usar el generador único.

## Enfoques considerados

- **A (elegido por Daniel).** Una sola página/ruta que entiende todos los códigos, un solo
  generador; las direcciones viejas redirigen. Base directa para el validador.
- **B.** Dos páginas que comparten un módulo de reglas. Menos trabajo hoy; la diferencia escolar/común
  sigue y el validador tendría que conocer las dos.

## Diseño

### Ruta única

- Página nueva **`/e/[codigo]`** (corta, entra bien en un QR chico). Las páginas
  `/escolar/entrega/[token]` y `/pedido/entrega/[codigo]` pasan a redirigir (308) a `/e/[codigo]`
  con el mismo código, así los sobres ya impresos siguen andando.
- API única **`/api/e/[codigo]`**: `GET` devuelve la vista según el actor (para el validador);
  `POST { accion }` ejecuta. Las APIs viejas redirigen o delegan en ésta.
- Fotos: una sola ruta **`/api/e/[codigo]/foto/[photoId]`** (siempre con marca de agua) que exige
  un actor con derecho a ver fotos; sin sesión responde 404. Las rutas de fotos viejas
  (`/api/escolar/entrega/[codigo]/foto/[photoId]` y la que agrega el PR 1213,
  `/api/pedido/entrega/[codigo]/foto/[photoId]`) se borran o delegan en ésta con el mismo control.
- Las nuevas etiquetas imprimen `/e/<codigo>`.

### Códigos

No se inventa un código nuevo: el resolvedor prueba, en orden, los tres que ya existen.
1. Código firmado de pedido común (`leerCodigoDeEntregaDePedido`) → `PrintOrder` en un lote vivo.
2. Código firmado de canje escolar `c<pedido>.<firma>` (`leerCodigoDeCanje`) → `Order` de canje o
   compra aparte.
3. `fulfillmentQrToken` de la tienda escolar → `PreCompraOrderItem`.

Resultado común: un `PedidoDelSobre` con `tipo` (`COMUN` | `ESCOLAR_TIENDA` | `ESCOLAR_CANJE`),
dueño, escuela (si hay), comprador (`buyerUserId` / `buyerEmail`), alumno, cliente, contenido
(cantidades por tipo de impresión + digitales), fotos, paso/estado y datos internos para decidir
el actor (lote, lab, token del lote).

### Módulo de reglas (puro, con pruebas)

`lib/entrega-qr/reglas.ts`: `actorDelQr(...)`, `vistaPara(actor, pedido)` (qué campos se
devuelven; la vista se arma en el servidor y sólo viaja lo permitido) y
`accionesPermitidas(actor, pedido)`. Reemplaza a `entrega-del-pedido.ts` y a `accionesPosibles`
de `entrega-por-qr.ts`.

Reglas de acciones:
- Fotógrafo / admin de plataforma, escolar: «Listo para entregar» sólo desde «Para imprimir» o
  «En el laboratorio» (como hoy); «Entregado» desde «En el laboratorio» o «Para entregar», **no**
  desde «Para imprimir» (cambio respecto de hoy). *Llamada del diseñador.*
- Fotógrafo / admin de plataforma, común: exactamente igual que hoy (`accionesPermitidas` de
  `entrega-del-pedido.ts`: «Entregado» se permite desde `CREATED` porque el fotógrafo puede mover
  cualquier paso a mano).
- Admin de la escuela: «Entregado» cuando está en «Para entregar».
- Cliente: «Confirmar que lo recibí» sólo cuando está listo para entregar/retirar.
- Laboratorio: «Entregado» sólo si retira el cliente.
- Sin sesión: nada.

### Identificar a cada actor

- **Cliente:** sesión cuyo `id` es el comprador, o cuyo correo verificado (`emailVerifiedAt`)
  coincide sin distinguir mayúsculas. Los campos según el tipo: común → `Order` del álbum vía
  `PrintBatchEntry.albumOrderId` (`buyerUserId`, `buyerEmail`), con `PrintOrder.clientId` /
  `customerEmail` de respaldo; canje escolar → `Order` (`buyerUserId`, `buyerEmail`) y el de su pack;
  tienda escolar → `PreCompraOrder` (`buyerUserId`, `buyerEmail`).
- **Admin de la escuela:** `SchoolOrganizer` `ACTIVE` del `schoolId` del álbum del pedido.
- **Laboratorio y fotógrafo:** como hoy (`sobre-del-pedido.ts`).

### «En poder de la escuela»

Tabla nueva `EntregaEvento` (migración a mano, ver memoria de migraciones de CLF):
`id`, `tipoPedido`, `pedidoId`, `evento` (`EN_ESCUELA` | `LISTO` | `ENTREGADO` | `RECIBIDO`),
`userId` (nullable), `nota`, `createdAt`. Índice por (`tipoPedido`, `pedidoId`).

- Cuando un admin de la escuela **con sesión** abre el QR de un pedido escolar que todavía no tiene
  `EN_ESCUELA`, se registra el evento (una sola vez) **y el pedido pasa a «Para entregar»** si
  estaba antes (decidido por Daniel): tienda → ítem `AT_SCHOOL` + `printedAt`; canje → `printedAt`
  del diseño o de `SchoolCopiesPrintJob`. Si ya estaba entregado o cancelado, sólo se muestra.
  Desde «Por canjear», «Revisar diseño» o «Cambios pedidos» no se mueve (no puede estar impreso):
  se registra el evento igual y se avisa al fotógrafo en la observación. Las vistas previas de WhatsApp no tienen sesión,
  así que no lo disparan. Se hace en el `GET` de la API, no en el render de la página.
- También se registran ahí los movimientos hechos desde el QR (historial único para el validador).
- Pedidos escolares → «Para entregar» muestra la observación «En poder de la escuela · <nombre> ·
  <fecha y hora ART>».

### Descarga de digitales del cliente (decidido por Daniel)

- La familia **nunca** descarga el librito ni nada armado con plantilla.
- Sí descarga las **fotos digitales que le corresponden**: si el pedido incluía, además del librito
  o las copias, la versión digital de esas fotos, esas fotos (sin plantilla) están en el centro de
  descargas.
- Mecanismo: los digitales son ítems `DIGITAL` del `Order` (canje escolar, compra aparte, pedido
  común). Si el actor es el cliente y hay ítems `DIGITAL`: enlace al centro de descargas existente
  (`/descargas/[token]`, `OrderDownloadToken`), generando el token si falta con la misma función
  que usa el correo de compra (`createClientDownloadToken`). Verificar que el centro sólo entregue
  esas fotos y nunca el render del librito.
- Tienda escolar (`PreCompraOrder`): hoy no tiene ítems digitales; no lleva botón de descarga.
  Si en el futuro los tiene, sigue la misma regla.
- Token vencido o álbum ya limpiado: el botón no aparece y se muestra «Las descargas de este pedido
  ya no están disponibles. Consultá al fotógrafo».

### PR 1213

Se trae su commit (`bbd07774`) a esta rama resolviendo conflictos con main (tres archivos:
`app/api/fotografo/escolar/lotes/zip/route.ts`, `app/lab/lote/[token]/PuertaDelLote.tsx`,
`lib/design-v2/copias-en-produccion.ts`). Lo que suma
(SOBRES.pdf en el ZIP del lab, botón en `/lab/lote/[token]`, `000 - ETIQUETAS.pdf` en el ZIP escolar,
QR con contenido y fotos, «Compró: <nombre>») se adapta al generador único y a `/e/[codigo]`. El
PR 1213 se cierra apuntando al nuevo.

## Restricciones

- CLF no tiene staging: se prueba local contra la base de la rama de Neon de prueba y se recorre en
  navegador cada actor antes de fusionar.
- La migración se aplica a mano y se registra con su checksum.
- `next build` real antes de fusionar (el CI no compila CLF).
- Textos en español, hora argentina.

## Lo que queda para quien construye

- Diseño visual exacto de `/e/[codigo]` (partir de `EntregaDelSobre.tsx`).
- Cómo se ve la observación en «Para entregar».
- Nombres internos de funciones y archivos.
