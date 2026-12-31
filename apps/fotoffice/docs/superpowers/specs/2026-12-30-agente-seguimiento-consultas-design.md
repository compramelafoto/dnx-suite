# Agente de Seguimiento de consultas (FOTOFFICE · DNX Estudio): diseño

Fecha: 30/12/2026. Pedido por Daniel. Es el agente 2 de la hoja de ruta (después de Cobranzas).

## Para qué

Daniel lo dijo así: «cada uno vende sus propias consultas; si tenemos recordatorios diarios de lo que quedó pendiente de cerrar, vamos a mejorar la tasa de cierre».

Los datos de producción del 30/12 muestran por qué:

- **73 presupuestos sin seguimiento**, enviados entre el 1/11 y el 18/12: 47 los abrió el cliente («Visto») y 26 ni se abrieron («Enviado»).
- **Ninguna consulta tiene dueña.** 90 están a nombre de la cuenta del dueño (la mayoría viejas) y 70 recientes no tienen a nadie. Los presupuestos tampoco tienen vendedora (`vendedorUserId`).
- **Ningún cliente escribió en las últimas 24 horas**, así que hoy sólo se les puede escribir por WhatsApp con una plantilla aprobada por Meta.
- **61 de los 73 presupuestos ya vencieron** por fecha (validez de 15 días).

El agente hace dos cosas:

1. Le da a cada consulta abierta una **dueña**, que es quien la vende y quien cobra la comisión.
2. Todos los días le arma a cada dueña su **lista de pendientes de cerrar**, con el mensaje de seguimiento ya escrito. Ella lo aprueba y sale por WhatsApp desde el número de DNX, por la Bandeja.

## Objetivos

- Que cada consulta abierta, de cualquier categoría, tenga dueña y que la comisión del 10 % sea de quien la vende. **Daniel decidió el 30/12 que la comisión rige para todas las ventas con vendedora, no sólo las de eventos:** el porcentaje sigue siendo `comisionVentaEventoPct` (el texto de Configuración pasa a decir «Comisión por venta») y se calcula igual que hoy, sobre el total del pedido.
- Que ningún presupuesto quede sin seguimiento por olvido.
- Que el mensaje salga del número de DNX y que la respuesta vuelva a la Bandeja, a nombre de su vendedora.
- Que Daniel vea cada semana la tasa de cierre de cada vendedora.

## Lo que no hace (por ahora)

- **Nada sale sin que la dueña lo apruebe.**
- No hace descuentos, no cambia precios y no negocia. Si el cliente pide otra cosa, la vendedora contesta desde la Bandeja.
- No toca las consultas creadas hace más de 90 días: las 79 viejas de Alboom siguen como están.
- No marca nada como perdido solo.
- No reemplaza el primer WhatsApp automático de la cotización de eventos dentro de las 24 horas (`lib/presupuestos/seguimiento-whatsapp.ts`): ese sigue igual, porque sale gratis y dentro de la ventana.

## Lo que haría que fracase aunque funcione

- **Que el cliente reciba dos seguimientos el mismo día** (el automático y el del agente). Ver «Convivencia con el seguimiento automático».
- **Que se le escriba a alguien que ya señó, ya contrató o ya dijo que no.** Se vuelve a mirar todo al proponer y otra vez justo antes de enviar.
- **Que una vendedora se quede con consultas que no sigue.** Si no resuelve sus propuestas, el caso le llega a Daniel (ver «Propuesta sin resolver»).
- **Que la comisión vaya a la persona equivocada.** La dueña de la consulta y la vendedora del presupuesto son siempre la misma persona.
- **Que el tono suene insistente.** Como máximo dos mensajes, con 4 días entre ellos, y después se le pregunta a la vendedora si la da por perdida.

## Enfoques considerados

- **A. Agente con propuesta y aprobación, como Cobranzas (elegido por Daniel).** Reusa todo lo que ya funciona: plantillas de Meta, Bandeja, el bot que vuelve solo a atender, «Mi día» y Telegram.
- **B. Sólo recordatorios.** Una tarea del tipo «escribile a Laura» y la vendedora redacta. Es más simple, pero no le ahorra trabajo y se olvida. Descartado.
- **C. Todo automático.** Va en contra de la regla de que, al principio, nada le llega al cliente sin aprobación humana. Descartado.

