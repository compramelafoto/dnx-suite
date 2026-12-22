# Bandeja: consultas de eventos disponibles y comisión de venta — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que en la Bandeja de FOTOFFICE las consultas de eventos que el bot deja para una persona queden «Disponibles», que cualquiera del equipo las tome, que se liberen solas a las 24 h sin respuesta, y que el 10 % del pedido que sale de ese presupuesto se anote en la cuenta corriente de quien vendió al entrar la seña.

**Architecture:** Columnas nuevas en el chat, el presupuesto, el pedido y los ajustes de Consultas. Reglas puras nuevas en `lib/bandeja/reglas.ts` aplicadas con el candado existente (`transicion`). El vendedor/a viaja chat → presupuesto → pedido. La comisión es un tercer generador de «esperados» del motor de cuentas (`lib/cuentas/servidor.ts`), con un `origenRef` que incluye persona e importe, para que un cambio de vendedor/a o de total se corrija solo con el mecanismo actual (CORRECCION + ANOTAR).

**Tech Stack:** Next.js (app router, server actions), Prisma + SQL a mano, vitest con `crearBaseEnMemoria`.

**Spec:** `apps/fotoffice/docs/superpowers/specs/2026-12-21-bandeja-ventas-eventos-design.md`

## Global Constraints

- Todo texto visible, en español rioplatense; montos en pesos con `pesos()` existente.
- Liberación: **24 h** desde `tomadoEn` sin un SALIENTE `autor=USUARIO` de quien tomó.
- Comisión: **10 %** por defecto (`comisionVentaEventoPct`), sobre `FotofficePedido.totalArs`, ganada en el `paidAt` del **primer cobro sin anular**; redondeo `Math.round` a centavos (`porcentajeDe` de `lib/cuentas/calculo.ts`).
- Comisión sólo si el ajuste del workspace es `consultasEventos = "DISPONIBLES"` y la persona tiene `FotofficeCuenta` activa con `abiertaDesde <= fecha`.
- La comisión de eventos es un COMISION común (va a «a pagar», `deudaMinor = 0`); no usa la deuda pactada de repartos.
- El vendedor/a va atado al **presupuesto**, sin plazo. Pedido sin presupuesto → sin vendedor/a (salvo cambio manual de quien administra).
- Un pedido con `vendedorUserId` no entra en las comisiones de fotolibros (`lib/comisiones`).
- Migración: `packages/db/prisma/migrations/20270404090000_fotoffice_bandeja_ventas_eventos/migration.sql`, a mano, `IF NOT EXISTS`, sin FK a usuarios. Default `consultasEventos = 'RESPONSABLE'`: nada cambia hasta encenderlo.
- Verificación por tarea: sólo vitest de los archivos tocados y eslint de esos archivos (`./node_modules/.bin/vitest run <archivos>`, `./node_modules/.bin/eslint <archivos>` desde `apps/fotoffice`). Nunca `pnpm build` ni `tsc` del proyecto entero (CI lo hace).

## Review Focus

1. Dos personas tocan **Tomar** a la vez sobre el mismo chat disponible: una gana, la otra ve «Ya la tomó <nombre>» y no se pisa nada (prueba en Task 3).
2. El bot **no contesta** un chat disponible (HUMANO, sin asignado, `botPausadoHasta = null`) aunque el cliente siga escribiendo (prueba en Task 2: `atiendeElBot` falso).
3. El cron libera un chat en el mismo instante en que la vendedora responde: con candado, si ya hay respuesta registrada no se libera (prueba en Task 3).
4. El cliente acepta el presupuesto **después** de que Sabi soltó la consulta: el pedido sigue siendo de Sabi porque el presupuesto lo conserva (prueba en Task 5).
5. Se anula la seña, se cancela el pedido o cambia el total después de la seña: la cuenta queda con el neto correcto, sin duplicados (pruebas en Task 6).

---

### Task 1: Migración y esquema

**Files:**
- Create: `packages/db/prisma/migrations/20270404090000_fotoffice_bandeja_ventas_eventos/migration.sql`
- Modify: `packages/db/prisma/schema.prisma` (modelos `FotofficeWaChat`, `FotofficePresupuesto`, `FotofficePedido`, `FotofficeConsultaAjustes`)
- Test: `apps/fotoffice/lib/bandeja/ventas/migracion.test.ts`

