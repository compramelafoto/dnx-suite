# Agente de Cobranzas (FOTOFFICE · DNX Estudio): diseño

Fecha: 27/12/2026. Pedido por Daniel. Responsable del agente: Cami (User 997).

## Para qué

Hoy, cuando una cuota de un pedido vence, el sistema manda uno o dos correos automáticos (`lib/pedidos/recordatorios.ts`). Esos correos se leen poco y nadie sigue el caso de forma ordenada. Al 27/12 hay 15 cuotas vencidas en los últimos 90 días, que suman $1.168.050.

El agente prepara cada día un mensaje de WhatsApp para cada cliente atrasado. El mensaje lleva **los datos de la cuenta y el monto exacto a transferir**; no lleva un enlace de pago (lo decidió Daniel). Cami lo revisa y lo aprueba, y el mensaje sale solo desde el número de DNX, por la Bandeja. Si el cliente sigue sin pagar, el agente sube el tono de a poco y al final le pide a Cami que lo llame. Si tampoco así paga, el caso pasa a Daniel.

Daniel quiere cobrar lo que se debe sin perseguir él a nadie y sin que el cliente se sienta maltratado.

## Objetivos

- Que cada cuota vencida tenga un reclamo preparado, sin que nadie tenga que acordarse.
- Que el mensaje salga del número de WhatsApp de DNX (+54 9 341 341-9869), nunca de un número personal.
- Que el cliente reciba los datos exactos para transferir y el monto, y que conteste en la misma conversación de la Bandeja.
- Que el agente deje de reclamar apenas la cuota queda paga.

## Lo que no hace (por ahora)

- Nada sale sin que Cami lo apruebe.
- No acredita el comprobante solo: el cobro lo registra Cami a mano en el pedido, como hoy. Para cuotas no existe acreditación automática (el bot sólo concilia pedidos de copias o creados por él). Por eso **no se usa el monto único**: se pide el saldo justo, para que el cobro entre sin excedentes.
- No reclama cuotas vencidas hace más de 90 días. Las 156 cuotas viejas que vinieron de Alboom ($8,6 millones; según Daniel, casi todas pagadas por fuera) siguen en «Cuotas para revisar» del dueño.
- No reclama cargos extra opcionales (cuotas `cargo-<cuotaId>` de `lib/pedidos/imputacion.ts`): no son deuda.
- No avisa de cuotas por vencer: eso ya lo hacen los correos `ANTES`.
- No toca la Caja ni negocia planes. Si el cliente pide otra fecha, Cami cambia el vencimiento en el pedido y la escalera vuelve a empezar.

## Lo que haría que fracase aunque funcione

- **Que el cliente reciba un número de cuenta o un monto equivocado.** Claude **nunca** escribe los datos bancarios ni el monto. Los agrega el código, tal cual están en Configuración y en la cuota.
- **Que se le reclame a alguien que ya pagó.** Se vuelve a mirar el saldo al proponer y otra vez justo antes de enviar.
- **Que el tono suene a reproche o que lleguen mensajes todos los días.** Hay como máximo dos mensajes y un llamado, con una semana entre cada uno.

## Restricciones

- **Datos para transferir.** Salen de `FotofficeCobroAjustes` (alias, CBU/CVU, titular, CUIT y banco), en Configuración → Presupuestos. En DNX ya están cargados. Si a un espacio le faltan el alias y el CBU, el agente no propone nada y en «Mi día» del responsable aparece este aviso: «Cargá los datos para transferir en Configuración → Presupuestos».
- **Envío.** Usa la conexión de WhatsApp del espacio (`FotofficeWaConexion`; en DNX está en modo REAL) y las funciones existentes de la Bandeja: `enviarTexto` dentro de la ventana de 24 horas y `enviarPlantilla` fuera de ella (`lib/bandeja/plantilla-meta.ts`). Si el espacio no tiene WhatsApp conectado, el agente no propone nada.
- **Interruptor.** Es el mismo de los otros agentes con responsable (`agentesVigentes`). El responsable y el plazo se eligen en Equipo → «Mi día» → «Agentes» (`FotofficeAgenteResponsable`).
- **Formato de montos y textos.** Pesos con punto de miles y sin centavos cuando son cero (`$150.000`). Fechas en hora de Argentina. Tono cálido, firmado por el estudio, y siempre «dinero», nunca «plata».

## Enfoques considerados

- **A. El agente escribe y Cami lo manda con un toque desde su celular.** Se eligió primero, pero el WhatsApp del celular de Cami es el personal: el cliente vería su número y el comprobante le llegaría a ella. Se descartó.
- **B. Cami aprueba y el mensaje sale por la Bandeja desde el número de DNX (elegido).** Daniel lo eligió, con instrucciones para transferir en lugar de un enlace de pago. Fuera de la ventana de 24 horas exige plantillas aprobadas por Meta. DNX ya tiene una aprobada (`seguimiento_cotizacion`), así que el camino está probado.
- **C. Solo más correos automáticos, sin Claude.** Es lo más barato, pero los correos son genéricos y se leen poco. Se descartó.

