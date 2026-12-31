# Punto de digitalización de Lavalle 525: plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** que el bot de WhatsApp de DNX Estudio ofrezca el punto de Lavalle 525, coordine entregas y retiros con un grupo de Telegram y abra los trabajos a cargo de Eve.

**Architecture:** un punto de recepción es un dato del workspace (tabla nueva) con su grupo de Telegram vinculado al mismo bot del estudio. El bot usa una herramienta nueva que guarda una coordinación y la manda al grupo con botones (prefijo `pr:`); el webhook de Telegram existente la atiende y le escribe al cliente con `enviarTexto`. Los pedidos con punto abren sus trabajos en el flujo del punto.

**Tech Stack:** Next.js (app router; leer `node_modules/next/dist/docs/` antes de tocar rutas), Prisma (`packages/db/prisma/schema.prisma`), Vitest, Telegram Bot API, WhatsApp Cloud API.

**Spec:** `apps/fotoffice/docs/superpowers/specs/2026-12-07-punto-recepcion-lavalle-design.md`

## Global Constraints

- Todo texto que ve una persona, en español rioplatense; nombres de código en español, como el resto de FOTOFFICE.
- Horario del punto: lunes a sábado, de 8 a 19 h, hora de Buenos Aires; domingos no.
- Medios que recibe Lavalle: VHS, DVD y CD. Casetes de audio y rollos, sólo el estudio.
- Cobro: por transferencia a DNX con los datos que ya da `armar_pedido`; el saldo se paga antes de retirar.
- Plazos: los mismos del estudio (VHS en hasta 7 días; DVD y CD sin plazo prometido).
- No se graban CD ni DVD nuevos: la regla actual de la guía no cambia.
- El bot nunca confirma un día u horario que nadie del grupo aceptó.
- Las cotizaciones de eventos siguen yendo sólo al chat privado de Daniel; el grupo recibe sólo lo del punto.
- Migraciones: SQL a mano en `packages/db/prisma/migrations/<fecha>_fotoffice_puntos_recepcion/`, aplicadas en producción (Neon `compramelafoto`, rama `development`) y registradas con su checksum.
- Nunca loguear teléfonos, textos de clientes ni chats de Telegram.

## Review Focus

1. El cliente pide domingo, 7:30 o 19:30 → la herramienta no manda nada al grupo y le dice al bot el horario válido más cercano.
2. Dos personas del grupo tocan botones distintos casi a la vez → gana el primero; el segundo ve «Ya lo contestó Eve».
3. El grupo contesta cuando pasaron más de 24 h del último mensaje del cliente → no se intenta texto libre: se avisa en el grupo que hay que escribirle a mano.
4. El bot vuelve a coordinar para el mismo chat con otra hora → la coordinación PENDIENTE anterior queda CANCELADA y su mensaje del grupo dice «Reemplazada».
5. Un botón `pr:` llega desde un chat que no es el grupo de ese punto (o desde el chat privado de Daniel) → se ignora.

Cada uno tiene su prueba en la tarea dueña (marcada «RF n»).

---

### Task 1: Tablas y horario del punto

**Files:**
- Modify: `packages/db/prisma/schema.prisma`
- Create: `packages/db/prisma/migrations/20270316120000_fotoffice_puntos_recepcion/migration.sql`
- Create: `apps/fotoffice/lib/puntos/horario.ts`
- Test: `apps/fotoffice/lib/puntos/horario.test.ts`