**Interfaces:**
- Produces (columnas):
  - `FotofficeWaChat`: `motivoPase String?` (`'EVENTO'` o null), `tomadoEn DateTime?`, `liberarSiSinRespuestaEn DateTime?`, `vendedorUserId Int?`; índices `(workspaceId, motivoPase, asignadoUserId)` y `(liberarSiSinRespuestaEn)`.
  - `FotofficePresupuesto.vendedorUserId Int?`, `FotofficePedido.vendedorUserId Int?` con índice `(workspaceId, vendedorUserId)`.
  - `FotofficeConsultaAjustes`: `consultasEventos String @default("RESPONSABLE")` (CHECK `IN ('RESPONSABLE','DISPONIBLES')`), `comisionVentaEventoPct Int @default(10)` (CHECK entre 0 y 50).

- [ ] **Step 1: Prueba que lee el SQL** (patrón de `lib/bandeja/migracion.test.ts`): `it("agrega las columnas de ventas de eventos con IF NOT EXISTS")` — el archivo contiene `ADD COLUMN IF NOT EXISTS "motivoPase"`, `"tomadoEn"`, `"liberarSiSinRespuestaEn"`, `"vendedorUserId"` (tres veces: chat, presupuesto, pedido), `"consultasEventos" TEXT NOT NULL DEFAULT 'RESPONSABLE'`, `"comisionVentaEventoPct" INTEGER NOT NULL DEFAULT 10`, y no contiene `REFERENCES "User"`.
- [ ] **Step 2:** correr y ver que falla (no existe el archivo).
- [ ] **Step 3:** escribir la migración y los campos en `schema.prisma` con comentarios `///` en español.
- [ ] **Step 4:** correr la prueba: PASS. `pnpm --filter @repo/db exec prisma validate` sin errores.
- [ ] **Step 5:** commit «Agregar columnas para las ventas de eventos de la Bandeja».

### Task 2: Reglas puras de Disponibles

**Files:**
- Modify: `apps/fotoffice/lib/bandeja/reglas.ts`
- Test: `apps/fotoffice/lib/bandeja/reglas.test.ts`

**Interfaces:**
- Produces: `EstadoChat` suma opcionales `motivoPase?: string | null; vendedorUserId?: number | null; tomadoEn?: Date | null; liberarSiSinRespuestaEn?: Date | null`.
- `export const HORAS_PARA_LIBERAR = 24;`
- `export function esDisponible(chat: EstadoChat): boolean` — `estado === "HUMANO" && asignadoUserId === null && motivoPase === "EVENTO"`.
- `export function alDejarDisponible(motivo: string): ResultadoRegla` — parche `{ estado: "HUMANO", asignadoUserId: null, botPausadoHasta: null, motivoPase: "EVENTO", tomadoEn: null, liberarSiSinRespuestaEn: null }`, sistema `El bot dejó la consulta disponible para el equipo: <motivo>` (el llamador trunca a 300).
- `export function alTomarDisponible(chat: EstadoChat, userId: number, nombre: string, ahora: Date, nombreDe: (id: number) => string): ResultadoRegla | { error: string }` — si `asignadoUserId` no es null y distinto de `userId` → `{ error: "Ya la tomó <nombreDe(asignado)>" }`; si ya es de `userId` → `{ parche: {} }`; si no, `alTomar` + `{ tomadoEn: ahora, vendedorUserId: userId, liberarSiSinRespuestaEn: ahora + 24 h }`, sistema `<nombre> tomó la consulta`.
- `export function alSoltar(userId: number, nombre: string): ResultadoRegla` — vuelve a disponible (`asignadoUserId: null, tomadoEn: null, liberarSiSinRespuestaEn: null, vendedorUserId: null, botPausadoHasta: null`, estado HUMANO), sistema `<nombre> soltó la consulta`.
- `export function alLiberarPorTiempo(nombre: string): ResultadoRegla` — mismo parche que `alSoltar`, sistema `Volvió a Disponibles: <nombre> no le escribió en 24 h`.
- `export function alResponderVendedora(chat: EstadoChat, userId: number): ParcheChat` — `{ liberarSiSinRespuestaEn: null }` si `chat.asignadoUserId === userId && chat.liberarSiSinRespuestaEn`, si no `{}`.
- `alResolver` y `alDevolver` **no** tocan `vendedorUserId` ni `motivoPase` (prueba de regresión).