## Cómo funciona

### Qué cuotas mira

Cada corrida (dentro del cron de «Mi día», como Saludos) toma, por cada espacio con agentes vigentes, las cuotas que cumplen todo esto:

- saldo mayor a 0 (importe menos los cobros imputados no anulados, como en `planesDe` / `imputadoPorCuota`);
- el pedido no está cancelado;
- no es un cargo extra opcional;
- vencieron entre hace 90 días y ayer.

Las cuotas se agrupan por pedido: **un reclamo por pedido**, aunque tenga varias cuotas vencidas, por la suma de sus saldos.

### La escalera (por pedido)

| Paso | Cuándo se propone | Qué sale |
|---|---|---|
| 1 · Recordatorio | Desde el día siguiente al vencimiento | Un mensaje amable con los datos para transferir |
| 2 · Segundo aviso | 7 días después de resuelto el paso 1, si sigue sin pagar | Un mensaje más claro, que pide una fecha de pago |
| 3 · Llamado | 7 días después de resuelto el paso 2, si sigue sin pagar | Ningún mensaje: Cami recibe en «Mi día» la tarea «Llamar a X por la cuota vencida», con el teléfono, lo adeudado y lo que ya se le mandó |

Cómo se avanza y cuándo se reinicia:

- **Aviso a Daniel.** Si se resuelve el paso 3 y la deuda sigue 7 días después, se le avisa a Daniel por Telegram una sola vez.
- **«Resuelto»** quiere decir aprobado (enviado) o descartado. Un paso descartado cuenta como hecho, porque Cami descarta cuando ya habló con el cliente por otro lado.
- **Propuesta sin resolver.** Si nadie la resuelve dentro del plazo (48 horas por omisión), le llega a Daniel con el mecanismo actual de vencidas (`lib/agentes/vencidas.ts`). Si a los 7 días de creada sigue sin resolver, pasa a `VENCIDA` y cuenta como resuelta, para que la escalera no se trabe.
- **Reinicio.** La escalera de un pedido vuelve al paso 1 cuando cambia su vencimiento base, que es el vencimiento más viejo entre sus cuotas con saldo. Eso pasa si se paga la cuota más vieja o si se le cambia la fecha. Si se suma una cuota vencida nueva mientras la escalera avanza, la escalera no se reinicia: el próximo paso ya pide el total actualizado.

### El mensaje

**Dentro de la ventana de 24 horas** (el cliente escribió hace menos de 24 horas) sale texto libre, en dos partes:

1. **El texto de Claude:** corto, de 3 a 5 líneas. Claude recibe el nombre del cliente, el trabajo y la fecha del evento, cuántas cuotas pagó de cuántas, los días de atraso, el número de paso y lo que se aprendió de las correcciones anteriores (como `aprendidoDelEspacio` en Saludos). El texto no menciona cifras ni datos bancarios.
2. **El bloque fijo**, que arma el código:

```
Monto a transferir: $150.000
Alias: …
CBU/CVU: …
Titular: … · CUIT: … · Banco: …
Cuando transfieras, mandanos el comprobante por acá. 🙌
```

**Fuera de la ventana** (el caso más común) sale una plantilla aprobada por Meta, en categoría «Utilidad» y en `es_AR`. Hay una para cada paso:

- `recordatorio_cuota` (paso 1): «Hola {{1}}, te escribimos de DNX por la cuota de {{2}}. Quedó pendiente un saldo de {{3}}. Podés transferirlo a: Alias {{4}} · CBU/CVU {{5}} · Titular {{6}}. Cuando transfieras, mandanos el comprobante por acá. ¡Gracias!»
- `segundo_aviso_cuota` (paso 2): el mismo contenido, más directo, y pide una fecha de pago.

El texto final de las plantillas lo decide quien las presente a Meta. Fuera de la ventana, Cami ve en la propuesta la plantilla con los valores ya puestos. Corregir no aplica: solo aprueba o descarta. Esto se le explica en la tarjeta.

**Antes de que Meta apruebe las plantillas,** las propuestas que caigan fuera de la ventana quedan en espera: no se proponen y en «Mi día» aparece «Esperando que Meta apruebe las plantillas de cobranza». Las que están dentro de la ventana salen igual.

### Aprobar, corregir y descartar

Funciona como en Saludos: desde Telegram (botones `co:a:<id>` y `co:d:<id>`; para corregir se responde al mensaje) o desde «Mi día».