**Interfaces:**
- Produces:
  - Modelo `FotofficePuntoRecepcion { id, workspaceId, nombre, direccion, localidad, horaDesde Int @default(8), horaHasta Int @default(19), dias Int[] (0=domingo…6=sábado, por omisión [1,2,3,4,5,6]), medios String[] (VHS|DVD|CD), responsableUserId Int?, circuitId String?, telegramChatId String?, telegramChatNombre String?, linkCode String?, linkCodeExpiresAt DateTime?, activo Boolean @default(true), createdAt, updatedAt }`, índice `@@index([workspaceId, activo])`, `@@unique([linkCode])`.
  - Modelo `FotofficeCoordinacionPunto { id, workspaceId, puntoId, waChatId, pedidoId String?, tipo String (ENTREGA|ENVIO_UBER|RETIRO), inicio DateTime, detalle String, nombreCliente String, estado String @default("PENDIENTE") (PENDIENTE|CONFIRMADA|OTRO_HORARIO|RECHAZADA|CANCELADA), telegramMessageId String?, contestoNombre String?, contestoEn DateTime?, recordadoEn DateTime?, createdAt }`, índices `[workspaceId, estado, createdAt]` y `[waChatId, estado]`.
  - `FotofficePedido.puntoRecepcionId String?`.
  - `dentroDelHorario(p: HorarioPunto, inicio: Date): boolean`
  - `horarioSugerido(p: HorarioPunto, pedido: Date, ahora: Date): Date` (el primer turno válido ≥ `pedido` y > `ahora`, en punto de hora)
  - `textoDelHorario(p: HorarioPunto): string` → `"de lunes a sábado, de 8 a 19 h"`
  - `type HorarioPunto = { horaDesde: number; horaHasta: number; dias: number[] }`

- [ ] **Step 1: Pruebas que fallan** en `horario.test.ts` (fechas en hora de Buenos Aires, UTC−3):
  - `dentroDelHorario(LAVALLE, new Date("2026-12-10T20:00:00Z"))` (jueves 17 h) → `true`
  - domingo 13/12 a las 10 h → `false` (RF 1)
  - jueves a las 19:30 → `false`; a las 7:30 → `false`; a las 18:30 → `true` (19 es la hora de cierre: el último turno empieza antes de las 19)
  - `horarioSugerido(LAVALLE, domingo 10 h, ahora jueves)` → lunes 14/12 a las 8 h
  - `textoDelHorario(LAVALLE)` → `"de lunes a sábado, de 8 a 19 h"`
- [ ] **Step 2:** `npx vitest run lib/puntos/horario.test.ts` → FAIL (no existe el módulo).
- [ ] **Step 3:** Escribir `horario.ts` (módulo puro; convertir a Buenos Aires con `Intl.DateTimeFormat`, como `diaEnBuenosAires`), los dos modelos y la columna del pedido en `schema.prisma`, y el SQL de la migración (CREATE TABLE con índices; ALTER TABLE `FotofficePedido` ADD COLUMN `puntoRecepcionId` TEXT).
- [ ] **Step 4:** `npx vitest run lib/puntos/horario.test.ts` → PASS; `pnpm --filter @repo/db exec prisma validate` → OK; `pnpm --filter @repo/db exec prisma generate` → OK.
- [ ] **Step 5:** Commit «Agregar los puntos de recepción y sus coordinaciones».

### Task 2: Leer puntos y vincular el grupo de Telegram

**Files:**
- Create: `apps/fotoffice/lib/puntos/puntos.ts`
- Modify: `apps/fotoffice/lib/telegram/conexion.ts` (`vincularChat`), `apps/fotoffice/lib/presupuesto-automatico/telegram-webhook.ts` (respuesta al `START` de un grupo)
- Test: `apps/fotoffice/lib/puntos/puntos.test.ts`, `apps/fotoffice/lib/telegram/conexion.test.ts`

**Interfaces:**
- Consumes: modelos de Task 1; `codigoDeVinculo()` de `lib/telegram/webhook.ts`.
- Produces:
  - `type PuntoRecepcion = HorarioPunto & { id; workspaceId; nombre; direccion; localidad; medios: string[]; responsableUserId: number | null; circuitId: string | null; telegramChatId: string | null; activo: boolean }`
  - `puntosActivos(workspaceId: string): Promise<PuntoRecepcion[]>`
  - `puntoPorId(workspaceId: string, id: string): Promise<PuntoRecepcion | null>`
  - `puntoPorChatTelegram(workspaceId: string, chatId: string): Promise<PuntoRecepcion | null>`
  - `guardarPunto(ctx: CtxConsultas, datos: unknown): Promise<ResultadoTelegram>` (pide `configurar`, como `conectarTelegram`)
  - `codigoDeGrupo(ctx: CtxConsultas, puntoId: string): Promise<{ ok: true; enlace: string } | { ok: false; error: string }>` → enlace `https://t.me/<bot>?startgroup=<código>`, vence en `MINUTOS_CODIGO`
  - `vincularChat` devuelve también `"GRUPO_VINCULADO"`: con chat no privado y código igual al `linkCode` vigente de un punto del mismo workspace, guarda `telegramChatId` y `telegramChatNombre` y borra el código.