- [ ] **Step 1: Pruebas**: `esDisponible` (verdadero/falso por cada condición); `alTomarDisponible` libre → parche con `liberarSiSinRespuestaEn` = ahora + 86 400 000 ms; tomado por otro → `{ error: "Ya la tomó Cami" }`; `alSoltar` y `alLiberarPorTiempo` dejan `esDisponible` verdadero; `atiendeElBot(alDejarDisponible(...).parche aplicado, ahora)` es `false`; `alResolver` no incluye `vendedorUserId` en el parche.
- [ ] **Step 2:** correr `./node_modules/.bin/vitest run lib/bandeja/reglas.test.ts`: FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** PASS.
- [ ] **Step 5:** commit «Reglas de la Bandeja para consultas de eventos disponibles».

### Task 3: Acciones: tomar, soltar, responder y liberar

**Files:**
- Modify: `apps/fotoffice/lib/bandeja/acciones.ts` (`aEstado`, `tomar`, `responder`), `apps/fotoffice/lib/bandeja/plantillas.ts` (envío de plantilla), `apps/fotoffice/app/actions/bandeja.ts`, `apps/fotoffice/app/api/cron/bot-recordatorio-pago/route.ts`
- Create: `apps/fotoffice/lib/bandeja/ventas/liberar.ts`, `apps/fotoffice/lib/bandeja/ventas/presupuestos-del-cliente.ts`
- Test: `apps/fotoffice/lib/bandeja/acciones.test.ts`, `apps/fotoffice/lib/bandeja/ventas/liberar.test.ts`

**Interfaces:**
- Consumes: reglas de Task 2.
- `aEstado` copia `motivoPase`, `vendedorUserId`, `tomadoEn`, `liberarSiSinRespuestaEn`.
- `tomar(ctx, chatId, deps)`: si `esDisponible(chat)` usa `alTomarDisponible` (nombres de `personasDeLaBandeja`); si no, el comportamiento de hoy. Dentro de la misma transacción, si tomó de Disponibles y el chat tiene `clientId`, llama a `asignarPresupuestosAbiertos(tx, workspaceId, clientId, userId)`.
- `export async function asignarPresupuestosAbiertos(tx: Tx, workspaceId: string, clientId: string, userId: number): Promise<number>` en `presupuestos-del-cliente.ts`: presupuestos del cliente **sin pedido** (`pedido: null`) y **sin vendedor** (`vendedorUserId: null`) → `vendedorUserId = userId, ownerUserId = userId`. Devuelve cuántos.
- `export async function soltar(ctx: CtxBandeja, chatId: string, deps?: Deps): Promise<Resultado>` — sólo si `asignadoUserId === ctx.userId` y `motivoPase === "EVENTO"`; si no, `no("Sólo quien tomó la consulta puede soltarla")`. Server action `soltarAction(chatId)` con `conOperar`.
- `responder` y el envío de plantilla: en su transacción, `update` con `alResponderVendedora(aEstado(chat), userId)`.
- `export async function liberarVencidas(ahora: Date): Promise<number>` en `liberar.ts`: busca ids con `motivoPase = "EVENTO"`, `asignadoUserId != null`, `liberarSiSinRespuestaEn <= ahora`; por cada uno, transacción con `chatBloqueado`, re-chequea las tres condiciones y aplica `alLiberarPorTiempo(nombre)` + `escribirSistema`. Devuelve cuántos liberó. El cron la llama junto a las demás tareas y suma el número al reporte.

