# Agente de Seguimiento de consultas — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cada consulta abierta tiene una dueña (la vendedora que cobra la comisión) y, todos los días, cada dueña recibe sus seguimientos de presupuesto listos para aprobar, que salen por WhatsApp desde el número de DNX por la Bandeja.

**Architecture:** La dueña es una columna nueva de la consulta, sincronizada con la vendedora de sus presupuestos abiertos y con la Bandeja (las dos puertas, Bandeja y Consultas, dejan a la misma dueña). El agente copia el molde de Cobranzas (`lib/agentes/cobranzas/*`): tabla propia, escalera y mensajes PUROS con pruebas, redacción con Claude sólo dentro de la ventana de 24 h, propuesta por Telegram y en «Mi día», aprobar/corregir/descartar. La diferencia principal: cada propuesta va a **la dueña de su consulta**, no a un responsable único.

**Tech Stack:** Next.js (app router, ver AGENTS.md), Prisma 7 (`@repo/db`, esquema `packages/db/prisma/schema.prisma`), vitest con `crearBaseEnMemoria` (`lib/circuitos/base-en-memoria.ts`), Claude por `lib/agentes/claude.ts`.

**Spec:** `apps/fotoffice/docs/superpowers/specs/2026-12-30-agente-seguimiento-consultas-design.md`

Todas las rutas son relativas a `apps/fotoffice/` salvo las de `packages/`. Pruebas: `pnpm --filter fotoffice exec vitest run <ruta>` (no correr el build completo). La revisión de tipos local se queda sin memoria: la hace el CI.

## Global Constraints

- Nada sale al cliente sin aprobación de una persona.
- Claude **nunca** escribe precios, montos, descuentos ni promesas; el enlace al presupuesto lo agrega el código.
- Dueña = `FotofficeConsulta.vendedoraUserId` (Int?, sin FK). Sólo puede ser dueña alguien del equipo con permiso para gestionar Consultas (`puedeSerResponsable` de `lib/consultas/ajustes.ts`) **que no sea el dueño del espacio**; una consulta a nombre del dueño cuenta como «sin dueña».
- Al poner o cambiar la dueña: los presupuestos **de esa consulta** sin pedido, sin aceptar y sin rechazar pasan a `vendedorUserId` = la dueña, aunque tuvieran otra. No se toca su `ownerUserId` ni los pedidos ya creados. El chat del cliente sólo gana `vendedorUserId`: **no cambia de estado** (el bot sigue atendiendo).
- Consultas que sigue el agente: abiertas (`NEW`, `CONTACTED`, `QUOTED`, `INTERESTED`), creadas en los últimos 90 días (`DIAS_HACIA_ATRAS = 90`), con dueña, de **cualquier categoría**, con presupuesto `ENVIADO` o `VISTO` (aunque esté vencido por `validUntil`) sin aceptar, sin rechazar y sin pedido (el más reciente), con la fecha del evento no pasada o vacía, y sin mensaje ENTRANTE del cliente después del último envío del presupuesto ni del último seguimiento enviado.
- Escalera: paso 1 a los 2 días de la primera vista (`DIAS_PASO1_VISTO = 2`) o a los 3 días del envío si no la vio (`DIAS_PASO1_SIN_VER = 3`); paso 2 a los 4 días de resuelto el 1 (`DIAS_PASO2 = 4`); paso 3 («¿perdida?», sin mensaje) a los 7 días de resuelto el 2 (`DIAS_PASO3 = 7`); «Seguir 7 días más» vuelve a proponer el paso 3 a los 7 días (`DIAS_POSPONER = 7`). Resuelto = `ENVIADA`, `DESCARTADA`, `POSPUESTA` o `VENCIDA`. Pendiente con 7 días de creada → `VENCIDA`. Una versión nueva del presupuesto reinicia la escalera.
- Plantillas: paso 1 `seguimiento_cotizacion` (ya aprobada, `es_AR`, cuerpo `[nombreDePila, tipoDeEvento]`, botón = ruta del presupuesto, igual que `sugerirValores`); paso 2 `segundo_seguimiento_cotizacion` (`es_AR`, cuerpo `[nombreDePila, tipoDeEvento]`, mismo botón), que sólo se usa con `FOTOFFICE_SEGUIMIENTO_PLANTILLA_2=1`.
- Presupuesto vencido: aprobar renueva `validUntil` a hoy + `validezDias` de los ajustes de presupuestos (15 en DNX), sin versión nueva y a los mismos precios, y deja «Renovado por <nombre>» en el historial del presupuesto.
- Agente `SEGUIMIENTO`: nombre «Seguimiento de consultas», plazo por omisión 48 h, prefijo de botón `sc`.
- Hasta 15 propuestas por corrida y por espacio (`SEGUIMIENTOS_POR_CORRIDA = 15`): primero los presupuestos vistos y después los más viejos.
- Tope de 5 correcciones (`MAX_CORRECCIONES_SEGUIMIENTO = 5`); corregir sólo con texto libre (ventana abierta).
- Textos en español rioplatense, cálidos, firmados por el estudio; «dinero», nunca «plata». Fechas en hora de Argentina.
- Sin conexión de WhatsApp en `REAL`, el espacio no recibe propuestas.
- Migración SQL a mano, nombre `20270414090000_fotoffice_seguimiento_consultas`; no se aplica en este plan.

## Review Focus

1. El cliente contestó entre que se propuso y se aprobó → al aprobar no sale nada, la propuesta queda `YA_NO_HACE_FALTA` y se dice «Ya no hace falta: X ya contestó.» (prueba en Tarea 8).
2. La dueña cambia mientras hay una propuesta pendiente → la propuesta pasa a la dueña nueva (`duenaUserId` se actualiza) y la vieja ya no la ve ni la puede aprobar (prueba en Tarea 2 y en Tarea 10).
3. Cliente con dos consultas abiertas → poner dueña en una sólo cambia la vendedora de los presupuestos de esa consulta (prueba en Tarea 2).
4. Dos corridas del cron el mismo día → no se duplica la propuesta (restricción única + `P2002` ignorado; prueba en Tarea 7).
5. Presupuesto vencido con la consulta abierta → la propuesta sale con «Renovar 15 días y mandar» y aprobarla deja `validUntil` = hoy + 15 antes de enviar; si el envío falla, la renovación queda igual (prueba en Tarea 8).

---

### Task 1: Datos, migración y catálogo

**Files:**
- Modify: `packages/db/prisma/schema.prisma` (modelo nuevo, columna en `FotofficeConsulta`, relación inversa en `Workspace`)
- Create: `packages/db/prisma/migrations/20270414090000_fotoffice_seguimiento_consultas/migration.sql`
- Modify: `lib/agentes/catalogo.ts` (+ test), `lib/circuitos/base-en-memoria.ts`