- [ ] **Step 1: Pruebas que fallan:**
  - `START` en grupo con código de un punto vigente → `"GRUPO_VINCULADO"` y el punto queda con ese chat.
  - `START` en grupo con código vencido o de otro workspace → `"NO_PRIVADO"` (como hoy) y no toca nada.
  - `START` privado con el código de la conexión → `"VINCULADO"` (sin cambios para Daniel).
  - `guardarPunto` sin permiso `configurar` → error de permiso; con medios fuera de VHS/DVD/CD → error.
- [ ] **Step 2:** `npx vitest run lib/puntos lib/telegram/conexion.test.ts` → FAIL.
- [ ] **Step 3:** Implementar. En `procesarUpdateTelegram`, a `"GRUPO_VINCULADO"` responder en el grupo «Listo: este grupo recibe las entregas y retiros de <nombre del punto>.».
- [ ] **Step 4:** Las mismas pruebas → PASS.
- [ ] **Step 5:** Commit «Vincular un grupo de Telegram a un punto de recepción».

### Task 3: Pantalla «Puntos de recepción»

**Files:**
- Create: `apps/fotoffice/app/workspace/configuracion/telegram/PuntosRecepcion.tsx`
- Modify: `apps/fotoffice/app/workspace/configuracion/telegram/page.tsx`, `.../telegram/actions.ts`

**Interfaces:**
- Consumes: `puntosActivos`, `guardarPunto`, `codigoDeGrupo` (Task 2).

- [ ] **Step 1:** Debajo de la conexión del bot, sección «Puntos de recepción»: lista de puntos (nombre, dirección, horario con `textoDelHorario`, responsable, flujo, «Grupo vinculado: <nombre>» o «Sin grupo») y formulario para dar de alta o editar (nombre, dirección, localidad, días, desde, hasta, medios VHS/DVD/CD, responsable entre las personas del equipo, flujo entre los flujos activos, activo).
- [ ] **Step 2:** Botón «Vincular grupo de Telegram»: muestra el enlace de `codigoDeGrupo` con la ayuda «Abrilo en el celular, elegí el grupo con Eve y tocá Agregar. El código vence en 30 minutos.».
- [ ] **Step 3:** Verificar en el navegador local (`preview_start`) que se da de alta un punto y aparece el enlace; `npx tsc --noEmit -p .` sin errores nuevos en estos archivos.
- [ ] **Step 4:** Commit «Pantalla de puntos de recepción».

### Task 4: Pedidos con punto abren los trabajos de Eve

**Files:**
- Modify: `apps/fotoffice/lib/proyectos/crear.ts` (`DatosPlanificacion`, `planificarProyectos`, alta del pedido), `apps/fotoffice/lib/pedidos/pedidos.ts` (`DatosAlta`), `apps/fotoffice/lib/pedidos/whatsapp-servidor.ts` (`DatosPedidoCatalogo`, `crearPedidoDeCatalogoDesdeWhatsapp`)
- Test: `apps/fotoffice/lib/proyectos/crear.test.ts`, `apps/fotoffice/lib/pedidos/whatsapp-servidor.test.ts`