- [ ] **Step 1: Pruebas** (base en memoria, como `acciones.test.ts`): `tomar` sobre disponible deja asignado, `tomadoEn`, `vendedorUserId` y el SISTEMA «Cami tomó la consulta»; segunda `tomar` de otra persona → `{ ok: false, error: "Ya la tomó Cami" }` y el chat no cambia; `tomar` con un presupuesto abierto sin vendedor del mismo cliente → presupuesto con `vendedorUserId` y `ownerUserId` = quien tomó, y uno con vendedor previo queda igual; `soltar` de quien no tomó → error; `responder` de quien tomó deja `liberarSiSinRespuestaEn = null`; `liberarVencidas` libera el vencido sin respuesta, no toca uno con `liberarSiSinRespuestaEn = null` ni uno con fecha futura, y es idempotente (segunda corrida devuelve 0).
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** implementar; botón «Soltar» en la vista del chat (junto a «Devolver al bot») visible sólo para quien la tiene y si `motivoPase === "EVENTO"`.
- [ ] **Step 4:** PASS (`vitest run lib/bandeja/acciones.test.ts lib/bandeja/ventas/liberar.test.ts`).
- [ ] **Step 5:** commit «Tomar, soltar y liberar a las 24 h las consultas de eventos».

### Task 4: El bot deja las consultas disponibles + ajustes

**Files:**
- Modify: `apps/fotoffice/lib/bandeja/bot/herramientas.ts` (`pasarAVentas`, `pasar_a_persona` con `evento`), `apps/fotoffice/lib/bandeja/bot/responder.ts` (bloque del pase, ~línea 307), `apps/fotoffice/lib/bandeja/bot/envio-bot.ts`, los ajustes de Consultas (lectura `leerAjustesConsultas` y su pantalla en Configuración → Consultas)
- Test: `apps/fotoffice/lib/bandeja/bot/herramientas.test.ts`, `apps/fotoffice/lib/bandeja/bot/responder.test.ts`, `apps/fotoffice/lib/bandeja/bot/envio-bot.test.ts`

**Interfaces:**
- `leerAjustesConsultas` devuelve además `consultasEventos: "RESPONSABLE" | "DISPONIBLES"` y `comisionVentaEventoPct: number`.
- `DepsAtencion` suma `modoEventos: (workspaceId: string) => Promise<"RESPONSABLE" | "DISPONIBLES">`.
- El pase pasa a ser `{ persona: Vendedora | null; motivo: string; evento: boolean }`. En modo `DISPONIBLES`, `pasarAVentas` y `pasar_a_persona({ evento: true })` dejan `{ persona: null, motivo, evento: true }` y la instrucción al bot usa la frase neutra **«Le paso tu consulta a nuestro equipo de ventas y en breve te escribe una persona.»** (sin nombre). El pase de CompraMeLaFoto no cambia.
- `export async function dejarDisponible(workspaceId: string, chatId: string, motivo: string, ahora?: Date): Promise<void>` en `envio-bot.ts`: transacción con `chatBloqueado`, `alDejarDisponible(motivo)`, SISTEMA truncado a 300, y después `generarResumen` en segundo plano como al derivar.
- En modo `RESPONSABLE`, `asignarAVentas` además pone `motivoPase: "EVENTO"` (sin `vendedorUserId`).
- `responder.ts`: si `pase.persona === null` → `dejarDisponible`; si no, `asignarAVentas` como hoy.
- Pantalla de ajustes: selector «Consultas de eventos: asignarlas a la responsable / dejarlas disponibles para el equipo» y campo «Comisión por venta de evento (%)» (0 a 50).

- [ ] **Step 1: Pruebas**: con `modoEventos` = DISPONIBLES, `pasar_a_persona({ evento: true })` deja `paseAVentas()` con `persona: null`, y la instrucción no contiene nombre; con RESPONSABLE, igual que hoy; `responder` con pase sin persona llama a `dejarDisponible` y no a `asignarAVentas`; `dejarDisponible` deja `esDisponible` verdadero y el SISTEMA; `asignarAVentas` pone `motivoPase = "EVENTO"`.
- [ ] **Step 2:** FAIL. **Step 3:** implementar. **Step 4:** PASS.
- [ ] **Step 5:** commit «El bot deja las consultas de eventos disponibles para el equipo».

### Task 5: Vendedor/a en presupuestos y pedidos