Para enviar, Daniel eligió **desde DNX con plantilla** (y no desde el celular de cada una): así la respuesta queda en FOTOFFICE y se puede medir quién cerró qué.

## Cómo funciona

### La dueña de una consulta

La dueña se guarda en una **columna nueva de la consulta**, `FotofficeConsulta.vendedoraUserId` (Int?, sin FK, como `vendedorUserId` del presupuesto). No se usa el `ownerUserId` del recorrido de venta, porque el circuito lo reemplaza por el responsable de cada etapa al avanzar (`entrarConResponsable` en `lib/circuitos/recorridos.ts`) y la dueña no puede cambiar sola. El recorrido sigue funcionando como hoy.

Cuando una consulta recibe dueña (o cambia de dueña), en la misma transacción:

- **los presupuestos de esa consulta** (no los de otras consultas del mismo cliente) que siguen abiertos (ENVIADO, VISTO o BORRADOR, sin aceptar, sin rechazar y sin pedido) pasan a tener `vendedorUserId` = la dueña, **aunque tuvieran otra vendedora**. No se toca su `ownerUserId`. Los pedidos ya creados conservan la vendedora que tenían: una venta cerrada no cambia de dueña;
- un **presupuesto nuevo** de esa consulta nace con la dueña como vendedora. `vendedorDelCliente` se amplía: primero mira la dueña de la consulta y, si no hay, sigue con la regla actual del chat tomado;
- **el chat no cambia de estado.** El bot sigue atendiendo al cliente; sólo se anota en el chat que tiene vendedora (`vendedorUserId`), para que la Bandeja la muestre y para saber a quién pasárselo cuando el cliente conteste un seguimiento.

Y al revés: quien toma un chat de evento desde Disponibles en la Bandeja pasa a ser la dueña de la consulta abierta más reciente de ese cliente (el chat queda en HUMANO, como hoy). **Las dos puertas dejan a la misma dueña.**

**El plazo de 24 horas de Disponibles** (si quien toma un chat no le escribe al cliente, vuelve a Disponibles) sigue igual para quien toma en la Bandeja, con un agregado: **aprobar o descartar un seguimiento de esa consulta cuenta como atenderla** y apaga el plazo, igual que escribir desde el panel. El reparto inicial y «Me la quedo» en Consultas **no ponen plazo**: la dueña sólo se pierde si se la quita una persona o si lo hace la regla de «Propuesta sin resolver».

Sólo puede ser dueña alguien del equipo con permiso para gestionar Consultas (`puedeSerResponsable`). La cuenta del dueño del espacio no cuenta como vendedora: una consulta a su nombre se trata como «sin dueña».

### Reparto inicial (una sola vez, en la puesta en marcha)

Para cada consulta abierta (Nueva, Contactada, Presupuestada o Interesada) creada en los últimos 90 días:

1. Si el último chat de WhatsApp del cliente lo atiende o lo resolvió una persona del equipo que no es el dueño, la consulta pasa a ella.
2. Si no, queda **sin dueña** y aparece en Disponibles.

Si la consulta ya tenía un chat tomado en la Bandeja, la toma se respeta tal cual. Con los datos del 30/12: 2 consultas pasan a Sabi y unas 85 quedan en Disponibles. El reparto se corre con un guion que primero muestra la lista sin tocar nada y después la aplica.

### Disponibles para las consultas sin dueña

La Bandeja ya tiene «Disponibles», pero es una lista de **chats**. Las consultas que entraron por el formulario web o por correo no tienen chat (35 de 87 el 30/12). Por eso:

- En **Consultas** se suma la vista «Disponibles»: las consultas abiertas sin dueña, con el botón «Me la quedo».
- En **«Mi día»**, cada persona del equipo con permiso de Consultas ve «Hay N consultas sin dueña» con un enlace a esa vista.
- Las que tienen chat siguen apareciendo también en la Disponibles de la Bandeja. Tomarlas en un lugar las saca del otro.
- Las consultas nuevas siguen la regla que ya existe en Configuración → Consultas: con responsable fijo, son de esa persona; en modo «Disponibles», quedan sin dueña hasta que alguien las tome.
- Si la regla de 24 horas devuelve un chat a Disponibles, la consulta también vuelve a quedar sin dueña.