**Interfaces:**
- Produces: `prisma.fotofficeSeguimiento`; `FotofficeConsulta.vendedoraUserId`; `"SEGUIMIENTO"` en `AGENTES`.

- [ ] **Step 1: Prueba** en `catalogo.test.ts`: `agenteDelBoton("sc:a:abc") === "SEGUIMIENTO"` y `INFO_AGENTE.SEGUIMIENTO` igual a `{ nombre: "Seguimiento de consultas", plazoHorasPorOmision: 48, prefijoBoton: "sc" }`.
- [ ] **Step 2:** Correr → FALLA.
- [ ] **Step 3: Modelo** (comentarios `///` como `FotofficeCobranza`):

```prisma
model FotofficeSeguimiento {
  id                  String    @id @default(cuid())
  workspaceId         String
  consultaLeadId      String
  presupuestoId       String
  versionId           String
  duenaUserId         Int
  /// 1 seguimiento | 2 segundo seguimiento | 3 ¿perdida?
  paso                Int
  /// TEXTO | PLANTILLA | CORREO | COPIA (cómo salió; null mientras no salió o en el paso 3)
  via                 String?
  texto               String    @default("")
  /// PENDIENTE | ENVIADA | DESCARTADA | PERDIDA | POSPUESTA | YA_NO_HACE_FALTA | VENCIDA
  estado              String    @default("PENDIENTE")
  error               String?
  correcciones        Int       @default(0)
  correccionesPedidas Json      @default("[]")
  /// Día argentino de creación: con versionId y paso evita dos propuestas iguales el mismo día.
  dia                 DateTime  @db.Date
  venceEn             DateTime
  creadaEn            DateTime  @default(now())
  resueltaEn          DateTime?
  resueltaPor         Int?

  workspace   Workspace            @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  presupuesto FotofficePresupuesto @relation(fields: [presupuestoId], references: [id], onDelete: Cascade)

  @@unique([versionId, paso, dia])
  @@index([workspaceId, estado])
  @@index([workspaceId, consultaLeadId])
}
```

  En `FotofficeConsulta`: `vendedoraUserId Int?` con `///` «La dueña de la consulta: quien la vende y cobra la comisión (agente de Seguimiento). Sin FK.» y `@@index([workspaceId, vendedoraUserId])`. Migración: `CREATE TABLE` con `CHECK` de `estado`, `paso IN (1,2,3)` y `via`, los índices, las FK con `ON DELETE CASCADE`, `ALTER TABLE "FotofficeConsulta" ADD COLUMN "vendedoraUserId" INTEGER` y su índice, y la ampliación de las restricciones `agente_check` de `FotofficeAgenteResponsable` y `FotofficeAgenteMensaje` a `('PERIODISTA','VENDEDOR','SALUDOS','COBRANZAS','SEGUIMIENTO')` (copiar el estilo de `20270410090000_fotoffice_cobranzas`). Defaults en `base-en-memoria.ts` como los de `fotofficeCobranza`, y `vendedoraUserId: null` en `fotofficeConsulta`.
- [ ] **Step 4:** `pnpm --filter @repo/db exec prisma validate` y `prisma generate`; la prueba → PASA. Correr `lib/agentes` y `lib/mi-dia`: completar cualquier `Record<Agente, …>` exhaustivo que falle.
- [ ] **Step 5: Commit** `"Seguimiento: tabla, dueña de la consulta y lugar en el catálogo de agentes"`.

### Task 2: La dueña de una consulta

**Files:**
- Create: `lib/consultas/duena.ts`, `lib/consultas/duena.test.ts`
- Modify: `lib/bandeja/ventas/vendedor.ts` (+ test), `lib/bandeja/ventas/presupuestos-del-cliente.ts`

**Interfaces:**
- Produces:

```ts
type Tx = Prisma.TransactionClient;
export const MENSAJES_DUENA: { noPuede: "Esa persona no puede vender consultas."; yaTiene: "Esta consulta ya la tiene <nombre>."; noExiste: "No encontré esa consulta."; cerrada: "La consulta ya está cerrada." };
export async function puedeSerDuena(workspaceId: string, userId: number): Promise<boolean>; // puedeSerResponsable y no es el dueño del espacio
export async function duenaDe(db: Tx | typeof prisma, workspaceId: string, leadId: string): Promise<number | null>; // null también si es el dueño
export async function ponerDuenaEn(tx: Tx, workspaceId: string, leadId: string, userId: number | null): Promise<{ presupuestos: number }>;
export async function consultaAbiertaDelCliente(db: Tx | typeof prisma, workspaceId: string, clientId: string): Promise<string | null>; // leadId de la abierta más reciente, o null
```

  `ponerDuenaEn` (dentro de la transacción del llamador): escribe `vendedoraUserId`; pasa a `vendedorUserId = userId` (o `null`) los presupuestos de ese `consultaLeadId` sin pedido y con `status` fuera de `ACEPTADO`/`RECHAZADO`; pone `vendedorUserId` en los chats de WhatsApp del cliente de la consulta **sin tocar** `estado`, `asignadoUserId` ni `botPausadoHasta`; y pasa al nuevo `duenaUserId` las `FotofficeSeguimiento` `PENDIENTE` de esa consulta (con `userId` null, pasan a `VENCIDA`). No valida permisos (eso lo hace quien llama).

- [ ] **Step 1: Pruebas** (base en memoria):
  - `ponerDuenaEn(tx, ws, leadA, 995)` con un presupuesto `VISTO` sin pedido de A y otro de la consulta B del mismo cliente → sólo el de A queda con `vendedorUserId: 995` (Review Focus 3); devuelve `{ presupuestos: 1 }`.
  - un presupuesto de A con `vendedorUserId: 997` → queda 995; uno `ACEPTADO` o con pedido → no cambia.
  - el chat del cliente en `BOT` queda en `BOT`, sin asignado, con `vendedorUserId: 995`.
  - una `FotofficeSeguimiento` `PENDIENTE` de A con `duenaUserId: 997` → pasa a 995 (Review Focus 2); con `userId: null` → `VENCIDA`.
  - `duenaDe` devuelve null si `vendedoraUserId` es el dueño del espacio.
  - `puedeSerDuena`: false para el dueño, false sin permiso de Consultas, true para alguien del equipo con permiso.
  - `vendedorDelCliente` (en `vendedor.ts`): si el cliente tiene una consulta abierta con dueña → esa dueña; si no, la regla actual del chat tomado (casos existentes intactos).
