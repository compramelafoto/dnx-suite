# Bandeja: consultas de eventos disponibles y comisión de venta — diseño

Fecha: 2026-12-21 · Workspace piloto: DNX Estudio · Módulo: Bandeja (`whatsapp-inbox`)

## Para qué

Daniel quiere que Sabi, Cami y Eve (atención al público) vendan coberturas de XV, bodas y otros
eventos **a comisión, fuera de su horario de atención**, y que él también pueda vender. Nadie
reparte las consultas: **cada persona entra cuando quiere, mira las consultas de eventos libres y
toma las que quiere**. La conversación sigue siempre en la Bandeja, con el número del estudio,
para que Daniel vea todo y para que otra persona pueda seguir una consulta si quien la tomó la deja.

Lo que gana cada uno: **10 % del total del contrato, que se gana cuando entra la seña**. Daniel
gana lo mismo (sirve para comparar quién vende).

Ver también: organigrama `docs/organizacion/oficina-dnx.html` (escritorio «Ventas de XV, bodas y
eventos») y el curso de ventas con el que Daniel las capacita.

## Objetivos

1. Pestaña / filtro **«Disponibles»** en la Bandeja: chats de eventos que el bot dejó para una
   persona y que todavía no tomó nadie, con el resumen del bot (tipo de evento, fecha, lo que pidió).
2. **Tomar**: el chat pasa a nombre de quien lo toma. Dos personas no pueden tomar el mismo chat.
3. **Soltar sola a las 24 h**: si quien la tomó no le escribe al cliente desde la Bandeja dentro de
   las 24 h de haberla tomado, la consulta vuelve a «Disponibles».
4. **Quién vendió**: el pedido que sale de esa consulta queda con su vendedor/a.
5. **Comisión automática**: al entrar el primer cobro vigente (la seña) de ese pedido, se anota el
   10 % de `totalArs` en la cuenta corriente del equipo de quien vendió. Si se anula la seña o se
   cancela el pedido, se corrige sola.
6. **Mis ventas**: cada persona ve sus consultas tomadas, las señadas y su comisión del mes;
   Daniel ve a todos.

## No objetivos

- No se reparte ni se deriva una consulta de evento a una persona elegida (eso es lo que Daniel no
  quiere). La derivación manual (`derivarAction`) sigue existiendo para casos puntuales.
- No se cambian los chats que no son de eventos (reclamos, facturas, mostrador): siguen yendo a
  atención / punto / dueño como hoy.
- No se avisa por celular ni por correo cada consulta nueva: la gente entra cuando quiere. Sólo se
  muestra un contador.
- No se pagan comisiones desde el sistema: se anotan en la cuenta corriente; el pago sigue siendo
  el movimiento PAGO de siempre.
- No se tocan las comisiones de fotolibros (`lib/comisiones`), que siguen como están.

## Lo que sería un fracaso aunque funcione

- Que una consulta quede tomada y nadie le conteste al cliente (por eso la liberación a las 24 h).
- Que dos vendedoras le escriban al mismo cliente.
- Que la comisión se anote dos veces, o que no se corrija al cancelarse.
- Que las vendedoras le hablen al cliente desde su celular personal.

## Cómo funciona hoy (origin/main)

- `FotofficeWaChat` tiene `estado` BOT | HUMANO | RESUELTO y `asignadoUserId`. Reglas puras en
  `lib/bandeja/reglas.ts` (`alTomar`, `alDevolver`, `alDerivar`, …), acciones con candado de fila
  en `lib/bandeja/acciones.ts` (`transicion`, `chatBloqueado`).
- Cuando el bot no puede cerrar una cotización de evento, `bot/responder.ts` llama a
  `asignarAVentas` (`lib/bandeja/bot/envio-bot.ts`), que deja el chat HUMANO **asignado a la
  responsable de Consultas** (`vendedoraDeConsultas`). Si no hay responsable, cae en
  `pasarAPersona` y se pierde que era un evento. **No hay ningún campo que diga que el pase fue
  por un evento.**
- Filtros de la lista en `lib/bandeja/filtros.ts` (`quien`, `estado`, `canal`, `campana`, `q`).
- El chat no tiene FK a consulta, presupuesto ni pedido; todo se une por `Client`.
  `FotofficePedido.ownerUserId` se copia del presupuesto (que el bot crea con la responsable de
  Consultas como dueña).
- Cobros: `lib/pedidos/cobros.ts` (`aplicarCobro`, primer cobro = seña, `anularCobro`); al final
  llaman a `sincronizarCuentasDelEquipo`. Cancelar el pedido también resincroniza.