### Qué consultas siguen

Cada corrida (dentro del cron de «Mi día», como Cobranzas) toma, por espacio con agentes vigentes, las consultas que cumplen todo esto:

- abierta, creada en los últimos 90 días y con dueña, **de cualquier categoría** (eventos, sesiones y demás: decidido por Daniel el 30/12);
- tiene un presupuesto ENVIADO o VISTO (aunque esté vencido por fecha), sin aceptar, sin rechazar y sin pedido (si tiene varios, el más reciente);
- la fecha del evento no pasó (o no está cargada);
- no hay seña ni pedido para ese cliente y esa consulta;
- el cliente no escribió por WhatsApp después del último envío del presupuesto ni después del último seguimiento.

Las consultas abiertas con dueña **sin presupuesto** no reciben mensaje: a la dueña le aparece en «Mi día» la tarea «Mandale presupuesto a X», con la fecha de la consulta.

### La escalera (por consulta)

| Paso | Cuándo se propone | Qué sale |
|---|---|---|
| 1 · Seguimiento | Si el cliente abrió el presupuesto: 2 días después de la primera vista. Si no lo abrió: 3 días después del envío. | Mensaje corto que retoma el presupuesto, con el enlace |
| 2 · Segundo seguimiento | 4 días después de resuelto el paso 1, si sigue sin contestar | Mensaje más directo, que pregunta si quiere reservar la fecha o si le quedó alguna duda |
| 3 · ¿Perdida? | 7 días después de resuelto el paso 2, si sigue sin contestar | Ningún mensaje: la dueña elige «Marcar como perdida» (con el motivo, de `FotofficeLossReason`) o «Seguir 7 días más» |

Cómo se avanza:

- **«Resuelto»** quiere decir aprobado (enviado) o descartado. Descartar cuenta como hecho, porque se descarta cuando ya se habló con el cliente por otro lado.
- **«Seguir 7 días más»** vuelve a proponer el paso 3 una semana después. No manda nada.
- **Si el cliente contesta** en cualquier momento, la escalera se corta, el chat queda asignado a la dueña (con la marca «Nuevo para vos» que ya usa la Bandeja) y en su «Mi día» aparece «X contestó tu seguimiento».
- **Si se manda una versión nueva del presupuesto**, la escalera vuelve al paso 1, contando desde ese envío.

### Propuesta sin resolver

- Si la dueña no la resuelve dentro del plazo (48 horas por omisión), le llega a Daniel con el mecanismo actual de vencidas (`lib/agentes/vencidas.ts`).
- A los 7 días de creada sin resolver pasa a `VENCIDA` y cuenta como resuelta, para que la escalera no se trabe.

### El mensaje

**Fuera de la ventana de 24 horas** (el caso más común) sale una plantilla aprobada por Meta:

- **Paso 1:** `seguimiento_cotizacion`, que **ya está aprobada en DNX** (categoría Marketing, `es_AR`), con el nombre de pila, el tipo de evento («tus 15», «tu casamiento») y el botón al presupuesto. Se arma con lo que ya existe (`sugerirValores`, `tipoDeEvento`, `nombreDePila`).
- **Paso 2:** una plantilla nueva, nombre tentativo `segundo_seguimiento_cotizacion`, que hay que presentar a Meta. Ejemplo: «Hola {{1}}, ¿pudiste ver la propuesta para {{2}}? Si querés, te reservamos la fecha o te ayudamos con cualquier duda. Escribinos por acá.» Mientras Meta no la apruebe, el paso 2 queda en espera y en «Mi día» aparece «Esperando que Meta apruebe la plantilla del segundo seguimiento».