- [ ] **Step 2:** Correr → FALLA.
- [ ] **Step 3:** Implementar. En `vendedorDelCliente`, mirar primero `duenaDe(db, ws, consultaAbiertaDelCliente(...))`.
- [ ] **Step 4:** Correr `lib/consultas/duena.test.ts lib/bandeja/ventas` → PASA.
- [ ] **Step 5: Commit** `"Seguimiento: la dueña de la consulta y la vendedora de sus presupuestos"`.

### Task 3: Las dos puertas (Bandeja y Consultas) y la comisión para todas las ventas

**Files:**
- Modify: `lib/bandeja/acciones.ts`, `lib/bandeja/ventas/liberar.ts` (+ tests)
- Create: `lib/consultas/disponibles.ts`, `lib/consultas/disponibles.test.ts`
- Create: `app/(shell)/consultas/disponibles/page.tsx`, `app/(shell)/consultas/disponibles/acciones.ts`
- Modify: la navegación de Consultas (`components/captacion/armazon` o donde estén las pestañas Tablero/Lista), `app/workspace/configuracion/consultas/avisos-form.tsx`
- Modify: `lib/consultas/alta.ts` (+ test)

**Interfaces:**
- Consumes: Tarea 2.
- Produces:

```ts
export type ConsultaDisponible = { leadId: string; numero: string | null; cliente: string; categoria: string; fechaEvento: string | null; creadaEn: string; presupuesto: { estado: string; vencido: boolean } | null; tieneChat: boolean };
export async function consultasDisponibles(workspaceId: string, ahora: Date): Promise<ConsultaDisponible[]>; // abiertas, ≤ 90 días, sin dueña; más nuevas primero
export async function contarDisponibles(workspaceId: string, ahora: Date): Promise<number>;
export async function tomarConsulta(ctx: { workspaceId: string; userId: number }, leadId: string): Promise<{ ok: true } | { ok: false; error: string }>;
export async function soltarConsulta(ctx: { workspaceId: string; userId: number }, leadId: string): Promise<{ ok: true } | { ok: false; error: string }>;
```

  `tomarConsulta`: valida `puedeSerDuena`; en una transacción relee la consulta con candado de fila; si ya tiene dueña distinta → `yaTiene`; si no, `ponerDuenaEn`. Si el cliente tiene un chat en Disponibles de la Bandeja (`motivoPase: "EVENTO"`, sin asignado), lo saca de ahí: `vendedorUserId` = la dueña y `motivoPase: null`, **sin** `liberarSiSinRespuestaEn` y sin cambiar `estado`. Deja la nota del sistema «<nombre> tomó la consulta desde Consultas». En `lib/consultas/alta.ts`, después de fijar el responsable del recorrido, si ese responsable `puedeSerDuena` se llama a `ponerDuenaEn` (falla registrada, sin cortar el alta, como los demás pasos de ahí).

- [ ] **Step 1: Pruebas:**
  - `tomar` desde Disponibles en la Bandeja (caso de venta) → además de lo de hoy, la consulta abierta más reciente del cliente queda con `vendedoraUserId` = quien tomó (pruebas existentes de `acciones.test.ts` intactas).
  - soltar en la Bandeja y `liberarVencidas` → la consulta vuelve a `vendedoraUserId: null` y sus presupuestos sin pedido a `vendedorUserId: null`.
  - `consultasDisponibles`: incluye una consulta sin dueña de hace 10 días; excluye una de hace 91, una `WON`, una con dueña y una a nombre del dueño del espacio **la incluye**.
  - `tomarConsulta` dos veces en paralelo por dos personas → una sola dueña y la otra recibe «Esta consulta ya la tiene <nombre>.».
  - `tomarConsulta` con un chat del cliente en Disponibles → el chat queda con `vendedorUserId`, sin `liberarSiSinRespuestaEn` y con su `estado` igual.
  - `tomarConsulta` por el dueño del espacio → «Esa persona no puede vender consultas.».
  - alta de una consulta con responsable (elegido en el alta o el de Configuración → Consultas en modo RESPONSABLE) que `puedeSerDuena` → nace con `vendedoraUserId` = ese responsable; si el responsable es el dueño del espacio o no hay → `null` (queda en Disponibles).
- [ ] **Step 2:** Correr → FALLA.
- [ ] **Step 3:** Implementar. La página `/consultas/disponibles` lista `consultasDisponibles` (cliente, categoría, fecha del evento, estado del presupuesto con «vencido» marcado) con el botón «Me la quedo», y en cada ficha de consulta se ve «Dueña: <nombre>» con «Soltar» para la dueña, el dueño o un administrador. En `avisos-form.tsx` el rótulo pasa de «Comisión por venta de evento (%)» a «Comisión por venta (%)».
- [ ] **Step 4:** Correr `lib/consultas lib/bandeja` → PASA.
- [ ] **Step 5: Commit** `"Seguimiento: tomar y soltar consultas desde la Bandeja y desde Consultas"`.

### Task 4: Escalera (módulo puro)

**Files:**
- Create: `lib/agentes/seguimiento/escalera.ts`, `lib/agentes/seguimiento/escalera.test.ts`

**Interfaces:**
- Produces:

```ts
export const DIAS_HACIA_ATRAS = 90;
export const DIAS_PASO1_VISTO = 2;
export const DIAS_PASO1_SIN_VER = 3;
export const DIAS_PASO2 = 4;
export const DIAS_PASO3 = 7;
export const DIAS_POSPONER = 7;
export const DIAS_PARA_VENCER = 7;
export type CasoSeguimiento = {
  versionId: string;
  enviadoEl: string;          // día argentino del envío de la versión vigente
  primeraVista: string | null; // día argentino de la primera vista de esa versión
  respondioDespues: boolean;  // hubo ENTRANTE del cliente después del envío o del último seguimiento ENVIADO
};
export type PasoAnterior = { id: string; versionId: string; paso: 1 | 2 | 3; estado: string; resueltaEn: string | null };
export type Decision = { accion: "PROPONER"; paso: 1 | 2 | 3 } | { accion: "NADA" };
export function decidir(caso: CasoSeguimiento, historial: PasoAnterior[], hoy: string): Decision;
```