**Files:**
- Create: `apps/fotoffice/lib/bandeja/ventas/vendedor.ts`
- Modify: `apps/fotoffice/lib/presupuestos/presupuestos.ts` (`crearPresupuesto`), `apps/fotoffice/lib/presupuestos/propuesta-automatica.ts` (`crearPresupuestoDelSistema`), `apps/fotoffice/lib/pedidos/pedidos.ts` (`insertarPedido`), `apps/fotoffice/lib/comisiones/servidor.ts` (consulta de pedidos), ficha del pedido (acción y control para cambiar el vendedor/a)
- Test: `apps/fotoffice/lib/bandeja/ventas/vendedor.test.ts`, pruebas existentes de presupuestos/pedidos/comisiones que correspondan

**Interfaces:**
- `export async function vendedorDelCliente(db: Tx | typeof prisma, workspaceId: string, clientId: string): Promise<number | null>` — chat del cliente con `motivoPase = "EVENTO"` y `vendedorUserId` no nulo, el de `tomadoEn` más reciente.
- `crearPresupuesto` y `crearPresupuestoDelSistema`: `vendedorUserId = await vendedorDelCliente(...)`; si hay, `ownerUserId` también es esa persona.
- `insertarPedido`: si `d.presupuestoId`, lee `vendedorUserId` del presupuesto y lo guarda en el pedido. Nada más (un pedido manual sin presupuesto queda null).
- `export async function cambiarVendedorDelPedido(ctx, pedidoId: string, userId: number | null): Promise<Resultado>` — sólo WORKSPACE_OWNER/ADMIN; después `sincronizarDespuesDeCobro(workspaceId)`.
- `comisionesDelWorkspace`: `where` suma `vendedorUserId: null`.

- [ ] **Step 1: Pruebas**: `vendedorDelCliente` elige el más reciente y devuelve null sin chats; presupuesto creado con chat tomado → `vendedorUserId` puesto; pedido desde ese presupuesto → copia; **pedido desde un presupuesto con vendedor cuyo chat ya se liberó → conserva el vendedor**; pedido manual sin presupuesto → null; pedido con vendedor no aparece en `comisionesDelWorkspace`.
- [ ] **Step 2:** FAIL. **Step 3:** implementar. **Step 4:** PASS.
- [ ] **Step 5:** commit «Atar el vendedor/a al presupuesto y al pedido del evento».

### Task 6: Comisión en la cuenta corriente

**Files:**
- Create: `apps/fotoffice/lib/cuentas/venta-evento.ts`
- Modify: `apps/fotoffice/lib/cuentas/servidor.ts` (`sincronizarCuenta`, `origenesValidos`)
- Test: `apps/fotoffice/lib/cuentas/venta-evento.test.ts`

**Interfaces:**
- `export function origenVentaEvento(pedidoId: string, userId: number, comisionMinor: number): string` → `` `venta-evento:${pedidoId}:${userId}:${comisionMinor}` ``.
- `export function leerOrigenVentaEvento(ref: string): { pedidoId: string; userId: number; comisionMinor: number } | null`.
- `export function comisionDelPedido(p: { totalMinor: number; cobros: { montoMinor: number; fecha: Date }[]; cancelado: boolean }, pct: number): { comisionMinor: number; fecha: Date } | null` — null si cancelado, sin cobros, total ≤ 0 o pct = 0; si no, `porcentajeDe(totalMinor, pct)` y la fecha del primer cobro (menor `fecha`).
- `async function ventasEventoEsperadas(workspaceId, userId, abiertaDesde): Promise<Esperado[]>` en `servidor.ts`: si el modo no es `DISPONIBLES` → `[]`; pedidos con `vendedorUserId = userId`, cobros sin anular; `tipo: "COMISION"`, `descripcion: "Venta de evento · Pedido <number> · 10 % de <pesos(total)>"`, `fecha >= abiertaDesde`.
- `origenesValidos`: para `venta-evento:` el origen sigue válido sólo si el pedido existe, `vendedorUserId === userId` del ref, y `comisionDelPedido(...)?.comisionMinor === comisionMinor` del ref (con el pct actual). Así, cambio de vendedor/a, de total o anulación generan CORRECCION + nuevo ANOTAR con el mecanismo de hoy. Comentario en el código: esto es una excepción deliberada al principio «lo anotado no se recalcula», sólo para este prefijo (spec §6).