**Interfaces:**
- Consumes: `puntoPorId` (Task 2).
- Produces:
  - `DatosPlanificacion.circuitoForzado?: string | null`: si viene, cada trabajo planificado (por regla o «Para retirar») usa ese flujo; el responsable lo pone la etapa al iniciar el recorrido (etapa 3 de Proyectos).
  - `DatosAlta.puntoRecepcionId?: unknown` → se guarda en `FotofficePedido.puntoRecepcionId` y, si el punto tiene `circuitId`, se pasa como `circuitoForzado`.
  - `DatosPedidoCatalogo.puntoId?: string | null`.
  - Tras crear trabajos desde WhatsApp, `avisarTrabajoRecibido({ workspaceId, journeyId, antes: null, actorUserId: null })` por cada recorrido con responsable.
  - `avisarNuevoTrabajoAlGrupo(workspaceId: string, puntoId: string, texto: string): Promise<void>` en `lib/puntos/telegram.ts` (nunca lanza) → «📼 Nuevo trabajo: <cliente>, <renglones>».

- [ ] **Step 1: Pruebas que fallan:**
  - `planificarProyectos` con `circuitoForzado: "c-lavalle"` y un producto con regla al flujo del estudio → el trabajo sale en `"c-lavalle"`.
  - Sin `circuitoForzado` → igual que hoy (las pruebas existentes siguen pasando).
  - `crearPedidoDeCatalogoDesdeWhatsapp` con `puntoId` → el alta recibe `puntoRecepcionId`, se llama `avisarTrabajoRecibido` y `avisarNuevoTrabajoAlGrupo` (con deps falsas).
- [ ] **Step 2:** `npx vitest run lib/proyectos/crear.test.ts lib/pedidos/whatsapp-servidor.test.ts` → FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** Mismas pruebas → PASS.
- [ ] **Step 5:** Commit «Los pedidos con punto abren sus trabajos en el flujo del punto».

### Task 5: Coordinaciones y botones del grupo

**Files:**
- Create: `apps/fotoffice/lib/puntos/coordinacion-puro.ts` (textos y botones), `apps/fotoffice/lib/puntos/coordinacion.ts` (servidor), `apps/fotoffice/lib/puntos/telegram.ts`
- Modify: `apps/fotoffice/app/api/webhooks/telegram/[conexionId]/route.ts`
- Test: `apps/fotoffice/lib/puntos/coordinacion-puro.test.ts`, `apps/fotoffice/lib/puntos/coordinacion.test.ts`

**Interfaces:**
- Consumes: `puntoPorId`, `puntoPorChatTelegram`, `dentroDelHorario`, `horarioSugerido`; `mandarMensaje`, `cambiarBotones`, `contestarBoton` de `lib/telegram/api.ts`; `enviarTexto` de `lib/bandeja/envio.ts`; `VENTANA_HORAS` de `lib/bandeja/reglas.ts`.
- Produces:
  - `type DatosCoordinacion = { puntoId: string; tipo: "ENTREGA" | "ENVIO_UBER" | "RETIRO"; inicio: Date; nombreCliente: string; detalle: string; pedidoId?: string | null }`
  - `pedirCoordinacion(workspaceId: string, waChatId: string, d: DatosCoordinacion, deps?): Promise<{ ok: true } | { ok: false; motivo: "FUERA_DE_HORARIO"; sugerido: Date } | { ok: false; motivo: "SIN_GRUPO" | "ERROR" }>`: cancela las PENDIENTE del mismo chat (edita su mensaje a «Reemplazada», RF 4), guarda la nueva y manda al grupo la tarjeta con `botonesCoordinacion(id)`.
  - `botonesCoordinacion(id: string): TecladoTelegram` → `pr:si:<id>`, `pr:otro:<id>`, `pr:no:<id>` (≤ 64 caracteres)
  - `leerBotonPunto(data: string): { accion: "si" | "otro" | "no"; id: string } | null`
  - `tarjetaCoordinacion(c, punto): string` (HTML escapado con `escapar`), por ejemplo `"📼 Entrega en Lavalle 525\nMaría Gómez · 3 VHS y 1 DVD\nQuiere ir el jueves 10/12 a las 17 h"`
  - `atenderBotonPunto(conexion: ConexionTelegram, update: BOTON, deps?): Promise<void>`
  - `atenderRespuestaPunto(conexion, update: RESPUESTA, deps?): Promise<boolean>` (true si era la respuesta a «¿Qué horario le proponemos?» de un punto)