- [ ] **Step 1: Pruebas** (`hoy = "2027-01-10"`):
  - sin historial, visto el `"2027-01-08"` → paso 1; visto el `"2027-01-09"` → `NADA`.
  - sin historial, sin vista, enviado el `"2027-01-07"` → paso 1; enviado el `"2027-01-08"` → `NADA`.
  - `respondioDespues: true` → siempre `NADA`.
  - un PENDIENTE de la misma versión → `NADA`.
  - paso 1 `ENVIADA` resuelto el `"2027-01-06"` → paso 2; resuelto el `"2027-01-07"` → `NADA`. `DESCARTADA` y `VENCIDA` cuentan igual.
  - paso 2 resuelto hace 7 días → paso 3; hace 6 → `NADA`.
  - paso 3 `POSPUESTA` resuelto hace 7 días → paso 3 otra vez; hace 6 → `NADA`.
  - paso 3 `PERDIDA` → `NADA` para siempre.
  - historial de otra versión no cuenta: versión nueva → vuelve a evaluar el paso 1 desde su envío.
  - `YA_NO_HACE_FALTA` no cuenta como resuelto.
- [ ] **Step 2:** Correr → FALLA.
- [ ] **Step 3:** Implementar con `sumarDias` de `lib/equipo/fechas.ts`.
- [ ] **Step 4:** Correr → PASA.
- [ ] **Step 5: Commit** `"Seguimiento: qué paso de la escalera toca a cada consulta"`.

### Task 5: Mensajes (módulo puro)

**Files:**
- Create: `lib/agentes/seguimiento/mensaje.ts`, `lib/agentes/seguimiento/mensaje.test.ts`

**Interfaces:**
- Consumes: `Plantilla` (tipo, `lib/bandeja/plantilla-meta.ts`), `tipoDeEvento`, `nombreDePila` (`lib/presupuestos/seguimiento-whatsapp.ts`), `TecladoTelegram`, `escaparHtml`.
- Produces:

```ts
export const PLANTILLAS_SEGUIMIENTO: { 1: "seguimiento_cotizacion"; 2: "segundo_seguimiento_cotizacion" };
export function plantillaDeSeguimiento(paso: 1 | 2, x: { nombre: string | null; categoria: string | null; rutaPresupuesto: string }): Plantilla;
export function textoParaEnviar(textoClaude: string, urlPresupuesto: string): string; // texto + "\n\n" + url
export type DatosMensajeSeguimiento = { paso: 1 | 2 | 3; nombre: string; categoria: string; fechaEvento: string | null; vio: boolean; vencidoEl: string | null; contenido: string; via: "TEXTO" | "PLANTILLA" | "CORREO" | "COPIA" | "PREGUNTA"; version?: number };
export function mensajeDeSeguimiento(d: DatosMensajeSeguimiento): string; // HTML de Telegram
export function tecladoDeSeguimiento(id: string, paso: 1 | 2 | 3, opciones: { vencido: boolean }): TecladoTelegram;
export function botonAprobar(paso: 1 | 2 | 3, vencido: boolean): string;
```

- [ ] **Step 1: Pruebas:**
  - `plantillaDeSeguimiento(1, { nombre: "Laura Gómez", categoria: "15 años", rutaPresupuesto: "w/dnx/presupuesto/abc" })` → `{ nombre: "seguimiento_cotizacion", idioma: "es_AR", cuerpo: ["Laura", "tus 15"], boton: "w/dnx/presupuesto/abc" }`; con paso 2 el nombre es `segundo_seguimiento_cotizacion`; sin nombre, el primer valor es `"¡hola!"` como en `sugerirValores` (copiar lo que hace hoy ese caso).
  - `botonAprobar(1, false) === "✅ Aprobar y enviar"`, `botonAprobar(1, true) === "🔁 Renovar 15 días y mandar"`.
  - `tecladoDeSeguimiento("x", 1, { vencido: false })` → `sc:a:x` y `❌ Descartar` (`sc:d:x`); paso 3 → `🗓 Seguir 7 días más` (`sc:p:x`) y `❌ Descartar` (`sc:d:x`), sin botón de perdida (se marca desde «Mi día» porque pide el motivo).
  - `mensajeDeSeguimiento` escapa HTML; con `vencidoEl: "2026-12-12"` incluye «El presupuesto venció el 12/12»; con `via: "PLANTILLA"` incluye «Sale con el texto fijo aprobado por Meta: no se puede corregir.»; con `via: "TEXTO"` incluye «Para corregir, respondé a este mensaje.»; paso 3 incluye «Para marcarla como perdida, entrá a «Mi día» (pide el motivo).»
- [ ] **Step 2:** Correr → FALLA.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** Correr → PASA.
- [ ] **Step 5: Commit** `"Seguimiento: la plantilla, el texto y el mensaje de Telegram"`.

### Task 6: Redacción con Claude

**Files:**
- Create: `lib/agentes/seguimiento/prompt.ts`, `lib/agentes/seguimiento/redactor.ts`, `lib/agentes/seguimiento/prompt.test.ts`

**Interfaces:**
- Consumes: `conversar`, `DepsClaude`, `ResultadoParseo` (`lib/agentes/claude.ts`); mismo patrón que `lib/agentes/cobranzas/prompt.ts` y `redactor.ts`.
- Produces:

```ts
export type DatosRedaccionSeguimiento = { paso: 1 | 2; nombre: string; categoria: string; fechaEvento: string | null; vistas: number; opcionMasElegida: string | null };
export type Aprendido = { correcciones: string[]; aprobados: string[] };
export type EntradaSeguimiento = { estudio: string; datos: DatosRedaccionSeguimiento; aprendido: Aprendido; anterior?: { texto: string; pedido: string } };
export const MAX_LARGO_SEGUIMIENTO = 500;
export function sistemaDeSeguimiento(estudio: string): string;
export function pedidoDeSeguimiento(e: EntradaSeguimiento): string;
export function parsearSeguimiento(texto: string): ResultadoParseo<string>;
export type RedactarSeguimiento = (e: EntradaSeguimiento, hasta: number) => Promise<{ ok: true; texto: string } | { ok: false; motivo: string }>;
export function redactorDeSeguimiento(deps?: DepsClaude): RedactarSeguimiento;
```

- [ ] **Step 1: Pruebas:**
  - `sistemaDeSeguimiento("DNX Estudio")` menciona: de 2 a 4 líneas; sin precios, montos, descuentos ni promesas; sin enlaces («el enlace lo agrega el sistema»); paso 1 retoma la propuesta, paso 2 pregunta si quiere reservar la fecha o tiene dudas; nunca «plata»; firma como el estudio.
  - `pedidoDeSeguimiento` incluye nombre, categoría, fecha, cuántas veces vio el presupuesto, la opción más elegida si hay, el paso, lo aprendido y, si hay `anterior`, el texto y lo pedido.
  - `parsearSeguimiento`: vacío → error; más de 500 → error; con `$` seguido de dígitos, con `%` o con `http` → error («El texto no puede traer precios, descuentos ni enlaces»); normal → ok recortado.