- [ ] **Step 1: Pruebas** (puras, en `venta-evento.test.ts`): ida y vuelta de `origenVentaEvento`/`leerOrigenVentaEvento`; `comisionDelPedido` con total 850 000,00 $ y pct 10 → 8 500 000 centavos y la fecha del primer cobro; cancelado → null; sin cobros → null. Y con `planDeSincronizacion`: candidato con ref nuevo + anotado vigente con ref viejo no válido → pasos `[CORREGIR viejo, ANOTAR nuevo]` y neto = comisión nueva.
- [ ] **Step 2:** FAIL. **Step 3:** implementar. **Step 4:** PASS (`vitest run lib/cuentas`).
- [ ] **Step 5:** commit «Anotar el 10 % de la venta de evento en la cuenta corriente».

### Task 7: Disponibles en la lista y Mis ventas

**Files:**
- Modify: `apps/fotoffice/lib/bandeja/filtros.ts`, `apps/fotoffice/lib/bandeja/lecturas.ts` (`listarChats`, contador), `apps/fotoffice/components/bandeja/filtros-bandeja.tsx`, `apps/fotoffice/components/bandeja/lista-de-chats.tsx`
- Create: `apps/fotoffice/lib/bandeja/ventas/mis-ventas.ts`, `apps/fotoffice/app/(shell)/bandeja/mis-ventas/page.tsx`
- Test: `apps/fotoffice/lib/bandeja/filtros.test.ts`, `apps/fotoffice/lib/bandeja/ventas/mis-ventas.test.ts`

**Interfaces:**
- `FiltrosBandeja.quien` admite `"disponibles"`; `leerFiltros` lo acepta y `hrefBandeja` lo escribe. En `listarChats`: `estado = HUMANO, asignadoUserId = null, motivoPase = "EVENTO"`, orden `ultimoEntranteEn` ascendente (el que más espera primero).
- `export async function contarDisponibles(workspaceId: string): Promise<number>` en `lecturas.ts`; se muestra junto al filtro «Disponibles» y en el menú de la Bandeja.
- La fila disponible muestra `resumen` (o el último texto) y «Espera hace <tiempo>», con botón **Tomar** que llama a `tomarAction`.
- `export type FilaVentas = { userId: number; nombre: string; tomadas: number; liberadas: number; senadas: number; vendidoMinor: number; comisionMinor: number }`.
- `export function resumirVentas(entrada: { tomas: { userId: number; fecha: Date }[]; liberaciones: { userId: number; fecha: Date }[]; pedidos: { vendedorUserId: number; totalMinor: number; primerCobro: Date | null; cancelado: boolean }[]; pct: number; desde: Date; hasta: Date; nombres: Map<number, string> }): FilaVentas[]` — puro. «tomadas» y «liberadas» salen de los SISTEMA «… tomó la consulta» / «Volvió a Disponibles: …» con `autorUserId`/nombre que se registren (el implementador decide si guarda `autorUserId` en esos SISTEMA para no parsear texto; recomendado). «señadas» y comisión: pedidos no cancelados con `primerCobro` en el mes.
- Página `/bandeja/mis-ventas?mes=AAAA-MM`: la persona ve su fila; WORKSPACE_OWNER/ADMIN ve todas (incluido quien no tiene cuenta). Enlace «Mis ventas» en el encabezado de la Bandeja.

- [ ] **Step 1: Pruebas**: `leerFiltros({ quien: "disponibles" })` → `quien: "disponibles"` y `hrefBandeja` lo conserva; `resumirVentas` con dos personas y un pedido cancelado → la cancelada no suma; comisión = 10 % del total.
- [ ] **Step 2:** FAIL. **Step 3:** implementar. **Step 4:** PASS.
- [ ] **Step 5:** commit «Pestaña Disponibles y pantalla Mis ventas en la Bandeja».

### Task 8: Verificación final

- [ ] Correr `./node_modules/.bin/vitest run lib/bandeja lib/cuentas lib/presupuestos lib/pedidos lib/comisiones` desde `apps/fotoffice`: todo PASS.
- [ ] `./node_modules/.bin/eslint` sobre los archivos tocados: sin errores.
- [ ] Abrir el PR (CI compila). La migración se aplica a mano en la base de FOTOFFICE antes del deploy; el ajuste queda en `RESPONSABLE` hasta que Daniel pida encenderlo en DNX Estudio.