- Cuenta corriente del equipo: `FotofficeCuenta` + `FotofficeCuentaMovimiento` (inmutables, en
  centavos, `origenRef`, `anulaId`), motor `lib/cuentas/servidor.ts` → `sincronizarCuenta`, que
  compara movimientos esperados contra anotados y escribe CORRECCION cuando un origen deja de valer.

## Enfoques considerados

- **A. Dentro de la Bandeja (elegido por Daniel).** Filtro «Disponibles», botón Tomar, liberación
  a las 24 h, vendedor/a en el pedido y comisión por el motor de cuentas existente. Usa lo que ya
  funciona y la conversación queda en un solo lugar.
- B. Tablero de ventas aparte (libre → tomada → presupuesto → señada). Obliga a ir y venir entre
  tablero y Bandeja y a mantener dos estados sincronizados.
- C. Etiqueta manual y planilla de comisiones. Barato pero depende de que nadie se olvide.

## Diseño

### 1. Marcar los pases por evento

- Columna nueva `FotofficeWaChat.motivoPase String?` (valores: `EVENTO`; null = cualquier otro).
- Columnas nuevas `FotofficeWaChat.tomadoEn DateTime?` (cuándo lo tomó la persona actual desde
  Disponibles), `liberarSiSinRespuestaEn DateTime?` (tomadoEn + 24 h; null cuando ya contestó) y
  `vendedorUserId Int?` (quién tomó la consulta desde Disponibles). `vendedorUserId` **no se borra
  al Resolver ni al Devolver al bot** (la vendedora suele resolver después de mandar el
  presupuesto); sólo cambia al Soltar, al liberarse a las 24 h o cuando otra persona la toma de
  Disponibles.
- Ajuste nuevo del workspace (en los ajustes de la Bandeja o de Consultas):
  `consultasEventos: "RESPONSABLE" | "DISPONIBLES"`. Por defecto `RESPONSABLE` (comportamiento de
  hoy, para los demás workspaces); DNX Estudio se pasa a `DISPONIBLES`.
- Con `DISPONIBLES`, cuando el bot pasa un chat por evento (`asignarAVentas`, o `pasar_a_persona`
  con `evento=true`, incluido el caso sin responsable): estado HUMANO, `asignadoUserId = null`,
  `motivoPase = "EVENTO"`, bot callado como hoy, mensaje SISTEMA «El bot dejó la consulta disponible
  para el equipo: <motivo>», y se genera el resumen (`generarResumen`) como al derivar.
- Con `RESPONSABLE` también se guarda `motivoPase = "EVENTO"`, pero se asigna como hoy y **no**
  se pone `vendedorUserId`: sin modo `DISPONIBLES` no hay comisión de venta de eventos.
- Al encender `DISPONIBLES`, los chats de evento ya asignados a la responsable se quedan con ella
  (sin migración de datos); sólo los pases nuevos van a Disponibles.

### 2. Disponibles

- Nuevo valor del filtro `quien=disponibles`: `estado = HUMANO`, `asignadoUserId IS NULL`,
  `motivoPase = 'EVENTO'`. Orden: el más viejo primero (el cliente que más espera).
- Cada fila muestra el resumen del bot y cuánto hace que espera. Contador de disponibles junto al
  filtro y en el menú (sin notificación push).
- Lo ven todas las personas que pueden operar la Bandeja.

### 3. Tomar

- `tomarDisponibleAction(chatId)` → en `transicion` con candado: si el chat ya tiene asignado,
  falla con «Ya la tomó <nombre>» y la lista se refresca. Si está libre: `alTomar` + `tomadoEn = now`,
  `vendedorUserId = quien toma`, `liberarSiSinRespuestaEn = now + 24 h`, SISTEMA «<nombre> tomó la
  consulta».
- El botón Tomar normal sobre un chat de evento libre hace lo mismo (una sola regla).
- Quien tomó puede **Soltar** (vuelve a Disponibles, SISTEMA «<nombre> soltó la consulta»).
  «Devolver al bot» y «Resolver» siguen igual.

### 4. Soltar sola a las 24 h

- Al registrar un SALIENTE con `autor = USUARIO` y `autorUserId = asignadoUserId` (responder o
  plantilla), se pone `liberarSiSinRespuestaEn = null`: ya le escribió.