- [ ] **Step 2:** Correr → FALLA.
- [ ] **Step 3:** Implementar copiando `redactorDeCobranzas`.
- [ ] **Step 4:** Correr → PASA.
- [ ] **Step 5: Commit** `"Seguimiento: Claude redacta el seguimiento sin precios"`.

### Task 7: Preparar las propuestas (cron)

**Files:**
- Create: `lib/agentes/seguimiento/preparar.ts`, `lib/agentes/seguimiento/preparar.test.ts`

**Interfaces:**
- Consumes: Tareas 2, 4–6; `agentesVigentesEn`; `responsableDe` (sólo para el plazo); `leerConexion`; `puedeResponderLibre`; `whatsappDelCliente`; `chatDePersona`, `registrarMensaje`, `mandarPropuesta` (o `mandarMensaje`) de `lib/agentes/canal.ts`; `espacioDeLosAgentes`; `estadoEfectivo`/`vencio` (`lib/presupuestos/estados.ts`); `urlDelPresupuesto`, `tokenDeVersion` (`lib/presupuestos/enlace.ts`); `nombreDelEstudio`.
- Produces:

```ts
export const SEGUIMIENTOS_POR_CORRIDA = 15;
export type DepsAgenteSeguimiento = { redactar?: RedactarSeguimiento; claude?: DepsClaude; telegram?: DepsTelegramApi; plantilla2Aprobada?: boolean };
export function plantilla2Aprobada(): boolean; // process.env.FOTOFFICE_SEGUIMIENTO_PLANTILLA_2 === "1"
export type FilaSeguimiento = { id: string; workspaceId: string; consultaLeadId: string; presupuestoId: string; versionId: string; duenaUserId: number; paso: 1 | 2 | 3; texto: string; estado: string; correcciones: number; venceEn: Date };
export async function contextoDeSeguimiento(id: string, ahora: Date): Promise<{ fila: FilaSeguimiento; datos: DatosMensajeSeguimiento; entrada: EntradaSeguimiento | null; waId: string | null; correo: string | null; ventanaAbierta: boolean; vencido: boolean; urlPresupuesto: string; rutaPresupuesto: string; vigente: { abierta: boolean; respondio: boolean; senada: boolean } }>;
export async function mandarSeguimiento(fila: FilaSeguimiento, datos: DatosMensajeSeguimiento, destino: { token: string; chatId: string } | null, telegram?: DepsTelegramApi): Promise<void>;
export async function prepararSeguimientos(workspaceId: string, ahora: Date, deps?: DepsAgenteSeguimiento): Promise<{ preparados: number; fallidos: number }>;
export async function avisosDeSeguimiento(workspaceId: string, userId: number, ahora: Date): Promise<string[]>;
```

  `prepararSeguimientos`, en orden:
  1. Sale con ceros si `!agentesVigentesEn` o la conexión no es `REAL`.
  2. Pendientes con 7 días de creadas → `VENCIDA`; pendientes cuya consulta ya no cumple las condiciones de la sección Global Constraints → `YA_NO_HACE_FALTA`.
  3. Candidatas (Global Constraints) con su historial; `decidir` por consulta; ordenar las `PROPONER` (primero con `primeraVista`, después por `enviadoEl` ascendente) y tomar 15.
  4. Por cada una: paso 2 con ventana cerrada y `!plantilla2Aprobada` → saltear. Ventana abierta → redactar (si falla, no se guarda, `fallidos++`). Ventana cerrada → `texto: ""`. Paso 3 no redacta. Crear la fila con `duenaUserId` = dueña, `dia` = hoy argentino, `venceEn = creadaEn + plazo de responsableDe(ws, "SEGUIMIENTO")`; con `P2002` → `continue`. Mandar a `chatDePersona(ws, duenaUserId)` (sin Telegram: queda sólo en «Mi día»).

  `avisosDeSeguimiento(ws, userId)` devuelve, sólo con los agentes vigentes:
  - «Hay N consultas sin dueña: tomalas en Consultas → Disponibles» para cualquier persona con permiso de Consultas (si N > 0);
  - «Mandale presupuesto a <cliente> (consulta del <dd/mm>)» por cada consulta suya abierta, ≤ 90 días, sin presupuesto;
  - «<cliente> contestó tu seguimiento» por cada chat que pasó a ella en las últimas 24 h por la Tarea 9 (se reconoce por la nota del sistema que deja esa tarea);
  - «Esperando que Meta apruebe la plantilla del segundo seguimiento» si `!plantilla2Aprobada()` y hay consultas suyas en el paso 2 con la ventana cerrada.

- [ ] **Step 1: Pruebas** (base en memoria, `AHORA = ar("2027-01-10T10:00:00")`):
  - agentes apagados → sin filas.
  - consulta con dueña 995, presupuesto `VISTO` con primera vista el 2027-01-08, chat con `ultimoEntranteEn` hace 2 h → fila paso 1 con el texto del `redactar` falso, `duenaUserId: 995`; Telegram recibe `sc:a:<id>` en el chat de 995.
  - lo mismo sin ventana → fila con `texto: ""` y el redactor no se llamó.
  - dueña sin Telegram → fila creada, sin `sendMessage`.
  - consulta sin dueña → sin filas.
  - presupuesto vencido por `validUntil` → igual se propone.
  - evento pasado, consulta `WON`, presupuesto con pedido o `ACEPTADO`, consulta de hace 91 días → sin filas.
  - cliente con ENTRANTE después del envío → sin filas.
  - dos corridas → una sola fila (Review Focus 4).
  - pendiente creada hace 7 días → `VENCIDA`; pendiente cuyo cliente contestó → `YA_NO_HACE_FALTA`.
  - 17 candidatas → 15 filas, primero las vistas.
  - `avisosDeSeguimiento`: los cuatro casos de arriba y `[]` con los agentes apagados.
- [ ] **Step 2:** Correr → FALLA.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** Correr → PASA.
- [ ] **Step 5: Commit** `"Seguimiento: la corrida diaria arma las propuestas de cada dueña"`.

### Task 8: Enviar y resolver

**Files:**
- Create: `lib/agentes/seguimiento/resolver.ts`, `lib/agentes/seguimiento/resolver.test.ts`
- Modify: `lib/bandeja/acciones.ts` (+ test)

**Interfaces:**
- Consumes: Tareas 2, 5–7; `enviarAvisoPorWhatsapp`; `enviarPlantilla`; `pausarDesdeElSistema`; `apagarPlazoAlEnviar`; `enviarCorreoDeSeguimiento` (`lib/presupuestos/seguimiento.ts`); `cerrar` (`lib/circuitos/recorridos.ts`); `nombreDe` (`lib/mi-dia/nombre.ts`); `TEXTO_YA_RESUELTA`.
- Produces:

```ts
export const MAX_CORRECCIONES_SEGUIMIENTO = 5;
export const TEXTOS_SEGUIMIENTO: {
  noExiste: "No encontré ese seguimiento.";
  noEsTuya: "Este seguimiento ahora es de otra persona.";
  yaContesto: "Ya no hace falta: <nombre> ya contestó.";
  yaNoAbierta: "Ya no hace falta: la consulta ya no está abierta.";
  enviado: "✅ Enviado por WhatsApp desde el número del estudio.";
  enviadoPlantilla: "✅ Enviado por WhatsApp con el texto aprobado por Meta.";
  renovadoYEnviado: "🔁 Renovado 15 días y enviado.";
  porCorreo: "✉️ No tiene WhatsApp: salió por correo.";
  sinTelefono: "No tiene WhatsApp ni correo: copiá el mensaje y mandalo por otro lado.";
  fallo: "WhatsApp no aceptó el mensaje. Quedó pendiente para reintentar.";
  sinPlantilla2: "Pasaron más de 24 horas desde que el cliente escribió y la plantilla del segundo seguimiento todavía no está aprobada: queda pendiente.";
  descartado: "❌ Descartado: este paso no se manda.";
  pospuesto: "🗓 Listo: te lo vuelvo a preguntar en 7 días.";
  perdida: "Marcada como perdida.";
  faltaMotivo: "Elegí el motivo de la pérdida.";
  faltaPedido: "Escribí qué querés cambiar.";
  noSeCorrige: "Este seguimiento sale con el texto fijo de Meta: no se puede corregir. Aprobalo o descartalo.";
  tope: "Este seguimiento ya se corrigió 5 veces (es el tope). Aprobalo o descartalo.";
  corregido: "✏️ Listo, ya está la versión nueva.";
};
export type AccionSeguimiento = "APROBAR" | "CORREGIR" | "DESCARTAR" | "POSPONER" | "PERDIDA";
export type ResultadoResolverSeguimiento = { ok: boolean; texto: string; copiar?: string };
export type DepsResolverSeguimiento = DepsAgenteSeguimiento & { chat?: { token: string; chatId: string }; ahora?: () => Date; enviarTexto?: typeof enviarAvisoPorWhatsapp; enviarPlantilla?: typeof enviarPlantilla; enviarCorreo?: typeof enviarCorreoDeSeguimiento };
export async function resolverSeguimiento(id: string, accion: AccionSeguimiento, d: { userId: number | null; pedido?: string; motivoId?: string }, deps?: DepsResolverSeguimiento): Promise<ResultadoResolverSeguimiento>;
```

  Reglas comunes: si no es `PENDIENTE` → `TEXTO_YA_RESUELTA`. Si `d.userId` no es `duenaUserId`, ni el dueño o un administrador del espacio, ni `null` (Daniel desde su Telegram) → `noEsTuya`.

  APROBAR (pasos 1 y 2), en este orden:
  1. Releer `vigente` (`contextoDeSeguimiento`): consulta no abierta o con seña/pedido → `YA_NO_HACE_FALTA`, `yaNoAbierta`; cliente contestó → `YA_NO_HACE_FALTA`, `yaContesto`.
  2. Pasar a `ENVIADA` con `updateMany({ where: { id, estado: "PENDIENTE", correcciones } })` **antes** de enviar (dos aprobaciones a la vez mandan uno solo).
  3. Si `vencido`: `validUntil` = hoy + `validezDias` y la nota «Renovado por <nombre>» en el historial del presupuesto (como lo registra hoy un cambio de validez, ver `lib/presupuestos/historial.ts`). La renovación queda aunque el envío falle (Review Focus 5).
  4. Con WhatsApp: ventana abierta y `texto` → `enviarAvisoPorWhatsapp(ws, waId, textoParaEnviar(texto, url), { autor: "Seguimiento" })`, `via: "TEXTO"`. Ventana cerrada → paso 2 sin `plantilla2Aprobada` → volver a `PENDIENTE` y `sinPlantilla2`; si no, `enviarPlantilla(...plantillaDeSeguimiento)` guardando el mensaje en el chat como Cobranzas (`autorLabel: "Seguimiento"`, `tipo: "PLANTILLA"`), `via: "PLANTILLA"`.
  5. Sin WhatsApp y con correo → `enviarCorreoDeSeguimiento(ws, presupuestoId, 0)`; `"ENVIADO"` → `via: "CORREO"`, `porCorreo`. Sin los dos → `via: "COPIA"`, `copiar` = el texto o la plantilla como texto (`plantillaComoTexto` de Cobranzas), `sinTelefono`.
  6. Si falla → `PENDIENTE` con `error`, `fallo`.
  7. Después de un envío por WhatsApp que salió: `apagarPlazoAlEnviar(ws, chatId, duenaUserId)`; si el chat lo atiende el bot, `pausarDesdeElSistema(ws, chatId, nombre)`. Para eso, `pausarDesdeElSistema` gana un parámetro `motivo: "COBRANZA" | "SEGUIMIENTO"` que cambia la nota («Seguimiento enviado por X. El bot vuelve a atender en N h.»); Cobranzas pasa `"COBRANZA"` y sus pruebas no cambian.

  APROBAR del paso 3 no existe (su botón principal es POSPONER). DESCARTAR → `DESCARTADA` y `apagarPlazoAlEnviar` si hay chat. POSPONER (sólo paso 3) → `POSPUESTA`. PERDIDA (sólo paso 3) → sin `motivoId` → `faltaMotivo`; si no, `cerrar` el recorrido de venta abierto de la consulta con la salida de fracaso y ese motivo (contexto de sistema con el workspace) y la fila queda `PERDIDA`. CORREGIR → como Cobranzas, con `noSeCorrige` si `texto === ""` o la ventana está cerrada.