- [ ] **Step 1: Pruebas que fallan:**
  - `pedirCoordinacion` un domingo → `FUERA_DE_HORARIO` con `sugerido` lunes 8 h y no manda nada a Telegram (RF 1).
  - Segunda `pedirCoordinacion` del mismo chat → la primera queda CANCELADA y se edita su mensaje (RF 4).
  - Botón `si` → estado CONFIRMADA, `contestoNombre` = nombre de Telegram, `enviarTexto` con «¡Listo! Te esperamos el jueves 10/12 a las 17 h en Lavalle 525, Rosario.» y la tarjeta pasa a «✅ Confirmado por <nombre>».
  - Dos botones sobre la misma coordinación → sólo el primero cambia el estado (update con `where: { id, estado: "PENDIENTE" }`); el segundo contesta «Ya lo contestó <nombre>» (RF 2).
  - Botón `no` → RECHAZADA y al cliente «Ese día no podemos, ¿qué otro día te queda bien?».
  - Botón `otro` → OTRO_HORARIO y en el grupo «¿Qué horario le proponemos?»; la respuesta citando ese mensaje se guarda en el chat de WhatsApp como mensaje SISTEMA «[el punto propone: <texto>]» y dispara el turno del bot.
  - Último mensaje del cliente hace más de `VENTANA_HORAS` → no se llama `enviarTexto`; en el grupo «Pasaron más de 24 h: hay que escribirle a mano desde la Bandeja.» (RF 3).
  - Botón `pr:` desde un chat que no es el grupo del punto → se ignora (RF 5).
- [ ] **Step 2:** `npx vitest run lib/puntos` → FAIL.
- [ ] **Step 3:** Implementar. En la ruta del webhook, antes de lo de la Bandeja: `BOTON` con `data` que empieza con `pr:` → `atenderBotonPunto`; `RESPUESTA` → primero `atenderRespuestaPunto`, y si devuelve `false`, `atenderRespuesta` como hoy.
- [ ] **Step 4:** `npx vitest run lib/puntos app/api/webhooks/telegram` → PASS.
- [ ] **Step 5:** Commit «Coordinar entregas y retiros con el grupo del punto».

### Task 6: El bot ofrece el punto y coordina

**Files:**
- Modify: `apps/fotoffice/lib/bandeja/bot/herramientas.ts`, `apps/fotoffice/lib/bandeja/bot/guia.ts`
- Test: `apps/fotoffice/lib/bandeja/bot/herramientas.test.ts`, `apps/fotoffice/lib/bandeja/bot/guia.test.ts`

**Interfaces:**
- Consumes: `puntosActivos`, `textoDelHorario` (Tasks 1–2), `pedirCoordinacion` (Task 5), `DatosPedidoCatalogo.puntoId` (Task 4).
- Produces:
  - `DepsAtencion.puntos: (workspaceId: string) => Promise<PuntoRecepcion[]>` y `DepsAtencion.coordinar: (workspaceId: string, chat: ChatAtencion, d: DatosCoordinacion) => Promise<…>` (resultado de `pedirCoordinacion`).
  - `datos_del_estudio` agrega, por punto: `Punto «Lavalle 525»: Lavalle 525, Rosario. Recibe VHS, DVD y CD, con cita previa, de lunes a sábado, de 8 a 19 h. Se retira ahí.`
  - `armar_pedido` acepta `punto` (nombre del punto); el texto de la herramienta dice Lavalle 525 y la cita previa en lugar de «recordale que lo trae al estudio» cuando hay punto.
  - Herramienta nueva `coordinar_visita_punto { punto, tipo: "entrega" | "envio_uber" | "retiro", fecha: "aaaa-mm-dd", hora: "hh:mm", nombre, detalle }`. Respuestas al bot: OK → «Decile que se lo confirmamos en un rato. No le confirmes vos el horario.»; FUERA_DE_HORARIO → «Ese horario no se atiende. Ofrecele <día y hora sugeridos> (el punto atiende <textoDelHorario>).»; SIN_GRUPO → usar `pasar_a_persona` con el motivo «coordinar visita a <punto>».
  - Guía, sección TRABAJOS CON MATERIAL FÍSICO: los dos lugares y que el cliente elige; Lavalle sólo VHS, DVD y CD, con cita previa; Uber a cargo del cliente en los dos; con Lavalle, primero `armar_pedido` con el punto y después `coordinar_visita_punto`; nunca confirmar un horario; cuando llegue «[el punto propone: …]», ofrecérselo al cliente y, si acepta, volver a coordinar.