- Tarea nueva dentro del cron `/api/cron/bot-recordatorio-pago` (cada 15 min): chats con
  `liberarSiSinRespuestaEn <= now` y `motivoPase = EVENTO` → vuelven a Disponibles
  (`asignadoUserId = null`, `tomadoEn = null`, `liberarSiSinRespuestaEn = null`), SISTEMA
  «Volvió a Disponibles: <nombre> no le escribió en 24 h». Con candado de fila, idempotente.
- Lo escrito desde el celular del estudio queda `autor = CELULAR` sin persona: **no cuenta**. La
  regla para el equipo es contestar desde la Bandeja.
- Si la ventana de 24 h de WhatsApp está cerrada, la vendedora sólo puede escribir con plantilla:
  la vista del chat ya lo avisa; enviar plantilla cuenta como respuesta.

### 5. Quién vendió

Regla de Daniel (21/12): **la venta es de quien tomó la consulta si el cliente compra lo que pidió
en esa consulta, aunque vuelva mucho después**. Una compra distinta del mismo cliente (un
portarretrato, otra cosa del mostrador) no le da comisión. Por eso el vendedor/a va atado al
**presupuesto**, no al cliente ni a un plazo.

- Columnas nuevas `FotofficePresupuesto.vendedorUserId Int?` y `FotofficePedido.vendedorUserId Int?`
  (sin FK, como el resto de cuentas).
- Al **Tomar** (o cuando otra persona la toma de Disponibles), los presupuestos del mismo cliente
  que todavía no tienen pedido quedan con `vendedorUserId` = quien tomó, y su `ownerUserId` pasa a
  ella para que le lleguen el seguimiento y los avisos.
- Un presupuesto que se crea (por el bot o a mano) mientras el chat de evento de ese cliente tiene
  `FotofficeWaChat.vendedorUserId`, nace con ese vendedor/a.
- `vendedorUserId` del chat **no se borra al Resolver ni al Devolver al bot**; sólo cambia al
  Soltar, al liberarse a las 24 h o si otra persona la toma de Disponibles. Un presupuesto que ya
  tiene vendedor/a lo conserva aunque después el chat se libere (ya hizo el trabajo).
- Al crear el pedido desde un presupuesto (todas las vías de `escribirPedido`), el pedido copia el
  `vendedorUserId` del presupuesto. Sin plazo. Un pedido sin presupuesto (alta manual de mostrador)
  no tiene vendedor/a.
- En la ficha del pedido, quien administra puede cambiar o quitar el vendedor/a (casos raros). El
  cambio resincroniza las cuentas de los dos.

### 6. Comisión

- Generador nuevo de movimientos esperados en `sincronizarCuenta` (junto a `repartosEsperados` y
  `comisionesEsperadas`): por cada pedido del workspace con `vendedorUserId = userId`, estado no
  cancelado y al menos un cobro sin anular → un COMISION de `round(totalArs × 10 %)` en centavos,
  `origenRef = "venta-evento:<pedidoId>"`, fecha = `paidAt` del primer cobro vigente.
- `origenesValidos` reconoce el prefijo nuevo con **su propia regla de validez**: vale desde el
  primer cobro vigente (no «cobrado entero», que es la regla de repartos y fotolibros). Si el pedido
  se cancela, se anulan todos sus cobros o cambia el vendedor/a, deja de valer y el motor escribe la
  CORRECCION sola.
- Excepción acotada al prefijo `venta-evento:`: un cambio de vendedor/a en el pedido sí corrige lo
  anotado (CORRECCION a quien lo tenía y COMISION nueva a quien lo recibe). Para repartos y
  comisiones de fotolibros se mantiene el principio actual de no recalcular lo ya anotado.
- Un pedido con `vendedorUserId` queda **fuera** de las comisiones de fotolibros
  (`lib/comisiones`), para que nadie cobre dos comisiones por la misma venta.
- Si `totalArs` cambia después de la seña, la comisión se ajusta con una CORRECCION por la
  diferencia (que el motor trate un cambio de importe como anular y volver a anotar, o como
  diferencia: lo decide quien construye, siguiendo lo que ya hace `planDeSincronizacion`).
- El porcentaje es un ajuste del workspace (`comisionVentaEventoPct`, por defecto 10).
- Sólo se anota si el workspace está en modo `DISPONIBLES` y esa persona tiene `FotofficeCuenta`
  activa.
- Decidido por Daniel (21/12): la comisión de eventos es siempre el 10 % y va a «a pagar» como un
  COMISION común. **No** usa la regla de deuda pactada de los repartos de grabaciones (VHS), que sigue
  sólo para esos repartos. (Ojo: en la cuenta de Eve, la deuda pactada es del estudio hacia ella,
  no al revés.) Daniel (que
  no tiene cuenta) ve su comisión en Mis ventas, sin movimiento.