- [ ] **Step 1: Pruebas** (base en memoria, envíos falsos):
  - aprobar con ventana → `enviarTexto` una vez, el texto termina en la URL del presupuesto; `ENVIADA`, `via: "TEXTO"`; el plazo de 24 h del chat quedó apagado.
  - aprobar sin ventana, paso 1 → `enviarPlantilla` con `seguimiento_cotizacion`; `via: "PLANTILLA"`; chat del bot pausado con la nota «Seguimiento enviado por …».
  - chat atendido por la dueña → no se pausa ni se toca su estado.
  - paso 2 sin ventana y sin la plantilla 2 → `sinPlantilla2`, sigue `PENDIENTE`, sin envíos.
  - vencido → `validUntil` = hoy + 15, respuesta `renovadoYEnviado`; con el envío fallando, `validUntil` renovado igual y fila `PENDIENTE` (Review Focus 5).
  - el cliente contestó antes de aprobar → `YA_NO_HACE_FALTA`, `yaContesto` con el nombre, sin envíos (Review Focus 1).
  - sin WhatsApp con correo → `enviarCorreo` llamado, `via: "CORREO"`; sin los dos → `copiar` presente, `via: "COPIA"`.
  - aprobar por alguien que no es la dueña ni el dueño → `noEsTuya` (Review Focus 2).
  - dos `APROBAR` en paralelo → un solo envío.
  - posponer paso 3 → `POSPUESTA`; perdida sin motivo → `faltaMotivo`; perdida con motivo → recorrido cerrado con ese `lossReasonId` y fila `PERDIDA`.
  - corregir plantilla → `noSeCorrige`; corregir con 5 → `tope`; corregir normal → `correcciones: 1` y versión nueva a la dueña.
  - descartar → `DESCARTADA`.
  - `pausarDesdeElSistema(…, "COBRANZA")` deja la nota de siempre (prueba existente adaptada).
- [ ] **Step 2:** Correr → FALLA.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** Correr `lib/agentes lib/bandeja` → PASA.
- [ ] **Step 5: Commit** `"Seguimiento: aprobar manda el seguimiento por la Bandeja, posponer y marcar perdida"`.

### Task 9: Cuando el cliente contesta, y convivencia con el seguimiento automático

**Files:**
- Modify: `lib/bandeja/registro.ts` (+ test), `lib/presupuestos/seguimiento-whatsapp-servidor.ts` (+ test)

**Interfaces:**
- Consumes: Tarea 2 (`duenaDe`, `consultaAbiertaDelCliente`).
- Produces: `export async function pasarALaDuenaSiContesta(tx: Tx, workspaceId: string, chat: ChatFila, cuando: Date): Promise<ParcheChat>` en `lib/bandeja/ventas/pasar-a-la-duena.ts`.

  En `registro.ts`, con un mensaje ENTRANTE: si hay una `FotofficeSeguimiento` `ENVIADA` (vía TEXTO o PLANTILLA) de una consulta abierta de ese cliente en los últimos 30 días, cuya dueña sigue siendo la misma, y el chat no está asignado a ella → el parche suma `estado: "HUMANO"`, `asignadoUserId` = dueña, `derivadoSinVerUserId` = dueña, `botPausadoHasta: null`, y queda la nota del sistema «<cliente> contestó el seguimiento: pasa a <dueña>». Si el chat lo tiene otra persona, no se toca.

  En `seguirCotizacionesPorWhatsapp`: los **correos** (días 2, 7 y 12) se saltean si la consulta del presupuesto tiene dueña y `agentesVigentesEn(workspaceId)`. El WhatsApp de las primeras 24 h no cambia.

- [ ] **Step 1: Pruebas:**
  - ENTRANTE de un cliente con un seguimiento `ENVIADA` hace 2 días y dueña 995, chat en `BOT` → chat `HUMANO`, asignado 995, `derivadoSinVerUserId: 995`, con la nota.
  - el mismo caso con el chat asignado a 997 → sin cambios.
  - sin seguimiento enviado → la regla de siempre (pruebas existentes intactas).
  - seguimiento enviado hace 31 días → sin cambios.
  - `seguirCotizacionesPorWhatsapp` con la consulta con dueña y agentes vigentes → no llama a `correo`; sin dueña → lo llama como hoy.
- [ ] **Step 2:** Correr → FALLA.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** Correr `lib/bandeja lib/presupuestos` → PASA.
- [ ] **Step 5: Commit** `"Seguimiento: la respuesta del cliente va a su dueña y no se duplican los correos"`.

### Task 10: Cron, Telegram y «Mi día»

**Files:**
- Modify: `app/api/cron/mi-dia/route.ts` (+ test), `lib/agentes/webhook-agentes.ts` (+ test), `lib/agentes/vencidas.ts` (+ test)
- Modify: `lib/mi-dia/vista.ts`, `lib/mi-dia/aprobaciones.ts` (+ test), `lib/mi-dia/resolver-aprobacion.ts` (+ test), `lib/mi-dia/datos.ts`
- Modify: `app/(shell)/mi-dia/acciones.ts`, `app/(shell)/mi-dia/MiDiaCliente.tsx`

**Interfaces:**
- Consumes: `prepararSeguimientos`, `resolverSeguimiento`, `tecladoDeSeguimiento`, `avisosDeSeguimiento`.
- Produces: tipo de aprobación `"SEGUIMIENTO"`; `ItemAprobacion` gana `motivos?: { id: string; nombre: string }[]` (sólo paso 3) y `botonPrincipal?: string`. En `pendientesDelEspacio`, para los items de `SEGUIMIENTO` el `responsableUserId` es el `duenaUserId` **de cada fila**, no el responsable del agente.

- [ ] **Step 1: Pruebas** (mismo estilo que los casos de Cobranzas):
  - cron: llama a `prepararSeguimientos` por espacio después de `prepararCobranzas` y suma `reporte.seguimientos`; si tira error, sigue.
  - webhook: `sc:a:<id>` → `"APROBAR"`, `sc:d:<id>` → `"DESCARTAR"`, `sc:p:<id>` → `"POSPONER"`; responder a un mensaje registrado de `SEGUIMIENTO` → `"CORREGIR"`. El `userId` sale de `personaDelChat`.
  - vencidas: un item `SEGUIMIENTO` vencido le llega a Daniel con `tecladoDeSeguimiento(id, paso, { vencido })`.
  - aprobaciones: una fila `PENDIENTE` con `duenaUserId: 995` aparece en `aprobacionesDe({ userId: 995 })` y **no** en la de 997, con `titulo` «Seguimiento a Laura Gómez (paso 1)» (paso 3: «¿Damos por perdida la consulta de Laura Gómez?»), `detalle` «XV · evento el 14/03 · vio el presupuesto 3 veces», `contenido` = texto o «Plantilla de Meta: …», `botonPrincipal` = `botonAprobar(...)`, y en el paso 3 `motivos` con los `FotofficeLossReason` activos del espacio. Al cambiar la dueña a 997, aparece en la de 997 y no en la de 995 (Review Focus 2).
  - resolver-aprobacion: `SEGUIMIENTO` delega en `resolverSeguimiento`, pasando `motivoId` para `PERDIDA`.
  - datos: `avisosDeSeguimiento(ws, userId)` se suma a los avisos de arriba de «Para aprobar» para cada persona (no sólo para un responsable).