- [ ] **Step 1: Pruebas que fallan:**
  - `guiaDeAtencion()` contiene `"coordinar_visita_punto"`, `"el cliente elige"` y `"Nunca le confirmes un horario"`.
  - `coordinar_visita_punto` con `fecha: "2026-12-13"` (domingo) → el texto para el bot contiene «Ese horario no se atiende» (RF 1).
  - `coordinar_visita_punto` OK → el texto contiene «No le confirmes vos el horario».
  - `datos_del_estudio` con un punto → contiene «de lunes a sábado, de 8 a 19 h».
- [ ] **Step 2:** `npx vitest run lib/bandeja/bot` → FAIL en las nuevas.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** `npx vitest run lib/bandeja/bot` → PASS.
- [ ] **Step 5:** Commit «El bot ofrece el punto de Lavalle y coordina con el grupo».

### Task 7: Recordatorio a los 60 minutos

**Files:**
- Create: `apps/fotoffice/lib/puntos/recordatorio.ts`
- Modify: `apps/fotoffice/app/api/cron/bot-recordatorio-pago/route.ts` (ya corre cada 15 minutos)
- Test: `apps/fotoffice/lib/puntos/recordatorio.test.ts`

**Interfaces:**
- Produces: `recordarCoordinaciones(ahora?: Date, deps?): Promise<{ recordadas: number }>`.

- [ ] **Step 1: Pruebas que fallan:**
  - PENDIENTE creada hace 61 minutos, dentro del horario → se reenvía al grupo con «⏰ Sigue esperando respuesta» y queda `recordadoEn`.
  - Ya recordada → no se reenvía.
  - Creada un sábado a las 18:30 y son las 20 h → no se recuerda hasta el lunes 8 h.
- [ ] **Step 2:** `npx vitest run lib/puntos/recordatorio.test.ts` → FAIL.
- [ ] **Step 3:** Implementar y sumarlo al cron (contador en la respuesta).
- [ ] **Step 4:** → PASS.
- [ ] **Step 5:** Commit «Recordar en el grupo las coordinaciones sin respuesta».

### Task 8: Publicar y dejar andando Lavalle

Tarea operativa, con Daniel; sin código nuevo.

- [ ] **Step 1:** PR con todo; esperar «tipos-y-pruebas» en verde (nunca `--auto`); fusionar.
- [ ] **Step 2:** Antes de fusionar: aplicar el SQL en producción (Neon `compramelafoto`, rama `development`) y registrarlo en `_prisma_migrations` con su checksum.
- [ ] **Step 3:** En FOTOFFICE (DNX Estudio): copiar el flujo de digitalización actual como «Digitalización Lavalle», con las mismas etapas (los nombres que usa `lib/digitalizacion/etapas-automaticas.ts`), todas con responsable Eve (usuario 1123) y sin `retiraEnLocal`.
- [ ] **Step 4:** Darle a Eve el rol que tenga `digitalizacion:MANAGE` (con el sí de Daniel).
- [ ] **Step 5:** Dar de alta el punto «Lavalle 525» (Lavalle 525, Rosario; lunes a sábado, 8 a 19; VHS, DVD y CD; responsable Eve; flujo «Digitalización Lavalle»).
- [ ] **Step 6:** Daniel crea el grupo de Telegram con Eve y lo vincula con el enlace de la pantalla.
- [ ] **Step 7:** Prueba de punta a punta con el WhatsApp de Daniel: pedir digitalizar 2 VHS en Lavalle el próximo día hábil a las 10; tocar «Sí, puede» en el grupo; comprobar el mensaje al cliente, el trabajo a cargo de Eve y su correo.