- Las cuentas a sincronizar después de un cobro, anulación o cancelación incluyen al vendedor/a
  del pedido.

### 7. Mis ventas

- Pantalla `/bandeja/mis-ventas` (enlace en la Bandeja). Por mes, para la persona actual:
  consultas tomadas, liberadas por 24 h, pedidos señados, total vendido y comisión.
- Quien administra ve la tabla de todo el equipo (incluido Daniel) con las mismas columnas.
- Los números salen de los chats (`tomadoEn`, mensajes SISTEMA de liberación) y de los pedidos
  con `vendedorUserId`; la comisión, del mismo cálculo del punto 6.

## Restricciones

- Migración a mano en `packages/db/prisma/migrations/`, con fecha posterior a
  `20270403090000_fotoffice_smugmug_carpeta_ong`, `IF NOT EXISTS`, sin FK a usuarios. Se aplica
  antes del deploy (ver memoria de migraciones de FOTOFFICE).
- FOTOFFICE no tiene entorno de prueba: va directo a producción; el ajuste `consultasEventos`
  arranca en `RESPONSABLE` y se enciende a mano en DNX Estudio cuando Daniel lo pida.
- Pruebas con vitest junto al código y la base en memoria (`lib/circuitos/base-en-memoria`).

## Lo que queda para quien construye

- Dónde vive exactamente el ajuste (`FotofficeConsultaAjustes` o ajustes de la Bandeja).
- Diseño visual de la fila «Disponibles» y de Mis ventas, siguiendo los componentes de la Bandeja.
- Cómo se resuelve un cambio de `totalArs` en el motor de cuentas (punto 6).

## Cambio 21/12: el bot sigue respondiendo

Pedido de Daniel: «No quiero que al cliente le diga eso. Quiero que siga respondiendo todo lo que
pueda y que en cualquier momento el vendedor lo tome». Vale sólo para el modo `DISPONIBLES`; el modo
`RESPONSABLE` y el pase de CompraMeLaFoto al dueño quedan como estaban.

- **El bot ya no pasa el chat: lo marca.** Cuando detecta una consulta de evento, el chat queda con
  `motivoPase = "EVENTO"`, sigue en `BOT`, sin asignado y sin pausa, y se escribe el SISTEMA «El bot
  marcó la consulta como disponible para el equipo: <motivo>» (hasta 300 caracteres) y el resumen,
  como antes. Si ya estaba marcado no pasa nada (ni otro SISTEMA ni otro resumen). Al cliente no se
  le dice nada: la herramienta le pide al bot que siga atendiendo como siempre, sin decir que pasa la
  consulta ni que le va a escribir otra persona. Se quitó la frase «Le paso tu consulta…» y su
  excepción en la guía del bot.
- **Disponible** = `motivoPase = "EVENTO"`, sin asignado, y `BOT` o (`HUMANO` sin pausa: la forma
  vieja, para que no desaparezca nada de lo que ya estaba así). La lista y el contador usan el mismo
  filtro. En la fila se ve «Disponible» y, si lo atiende el bot, también «Bot».
- **Tomar** (o responderle desde el panel) es igual que antes: `HUMANO`, a nombre de quien toma, el
  bot callado, con `tomadoEn`, vendedora, plazo de 24 h y presupuestos.
- **Soltar** y la **liberación a las 24 h** devuelven el chat al bot: `BOT`, `motivoPase = "EVENTO"`,
  sin asignado, sin plazo y sin vendedora. Vuelve a Disponibles y el bot retoma.
- **Resolver**, **Devolver al bot**, **Derivar al bot** y «#bot» desde el celular borran
  `motivoPase`: la sacan de Disponibles (aunque el bot ya la estuviera atendiendo).
- **Marcar otra vez** una consulta ya marcada no cambia el chat ni rehace el resumen, pero deja el
  SISTEMA «Pendiente para el equipo: <motivo>». El bot no le promete al cliente que alguien le
  confirma o le escribe después: sigue ayudando con lo que puede.
- **Otros pases del bot** (tope diario de respuestas, falla del bot, comprobante, «no es un cliente»,
  pase común) sobre una consulta marcada y libre: queda `HUMANO`, sin asignar, sin pausa y con
  `motivoPase = "EVENTO"` (sigue en Disponibles, con el bot callado). Si mientras tanto alguien tomó
  el chat, no se toca.