**Dentro de la ventana de 24 horas** sale texto libre escrito por Claude: 2 a 4 líneas, cálido, firmado por el estudio, con el enlace al presupuesto agregado por el código. Claude recibe el nombre, el tipo de evento, la fecha, si abrió el presupuesto y cuántas veces, qué opción vio (si se sabe) y lo aprendido de correcciones anteriores. **Claude nunca escribe precios, descuentos ni promesas.**

**Cliente sin teléfono** (2 de 87 el 30/12): la propuesta sale igual, para mandar por correo desde la plantilla automática de seguimiento de presupuestos. Si tampoco tiene correo, se muestra el texto para copiar, y copiarlo cuenta como aprobarlo.

### Presupuesto vencido

Decidido por Daniel el 30/12: **renovar con un toque.** Un presupuesto vencido no corta la escalera mientras la consulta siga abierta y el evento no haya pasado.

- La propuesta avisa «El presupuesto venció el 12/12» y el botón de aprobar dice **«Renovar 15 días y mandar»**.
- Al aprobar, en la misma acción: la validez de ese presupuesto pasa a hoy + `validityDays` de Configuración → Presupuestos (15 en DNX), **a los mismos precios y sin versión nueva**, y después sale el seguimiento con el enlace. La renovación queda en el historial del presupuesto («Renovado por Sabi»).
- Descartar no renueva nada.
- Para el estado del presupuesto se usa la validez guardada (`validUntil`), como `estadoEfectivo`, aunque el campo `status` diga ENVIADO o VISTO.

### Aprobar, corregir y descartar

Funciona como en Cobranzas: desde Telegram (botones con prefijo `sc`; para corregir se responde al mensaje) o desde «Mi día».

- **Aprobar.** Se vuelve a mirar todo (que siga abierta, sin seña, sin respuesta del cliente). Si ya no corresponde, contesta «Ya no hace falta: X ya contestó» o «ya señó» y cierra la propuesta. Si corresponde, manda texto o plantilla según la ventana. Queda en la Bandeja con la nota «Seguimiento enviado por Sabi». Si el chat lo atiende el bot, se pausa como en Cobranzas (`pausarDesdeElSistema`); si ya lo atiende la dueña, no se toca. Si el cliente contesta después de un seguimiento, el chat pasa a la dueña (HUMANO, asignado a ella, «Nuevo para vos»), sea cual sea su estado.
- **Corregir.** Sólo dentro de la ventana, con un tope de 5 correcciones. La plantilla no se corrige; esto se aclara en la tarjeta.
- **Descartar.** Este paso no se manda.

### Convivencia con el seguimiento automático

El 30/12 DNX tiene apagado el correo de seguimiento de presupuestos (`followUpEnabled` false) y prendido el seguimiento de cotizaciones de eventos (`lib/presupuestos/seguimiento-whatsapp.ts`): un WhatsApp dentro de las 24 horas y correos a los 2, 7 y 12 días.

- El WhatsApp de las primeras 24 horas sigue igual.
- **Los correos de los 2, 7 y 12 días no salen para las consultas que sigue el agente** (con dueña y con el agente vigente). Así el cliente no recibe dos seguimientos el mismo día. Para las consultas sin dueña, los correos siguen como hoy.

### Lo que ve Daniel

**Todos los lunes, por Telegram**, un resumen de la semana anterior:

- por vendedora: consultas que tiene, presupuestos seguidos, consultas ganadas y perdidas, y tasa de cierre (ganadas sobre cerradas);
- dinero en presupuestos todavía abiertos, sumando el total de la opción más elegida o el total del presupuesto;
- cuántas consultas siguen sin dueña.

### Datos nuevos

Una tabla propia, como `FotofficeCobranza`, con nombre tentativo `FotofficeSeguimiento`:

| Campo | Qué guarda |
|---|---|
| `id`, `workspaceId`, `consultaLeadId`, `presupuestoId` | Identificación |
| `versionId` | La versión del presupuesto que se sigue (una nueva reinicia la escalera) |
| `duenaUserId` | A quién se le propuso |
| `paso` | 1, 2 o 3 |
| `via` | TEXTO, PLANTILLA, CORREO o COPIA |
| `texto` | La parte de Claude (vacío con plantilla) |
| `estado` | PENDIENTE, ENVIADA, DESCARTADA, PERDIDA, POSPUESTA, YA_NO_HACE_FALTA o VENCIDA |
| `error` | El error del envío, si hubo |
| `correcciones`, `correccionesPedidas` | Las correcciones |
| `venceEn`, `creadaEn`, `resueltaEn`, `resueltaPor` | Fechas y quién la resolvió |