- **Aprobar.** El agente vuelve a leer el saldo:
  - Si ya está pago, contesta «Ya está paga, no se mandó nada» y cierra la propuesta como `PAGADA`.
  - Si no, vuelve a mirar la ventana de 24 horas y manda texto libre o plantilla, según corresponda, desde la conexión de DNX. El mensaje queda en la conversación de la Bandeja, con la nota de quién lo mandó. El bot se pausa durante `pausaBotHoras` (el chat queda en «Sin asignar», así el equipo ve la respuesta o el comprobante) y después vuelve a atender solo; si una persona ya atendía el chat, no se toca (decidido por Daniel el 30/12/2026).
  - Si Meta rechaza el envío, la propuesta vuelve a `PENDIENTE` con el error a la vista.
- **Corregir.** Solo se puede dentro de la ventana. Claude reescribe su parte y el bloque fijo no cambia. El tope es de 5 correcciones.
- **Descartar.** No se manda este paso.
- **Cliente sin teléfono** (o con un teléfono que WhatsApp no acepta). Igual se propone, pero sin botón de enviar: aparece «No tiene teléfono cargado: copiá el mensaje y mandalo por otro lado» y el texto para copiar. Copiarlo cuenta como aprobarlo.

### Cuando el cliente paga

El comprobante llega a la Bandeja. Cami registra el cobro en el pedido, como hoy, y la cuota queda paga. Si el cliente paga por otra vía, alguien lo registra en Ventas o en la Caja. En los dos casos, la siguiente corrida ve el saldo en 0, cierra como `PAGADA` cualquier propuesta pendiente de ese pedido y no propone más.

### Datos nuevos

Una tabla propia, como `FotofficeSaludo`, con nombre tentativo `FotofficeCobranza`:

| Campo | Qué guarda |
|---|---|
| `id`, `workspaceId`, `pedidoId` | Identificación |
| `cuotaIds` | Json con las cuotas que cubre |
| `montoArs` | El monto propuesto |
| `vencimientoBase` | `@db.Date` |
| `paso` | 1, 2 o 3 |
| `via` | TEXTO o PLANTILLA, según cómo salió |
| `texto` | La parte de Claude |
| `estado` | PENDIENTE, ENVIADA, DESCARTADA, PAGADA o VENCIDA |
| `error` | El error del envío, si lo hubo |
| `correcciones`, `correccionesPedidas` | Las correcciones |
| `venceEn`, `creadaEn`, `resueltaEn`, `resueltaPor` | Fechas y quién la resolvió |
| `avisoDaniel` | `DateTime?` |

Además:

- La restricción única (`pedidoId`, `vencimientoBase`, `paso`) evita proponer dos veces lo mismo.
- La migración se aplica a mano antes del deploy, como las anteriores.
- `COBRANZAS` se suma a `AGENTES` en `lib/agentes/catalogo.ts`, con plazo de 48 horas y prefijo `co`.

### Topes y costo

- Hasta 10 propuestas por corrida y por espacio, primero las más atrasadas.
- Claude solo se usa dentro de la ventana: una llamada corta por propuesta y por corrección.
- Cada plantilla enviada la cobra Meta según su categoría. Con unas 15 por mes, el costo es mínimo.

### Con los correos automáticos

Los correos `RECORDATORIO_VENCIDA` siguen como están. Si en la práctica molestan, se apagan desde Ajustes de pedidos.

## Puesta en marcha (fuera del código)

1. Presentar las dos plantillas a Meta desde el negocio de DNX (WABA `288314434371834`) y esperar la aprobación.
2. Aplicar la migración.
3. Elegir a Cami como responsable de Cobranzas en Equipo.

## Lo que queda a criterio de quien lo construya

- El prompt exacto, en el tono de Saludos.
- Cómo se ve la tarjeta en «Mi día»: puede reusar la de Saludos, con el bloque fijo o la plantilla a la vista.
- Los textos de las respuestas de Telegram, en el estilo de `TEXTOS_SALUDO`.
- Cómo se marca la conversación de la Bandeja como tomada por Cami, usando lo que ya existe para que una persona tome un chat.

## Decisiones tomadas en el diseño (para que Daniel las revise)

1. Tres pasos con 7 días entre cada uno; el tercero es un llamado, no un mensaje.
2. Un reclamo por pedido, por el total de sus saldos.
3. Una propuesta sin resolver se vence a los 7 días y la escalera sigue.
4. Los cargos extra opcionales quedan afuera.
5. Fuera de la ventana de 24 horas, la plantilla no se puede corregir.
6. Responsable Cami con 48 horas de plazo; después pasa a Daniel.
7. Los correos automáticos de cuotas vencidas siguen encendidos.