- [ ] **Step 2:** Correr → FALLAN.
- [ ] **Step 3:** Implementar. En `MiDiaCliente.tsx`, para `tipo === "SEGUIMIENTO"`: el botón principal usa `botonPrincipal`; «Corregir» se oculta si el contenido empieza con «Plantilla de Meta»; en el paso 3, botones «Seguir 7 días más» y «Marcar como perdida» con un `<select>` de `motivos` (obligatorio); si el resultado trae `copiar`, `<textarea readOnly>` con «Copiar». Agregar `"SEGUIMIENTO"` a `TIPOS_DE_APROBACION`.
- [ ] **Step 4:** Correr `lib/agentes lib/mi-dia app/api/cron/mi-dia` → PASA.
- [ ] **Step 5: Commit** `"Seguimiento: el cron, los botones de Telegram y «Mi día» de cada dueña"`.

### Task 11: Resumen de los lunes para Daniel

**Files:**
- Create: `lib/agentes/seguimiento/resumen.ts`, `lib/agentes/seguimiento/resumen.test.ts`
- Modify: `app/api/cron/mi-dia/route.ts` (+ test)

**Interfaces:**
- Produces:

```ts
export type FilaResumen = { nombre: string; consultas: number; seguidos: number; ganadas: number; perdidas: number };
export function tasaDeCierre(ganadas: number, perdidas: number): string; // "60 %"; "—" si no hubo cerradas
export function textoDelResumen(d: { semana: string; filas: FilaResumen[]; abiertoArs: number; sinDuena: number }): string; // HTML de Telegram
export async function mandarResumenSemanal(workspaceId: string, ahora: Date, deps?: { telegram?: DepsTelegramApi }): Promise<boolean>;
```

  Corre los lunes (día argentino), una vez por semana (se anota en `FotofficeAgenteMensaje` con `agente: "SEGUIMIENTO"` y `refId: "resumen-<AAAA-MM-DD del lunes>"`; si ya existe, no repite). Va a `destinoAgentes()` (Daniel). La semana es de lunes a domingo anteriores. `seguidos` = filas `ENVIADA` de esa dueña en la semana; `ganadas`/`perdidas` = recorridos de venta cerrados en la semana con la consulta a su nombre; `abiertoArs` = suma, por cada consulta abierta con presupuesto `ENVIADO`/`VISTO`, del total de la opción `masElegida` o, si no hay opciones, del `total` de la versión vigente.

- [ ] **Step 1: Pruebas:** `tasaDeCierre(3, 2) === "60 %"`, `tasaDeCierre(0, 0) === "—"`; `textoDelResumen` incluye una línea por vendedora con «consultas · seguidos · ganadas · perdidas · tasa», «Dinero en presupuestos abiertos: $4.373.147» y «Consultas sin dueña: 12»; `mandarResumenSemanal` un lunes manda una vez y una segunda llamada el mismo lunes no manda; un martes no manda.
- [ ] **Step 2:** Correr → FALLA.
- [ ] **Step 3:** Implementar; el cron lo llama después de `prepararSeguimientos`, sólo para `espacioDeLosAgentes()`.
- [ ] **Step 4:** Correr → PASA.
- [ ] **Step 5: Commit** `"Seguimiento: resumen de los lunes con la tasa de cierre de cada vendedora"`.

### Task 12: Guion del reparto inicial

**Files:**
- Create: `lib/consultas/reparto-inicial.ts`, `lib/consultas/reparto-inicial.test.ts`, `scripts/fotoffice-reparto-consultas.ts`

**Interfaces:**
- Consumes: Tarea 2.
- Produces:

```ts
export type FilaReparto = { leadId: string; cliente: string; duena: number | null; motivo: "CHAT_ATENDIDO" | "CHAT_TOMADO" | "DISPONIBLES" };
export async function planDeReparto(workspaceId: string, ahora: Date): Promise<FilaReparto[]>;
export async function aplicarReparto(workspaceId: string, filas: FilaReparto[]): Promise<{ asignadas: number }>;
```

  Para cada consulta abierta de ≤ 90 días sin `vendedoraUserId`: si el último chat de WhatsApp del cliente tiene `vendedorUserId` + `tomadoEn` (tomado en la Bandeja) → esa persona (`CHAT_TOMADO`); si no, si su `asignadoUserId` o `resueltoPorUserId` es alguien que `puedeSerDuena` → esa persona (`CHAT_ATENDIDO`); si no → `DISPONIBLES` (queda null). `aplicarReparto` llama a `ponerDuenaEn` para las que tienen dueña, cada una en su transacción; no toca las `DISPONIBLES`. El guion (`pnpm --filter fotoffice exec tsx scripts/fotoffice-reparto-consultas.ts <workspaceId> [--aplicar]`) imprime la tabla y los totales por persona, y sólo con `--aplicar` escribe.

- [ ] **Step 1: Pruebas:** chat tomado por 995 → `CHAT_TOMADO` 995; chat resuelto por 997 → `CHAT_ATENDIDO` 997; chat del dueño del espacio → `DISPONIBLES`; sin chat → `DISPONIBLES`; consulta de 91 días o ya con dueña → no aparece; `aplicarReparto` deja `vendedoraUserId` y la vendedora de sus presupuestos abiertos.
- [ ] **Step 2:** Correr → FALLA.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** Correr → PASA.
- [ ] **Step 5: Commit** `"Seguimiento: guion del reparto inicial de las consultas abiertas"`.

### Task 13: Puesta en marcha (NO ejecutar sin el OK de Daniel)

- [ ] Aplicar `20270414090000_fotoffice_seguimiento_consultas` en producción de FOTOFFICE (Neon `divine-hall-10689679`, rama `br-old-rain-adwthzng`) **antes** del deploy, y registrarla en `_prisma_migrations` con su checksum.
- [ ] Abrir el PR, esperar el CI en verde y fusionar.
- [ ] Presentar a Meta (WABA `288314434371834`) `segundo_seguimiento_cotizacion` (Marketing, `es_AR`, 2 variables y el botón al presupuesto, con el texto de la spec). Cuando esté aprobada, crear `FOTOFFICE_SEGUIMIENTO_PLANTILLA_2=1` en Vercel (sólo fotoffice, Production) y redesplegar.
- [ ] Correr el guion del reparto sin `--aplicar`, mostrarle la tabla a Daniel y, con su OK, correrlo con `--aplicar`.
- [ ] Encender el agente en Equipo → «Mi día» → «Agentes» cuando vuelvan las chicas de vacaciones.
- [ ] Ver la primera corrida real, la primera propuesta y el primer resumen del lunes.