Además:

- La restricción única (`versionId`, `paso`, `creadaEn::date`) evita proponer dos veces lo mismo el mismo día.
- `SEGUIMIENTO` se suma a `AGENTES` en `lib/agentes/catalogo.ts`, con plazo de 48 horas y prefijo `sc`, y se amplían las restricciones `agente_check` de `FotofficeAgenteResponsable` y `FotofficeAgenteMensaje`.
- La misma migración agrega `FotofficeConsulta.vendedoraUserId` (Int?, con índice por `workspaceId`).
- La migración se aplica a mano antes del deploy, como las anteriores.

**El responsable del agente es distinto en este caso.** No hay una sola persona: cada propuesta va a la dueña de su consulta. La fila de `FotofficeAgenteResponsable` define sólo el plazo y si el agente está encendido. Si la dueña no tiene Telegram conectado, la propuesta igual aparece en su «Mi día».

### Topes y costo

- Hasta 15 propuestas por corrida y por espacio. Primero van las de presupuestos vistos y después las más viejas.
- Claude sólo se usa dentro de la ventana: una llamada corta por propuesta y por corrección.
- `seguimiento_cotizacion` es de categoría Marketing: Meta la cobra más que una de Utilidad. Con unas 100 por mes, el costo sigue siendo bajo frente a una seña.

## Puesta en marcha (fuera del código)

1. Presentar a Meta la plantilla del segundo seguimiento (WABA `288314434371834`, la de FOTOFFICE; no la otra «DNX Estudio» del selector).
2. Aplicar la migración.
3. Correr el reparto inicial: primero ver la lista y después aplicarla.
4. Encender el agente en Equipo → «Mi día» → «Agentes».
5. **Las chicas están de vacaciones a fin de diciembre.** Conviene encenderlo cuando vuelvan. Mientras tanto, las propuestas vencidas le llegarían a Daniel.

## Lo que queda a criterio de quien lo construya

- El prompt exacto, en el tono de Saludos y Cobranzas.
- Cómo se ve la vista «Disponibles» en Consultas (puede ser un filtro del tablero con el botón «Me la quedo»).
- Cómo se ve la tarjeta en «Mi día», reusando la de Cobranzas.
- Los textos de Telegram, en el estilo de `TEXTOS_SALUDO`.

## Decisiones tomadas en el diseño (para que Daniel las revise)

1. La dueña es una columna nueva de la consulta (no el responsable del circuito); la vendedora de sus presupuestos abiertos se iguala a ella, aun si tenían otra; los pedidos ya creados no cambian.
10. Tener dueña no calla al bot; el chat pasa a la dueña cuando el cliente contesta un seguimiento.
11. Aprobar o descartar un seguimiento apaga el plazo de 24 horas de Disponibles; el reparto inicial y la toma desde Consultas no tienen plazo.
2. La cuenta del dueño no cuenta como vendedora: sus consultas recientes van a Disponibles.
3. Hay una vista «Disponibles» nueva en Consultas para las consultas que no tienen chat.
4. Dos mensajes (a los 2 o 3 días y 4 días después) y después la pregunta «¿perdida?», que la dueña confirma.
5. Las consultas sin presupuesto reciben una tarea, no un mensaje.
6. El paso 1 usa `seguimiento_cotizacion`, que ya está aprobada; el paso 2 necesita una plantilla nueva.
7. Los correos automáticos de los 2, 7 y 12 días no salen para las consultas que sigue el agente.
8. Si el cliente contesta, el chat va directo a su dueña.
9. Resumen semanal para Daniel los lunes.
12. (Daniel) Presupuesto vencido: se renueva con un toque, a los mismos precios, al aprobar el seguimiento.
13. (Daniel) Entran todas las categorías y la comisión del 10 % rige para todas las ventas con vendedora.
