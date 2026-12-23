# «Mi día», etapa 1: plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que cada persona de DNX Estudio vea en «Mi día» sus tareas atrasadas, de hoy y de la semana, con estas fuentes:
- tareas modelo ancladas a la fecha del evento;
- cuotas por cobrar;
- tareas fijas semanales.

Además, que reciba un resumen por Telegram al empezar su horario.

**Architecture:**
- Las tareas modelo de circuito suman un **ancla** (ETAPA, EVENTO, AL_CREAR, HECHO, SI_NO_HECHO o ANUAL) y un **rol** responsable.
- Una tarea programada que corre cada 15 minutos (`/api/cron/mi-dia`) hace dos cosas:
  - **crea o reubica** las tareas ancladas, en forma idempotente por `origenKey` único;
  - **manda el resumen de Telegram** a quien acaba de empezar su horario.
- Las cuotas no se copian como tareas: «Mi día» las lee del plan del pedido.
- Todo queda detrás de `FotofficeMiDiaAjustes.encendido`, apagado por omisión.

**Tech Stack:** Next.js (versión con cambios: leer `node_modules/next/dist/docs/` antes de tocar rutas, acciones o páginas), Prisma, PostgreSQL (Neon), vitest, Bot API de Telegram.

**Spec:** `apps/fotoffice/docs/superpowers/specs/2026-12-22-mi-dia-equipo-agentes-design.md` (etapa 1, «Arranque», «Tareas fijas que se repiten», «Decisiones de Claude al revisar»).

## Global Constraints

- **Dónde se trabaja.** Worktree `/Users/danielcuart/Desktop/PROGRAMACIONES/dnx-bandeja-ventas`, rama `docs/fotoffice-mi-dia`, app `apps/fotoffice`, esquema en `packages/db/prisma/schema.prisma`.
- **Esquema compartido por cinco bases.** No hay enums nuevos: los conjuntos cerrados son `TEXT` con `CHECK` en el SQL. Las columnas nuevas son opcionales o tienen valor por omisión, y el SQL es idempotente (`IF NOT EXISTS`).
- **Migración.** Va en `packages/db/prisma/migrations/20270405090000_fotoffice_mi_dia/migration.sql`. Se aplica **a mano en producción antes del deploy** y se registra con `prisma migrate resolve`. Ninguna tarea la aplica.
- **Interruptor.** «Mi día» está apagado por omisión (`FotofficeMiDiaAjustes.encendido = false`). Apagado, el inicio, los circuitos y Proyectos se comportan exactamente como hoy.
- **Idioma.** Todo texto de pantalla y de Telegram va en español rioplatense, sin jerga. El dinero se escribe `$250.000`, con punto de miles y sin decimales.
- **Hora.** Todas las fechas y horas en Argentina (`America/Argentina/Buenos_Aires`). Usar `lib/equipo/fechas.ts`: `hoyArgentina`, `sumarDias`, `diaDeSemana` (lunes = 0), `diaYMinuto`.
- **Mensajes a clientes.** Nada se le manda a un cliente: esta etapa solo avisa al equipo.
- **Funciones puras sin `server-only`.** Las funciones puras que usa un componente cliente van en archivos sin `import "server-only"`, porque el CI no corre `next build`.
- **Pruebas y control de tipos.** Correr las pruebas de cada archivo con `pnpm --filter fotoffice exec vitest run <ruta>`. El control de tipos se corre con `NODE_OPTIONS=--max-old-space-size=8192 pnpm --filter fotoffice typecheck` y solo cuenta si imprime 0 errores: si muere por memoria, devuelve éxito igual. Antes, regenerar el cliente con `pnpm --filter @repo/db exec prisma generate`. **No correr `next build` completo** (lo hace el control final).
- **Commits.** En español, terminando con `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **El mismo evento con foto y video contratados.** Una tarea con `claveCompartida` aparece una sola vez por pedido, aunque haya dos trabajos.
2. **La fecha del evento cambia.** Las tareas EVENTO abiertas se mueven a la fecha nueva; las hechas no se tocan.
3. **Trabajos vendidos antes del encendido.** No nace ninguna tarea con vencimiento anterior a hoy.
4. **Cuotas vencidas antes del encendido.** No aparecen en «Mi día» de nadie: solo en «Cuotas para revisar» de quien administra.
5. **La tarea programada corre dos veces en el mismo minuto,** o se cae a la mitad: no se duplican tareas ni resúmenes.

---

## Mapa de archivos

| Archivo | Responsabilidad |
|---|---|
| `packages/db/prisma/schema.prisma` + migración `20270405090000_fotoffice_mi_dia` | columnas y tablas nuevas |
| `apps/fotoffice/lib/mi-dia/plazos.ts` (puro) | fechas de vencimiento por ancla, claves de origen, regla del arranque, tarea semanal |
| `apps/fotoffice/lib/mi-dia/roles.ts` (puro) | de rol a persona |
| `apps/fotoffice/lib/mi-dia/sincronizar.ts` (servidor) | crea y reubica tareas ancladas y fijas |
| `apps/fotoffice/lib/mi-dia/vista.ts` (puro) | agrupa los pendientes, arma el texto de cuota y el del resumen |
| `apps/fotoffice/lib/mi-dia/datos.ts` (servidor) | carga «Mi día» de una persona |
| `apps/fotoffice/lib/mi-dia/ajustes.ts` (servidor) | lee y guarda el interruptor, los roles y las tareas fijas |
| `apps/fotoffice/lib/mi-dia/telegram.ts` (servidor) | vínculo de cada persona y envío del resumen |
| `apps/fotoffice/lib/mi-dia/resumen.ts` (puro) | decide si a una persona le toca el resumen ahora |
| `apps/fotoffice/app/api/cron/mi-dia/route.ts` | tarea programada cada 15 minutos |
| `apps/fotoffice/app/(shell)/mi-dia/*` | la pantalla y sus acciones |
| `apps/fotoffice/app/(shell)/equipo/mi-dia/*` | configuración: interruptor, roles y tareas fijas |
| `apps/fotoffice/lib/circuitos/recorridos.ts` | `crearTareasDeEtapa` solo toma las de ancla ETAPA |
| `apps/fotoffice/lib/circuitos/configuracion.ts` + su pantalla | editar ancla, rol y clave en las tareas modelo |
| `apps/fotoffice/lib/agentes/webhook-agentes.ts` | `/start <código>` también vincula a una persona |

---

### Task 1: Esquema y migración

**Files:**
- Modify: `packages/db/prisma/schema.prisma`
- Create: `packages/db/prisma/migrations/20270405090000_fotoffice_mi_dia/migration.sql`

**Interfaces:**
- Produces:
  - **`FotofficeStageTaskTemplate`** suma:
    - `ancla String @default("ETAPA")`;
    - `hecho String?`;
    - `rol String?`;
    - `rolUserId Int?`;
    - `rolParticipanteId String?`;
    - `claveCompartida String?`.
  - **`FotofficeTask`** suma:
    - `templateId String?`;
    - `origenKey String?`;
    - `rol String?`;
    - `noAplicaAt DateTime?`;
    - `noAplicaByUserId Int?`.
  - **`FotofficePuntoRecepcion`** suma `horaDesdeSabado Int?` y `horaHastaSabado Int?`.
  - Modelos nuevos:
    - `FotofficeMiDiaAjustes`: `workspaceId @unique`, `encendido Boolean @default(false)`, `encendidoDesde DateTime? @db.Date`, `respaldoUserId Int?`, `updatedAt`.
    - `FotofficeRolEquipo`: `id`, `workspaceId`, `rol`, `userId Int`, `updatedAt`, con `@@unique([workspaceId, rol])`.
    - `FotofficeTareaFija`: `id`, `workspaceId`, `title`, `diaSemana Int` (lunes = 0), `horaMin Int`, `desde DateTime @db.Date`, `rol String?`, `rolUserId Int?`, `activa Boolean @default(true)`, `createdAt`, `updatedAt`.
    - `FotofficeTelegramPersona`: `id`, `workspaceId`, `userId Int`, `chatId String?`, `chatNombre String?`, `linkCode String? @unique`, `linkCodeExpiresAt DateTime?`, `linkedAt DateTime?`, `updatedAt`, con `@@unique([workspaceId, userId])`.
    - `FotofficeMiDiaResumen`: `id`, `workspaceId`, `userId Int`, `fecha DateTime @db.Date`, `sentAt DateTime @default(now())`, con `@@unique([workspaceId, userId, fecha])`.
  - Ninguna tabla nueva tiene FK a usuarios, igual que el resto de las cuentas del equipo. Sí tienen relación con `Workspace`, con `onDelete: Cascade`.

- [ ] **Step 1: Escribir los modelos en `schema.prisma`.** Cada columna nueva lleva un comentario `///` en español con su significado y sus valores posibles.
- [ ] **Step 2: Escribir `migration.sql`** con el mismo encabezado que `20270404090000_fotoffice_bandeja_ventas_eventos` (dice que no se aplica desde el código), `ADD COLUMN IF NOT EXISTS` y `CREATE TABLE IF NOT EXISTS`. Además:
  - **CHECK** (agregados con `DO $$ … IF NOT EXISTS (SELECT 1 FROM pg_constraint …)`):
    - `ancla IN ('ETAPA','EVENTO','AL_CREAR','HECHO','SI_NO_HECHO','ANUAL')`;
    - `rol IS NULL OR rol IN ('VENDEDORA','POSTVENTA','ESTUDIO','PUNTO','PERSONA','PARTICIPANTE')`, tanto en las tareas modelo como en las tareas y en `FotofficeTareaFija`;
    - en `FotofficeRolEquipo`: `rol IN ('POSTVENTA','ESTUDIO')`;
    - `diaSemana BETWEEN 0 AND 6`;
    - `horaMin BETWEEN 0 AND 1439`.
  - **Índices:**
    - índice único parcial `FotofficeTask_workspaceId_origenKey_key` sobre `("workspaceId","origenKey") WHERE "origenKey" IS NOT NULL`;
    - índice `FotofficeTask_workspaceId_templateId_idx`.
- [ ] **Step 3: Regenerar el cliente y validar.** Run: `pnpm --filter @repo/db exec prisma generate && pnpm --filter @repo/db exec prisma validate`. Expected: `The schema … is valid`.
- [ ] **Step 4: Probar el SQL en una rama de Neon descartable.** Usar `mcp__plugin_neon_neon__create_branch` sobre el proyecto `divine-hall-10689679`, rama madre `br-old-rain-adwthzng`. Correr el SQL **dos veces** (las dos sin error) y después borrar la rama.
- [ ] **Step 5: Commit.** `git commit -m "Agregar las tablas y columnas de «Mi día» (sin aplicar)"`

---

### Task 2: Plazos por ancla (puro)

**Files:**
- Create: `apps/fotoffice/lib/mi-dia/plazos.ts`
- Test: `apps/fotoffice/lib/mi-dia/plazos.test.ts`

**Interfaces:**
- Produces:
  - `type Ancla = "ETAPA" | "EVENTO" | "AL_CREAR" | "HECHO" | "SI_NO_HECHO" | "ANUAL"`.
  - `fechaAnclada(m: { ancla: Ancla; days: number }, c: { eventDate: string | null; creadoEn: string; hechoEn: string | null; hoy: string }): { fecha: string; anio?: number } | null` (todas las fechas `YYYY-MM-DD`):
    - **ETAPA**: devuelve `null`, porque esas las sigue creando `crearTareasDeEtapa`;
    - **EVENTO**: `eventDate + days`, o `null` sin fecha de evento;
    - **AL_CREAR**: `creadoEn + days`;
    - **HECHO**: `hechoEn + days`, o `null` si el hecho todavía no ocurrió;
    - **SI_NO_HECHO**: `eventDate + days` solo si `hechoEn === null` **y** `hoy >= eventDate + days`; si no, `null`;
    - **ANUAL**: la próxima ocurrencia de mes y día de `eventDate`, con año > año del evento, siempre que caiga entre `hoy` y `hoy + 7` (ambos incluidos). Si no, `null`. El 29/02 se toma como 28/02 en los años que no son bisiestos.
  - `origenKey(p: { templateId: string; journeyId: string; claveCompartida: string | null; pedidoId: string | null; anio?: number }): string`:
    - con clave compartida: `clave:<pedidoId ?? journeyId>:<claveCompartida>`;
    - sin clave: `tpl:<templateId>:<journeyId>`;
    - si viene `anio`, se agrega `:<anio>` al final.
  - `debeCrearse(p: { fecha: string; hoy: string; recorridoCreadoEn: string; encendidoDesde: string }): boolean`: si el recorrido se creó antes de `encendidoDesde`, solo crea cuando `fecha >= hoy`. Si se creó después, crea siempre.
  - `ocurrenciaSemanal(t: { diaSemana: number; horaMin: number; desde: string }, ahora: Date): { fecha: string; origenKey: (id: string) => string } | null`: devuelve la ocurrencia de **hoy** si hoy es `diaSemana`, `hoy >= desde` y ya pasó `horaMin`. La clave es `fija:<id>:<fecha>`.

- [ ] **Step 1: Escribir las pruebas que fallan.**

```ts
expect(fechaAnclada({ ancla: "EVENTO", days: -7 }, { eventDate: "2027-03-20", creadoEn: "2026-12-01", hechoEn: null, hoy: "2026-12-22" })).toEqual({ fecha: "2027-03-13" });
expect(fechaAnclada({ ancla: "EVENTO", days: -7 }, { eventDate: null, creadoEn: "2026-12-01", hechoEn: null, hoy: "2026-12-22" })).toBeNull();
expect(fechaAnclada({ ancla: "ETAPA", days: 3 }, { eventDate: "2027-03-20", creadoEn: "2026-12-01", hechoEn: null, hoy: "2026-12-22" })).toBeNull();
expect(fechaAnclada({ ancla: "HECHO", days: 3 }, { eventDate: null, creadoEn: "2026-12-01", hechoEn: "2027-01-10", hoy: "2027-01-10" })).toEqual({ fecha: "2027-01-13" });
expect(fechaAnclada({ ancla: "SI_NO_HECHO", days: 12 }, { eventDate: "2027-01-01", creadoEn: "2026-12-01", hechoEn: null, hoy: "2027-01-13" })).toEqual({ fecha: "2027-01-13" });
expect(fechaAnclada({ ancla: "SI_NO_HECHO", days: 12 }, { eventDate: "2027-01-01", creadoEn: "2026-12-01", hechoEn: "2027-01-05", hoy: "2027-01-13" })).toBeNull();
expect(fechaAnclada({ ancla: "ANUAL", days: 0 }, { eventDate: "2025-11-21", creadoEn: "2025-08-01", hechoEn: null, hoy: "2026-11-15" })).toEqual({ fecha: "2026-11-21", anio: 2026 });
expect(fechaAnclada({ ancla: "ANUAL", days: 0 }, { eventDate: "2025-11-21", creadoEn: "2025-08-01", hechoEn: null, hoy: "2026-11-10" })).toBeNull();
expect(fechaAnclada({ ancla: "ANUAL", days: 0 }, { eventDate: "2024-02-29", creadoEn: "2024-01-01", hechoEn: null, hoy: "2027-02-25" })).toEqual({ fecha: "2027-02-28", anio: 2027 });
expect(origenKey({ templateId: "t1", journeyId: "j1", claveCompartida: "pre-evento:confirmar-horarios", pedidoId: "p1" })).toBe("clave:p1:pre-evento:confirmar-horarios");
expect(origenKey({ templateId: "t1", journeyId: "j1", claveCompartida: null, pedidoId: "p1", anio: 2027 })).toBe("tpl:t1:j1:2027");
expect(debeCrearse({ fecha: "2026-12-20", hoy: "2026-12-22", recorridoCreadoEn: "2026-11-01", encendidoDesde: "2026-12-22" })).toBe(false);
expect(debeCrearse({ fecha: "2026-12-20", hoy: "2026-12-22", recorridoCreadoEn: "2026-12-22", encendidoDesde: "2026-12-22" })).toBe(true);
// Viernes 08/01/2027, 15:00 en Argentina = 18:00 UTC.
const eve = { diaSemana: 4, horaMin: 900, desde: "2027-01-08" };
expect(ocurrenciaSemanal(eve, new Date("2027-01-08T17:59:00Z"))).toBeNull();
expect(ocurrenciaSemanal(eve, new Date("2027-01-08T18:00:00Z"))?.fecha).toBe("2027-01-08");
expect(ocurrenciaSemanal(eve, new Date("2027-01-01T18:30:00Z"))).toBeNull(); // antes de «desde»
expect(ocurrenciaSemanal(eve, new Date("2027-01-15T18:30:00Z"))?.origenKey("f1")).toBe("fija:f1:2027-01-15");
```

- [ ] **Step 2: Correrlas.** Run: `pnpm --filter fotoffice exec vitest run lib/mi-dia/plazos.test.ts`. Expected: FAIL, porque el módulo no existe.
- [ ] **Step 3: Implementar `plazos.ts`** con `sumarDias`, `diaDeSemana` y `diaYMinuto` de `lib/equipo/fechas.ts`. Sin `server-only`.
- [ ] **Step 4: Volver a correrlas.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Calcular los plazos de las tareas de «Mi día» según su ancla"`

---

### Task 3: De rol a persona (puro)

**Files:**
- Create: `apps/fotoffice/lib/mi-dia/roles.ts`
- Test: `apps/fotoffice/lib/mi-dia/roles.test.ts`

**Interfaces:**
- Produces:
  - `type Rol = "VENDEDORA" | "POSTVENTA" | "ESTUDIO" | "PUNTO" | "PERSONA" | "PARTICIPANTE"`.
  - `responsableDe(rol: Rol | null, d: { vendedorUserId: number | null; rolesEquipo: ReadonlyMap<"POSTVENTA" | "ESTUDIO", number>; puntoResponsableUserId: number | null; rolUserId: number | null; rolParticipanteId: string | null; participantes: readonly { userId: number | null; roleId: string | null }[]; duenoDelRecorrido: number | null; respaldoUserId: number | null }): number | null`.
    - Cada rol devuelve:
      - **null**: el dueño del recorrido (lo mismo que hoy);
      - **VENDEDORA**: `vendedorUserId`;
      - **POSTVENTA y ESTUDIO**: la persona de ese rol en `rolesEquipo`;
      - **PUNTO**: `puntoResponsableUserId`;
      - **PERSONA**: `rolUserId`;
      - **PARTICIPANTE**: el primer participante con `roleId === rolParticipanteId` y `userId` no nulo.
    - Si el rol no da a nadie, se usa `respaldoUserId`, después `duenoDelRecorrido` y, si tampoco hay, `null`.
  - `responsableDeCuota(d: { puntoResponsableUserId: number | null; postventaUserId: number | null; respaldoUserId: number | null }): number | null`: si el pedido tiene un punto de recepción con responsable, la cuota es de esa persona (Lavalle → Eve). Si no, de postventa y, a falta de postventa, del respaldo.

- [ ] **Step 1: Escribir las pruebas que fallan.** Casos:
  - un PARTICIPANTE con un fotógrafo que tiene usuario → ese usuario;
  - un PARTICIPANTE con un fotógrafo externo sin usuario → `respaldoUserId`;
  - POSTVENTA sin nadie asignado → `respaldoUserId`;
  - `responsableDeCuota({ puntoResponsableUserId: 1123, postventaUserId: 997, respaldoUserId: 2 })` → `1123`;
  - `responsableDeCuota({ puntoResponsableUserId: null, postventaUserId: 997, respaldoUserId: 2 })` → `997`.
- [ ] **Step 2: Correrlas.** Run: `pnpm --filter fotoffice exec vitest run lib/mi-dia/roles.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implementar** (sin `server-only`).
- [ ] **Step 4: Volver a correrlas.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Resolver quién hace cada tarea de «Mi día» según su rol"`

---

### Task 4: Sincronizar las tareas ancladas y fijas

**Files:**
- Create: `apps/fotoffice/lib/mi-dia/sincronizar.ts`
- Test: `apps/fotoffice/lib/mi-dia/sincronizar.test.ts` (con la base en memoria, como `lib/circuitos/base-en-memoria.ts`, o con un `prisma` simulado, siguiendo `lib/circuitos/tareas.test.ts`)
- Modify: `apps/fotoffice/lib/circuitos/recorridos.ts` (`crearTareasDeEtapa`)

**Interfaces:**
- Consumes: `fechaAnclada`, `origenKey`, `debeCrearse`, `ocurrenciaSemanal` (Task 2); `responsableDe` (Task 3).
- Produces: `sincronizarTareas(workspaceId: string, ahora: Date): Promise<{ creadas: number; movidas: number }>`.

Qué hace:
1. **Lee los ajustes.** Si `encendido` es falso o no hay `encendidoDesde`, devuelve `{0, 0}`.
2. **Elige los recorridos.** Toma los recorridos `kind = 'TRABAJO'`, `subjectType = 'PROYECTO'`, de circuitos con al menos una tarea modelo con `ancla <> 'ETAPA'`, que estén abiertos o cerrados hace menos de 400 días. Para las tareas modelo ANUAL se toman además los recorridos cerrados de cualquier fecha, porque los aniversarios van para todos los eventos con fecha cargada. La consulta se limita a los que cumplen años entre hoy y hoy + 7, filtrando por mes y día de `eventDate`. Saltea los proyectos suspendidos y los que tienen `revisarDesde`.
3. **Junta los datos de cada uno:**
   - `eventDate` del proyecto;
   - `createdAt` del recorrido;
   - el pedido, con `vendedorUserId` y `puntoRecepcionId` (de ahí el responsable del punto);
   - los participantes;
   - los hechos (`FotofficeProcessedEvent.createdAt` por `event`).
4. **Calcula y crea.** Con eso calcula `fechaAnclada`; si `debeCrearse`, crea con `createMany({ skipDuplicates: true })`. La tarea lleva:
   - `origenKey`, `templateId`, `rol`;
   - `stageId` = la etapa de la tarea modelo;
   - `dueAt` = las 23:59:59.999 de Argentina de esa fecha;
   - `assigneeUserId` = `responsableDe(...)`;
   - `required`;
   - `createdByUserId` null.
5. **Reubica las tareas EVENTO.** Las que siguen abiertas y tienen `templateId`, y cuya fecha recalculada no coincide con su `dueAt`, se actualizan. Las hechas o marcadas «No aplica» no se tocan.
6. **Crea las tareas fijas.** Para cada `FotofficeTareaFija` activa con `ocurrenciaSemanal` no nula, crea una tarea con:
   - `subjectType = 'EQUIPO'`, `subjectId = <id de la tarea fija>`, `journeyId` null;
   - `origenKey` = `fija:<id>:<fecha>`;
   - `dueAt` = las 23:59:59.999 de esa fecha;
   - el responsable por rol, sin recorrido.
7. **Cambia `crearTareasDeEtapa`:** el `findMany` de tareas modelo suma `where: { ancla: "ETAPA" }`.

- [ ] **Step 1: Escribir las pruebas que fallan.**
  - XV con fecha 20/03/2027, foto y video del mismo pedido, tarea con `claveCompartida = "pre-evento:confirmar-horarios"` en los dos circuitos → **una** sola tarea.
  - Correr `sincronizarTareas` dos veces → la segunda devuelve `creadas: 0`.
  - El evento pasa del 20/03 al 27/03 → la tarea E−7 abierta queda para el 20/03 y `movidas: 1`; la tarea E−30, ya hecha, no cambia.
  - Recorrido creado el 01/11/2026, encendido el 22/12/2026, tarea E−60 de un evento del 10/02/2027 (vencía el 12/12) → no se crea.
  - Tarea fija viernes 15:00 desde el 08/01/2027 → a las 15:00 de ese día se crea una vez; correrlo otra vez a las 15:15 no crea otra; el viernes siguiente se crea otra, aunque la anterior siga abierta.
  - Con el interruptor apagado → `{ creadas: 0, movidas: 0 }` y ninguna escritura.
- [ ] **Step 2: Correrlas.** Run: `pnpm --filter fotoffice exec vitest run lib/mi-dia/sincronizar.test.ts lib/circuitos`. Expected: las nuevas FALLAN y las de `lib/circuitos` siguen pasando.
- [ ] **Step 3: Implementar `sincronizar.ts` y el filtro de `crearTareasDeEtapa`.** Cada recorrido va en su propia transacción y uno que falla no frena a los demás. El registro de errores solo guarda códigos, sin nombres.
- [ ] **Step 4: Volver a correrlas.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Crear y reubicar solas las tareas ancladas a la fecha del evento y las tareas fijas"`

---

### Task 5: Los datos de «Mi día»

**Files:**
- Create: `apps/fotoffice/lib/mi-dia/vista.ts` (puro) y `apps/fotoffice/lib/mi-dia/datos.ts` (servidor)
- Test: `apps/fotoffice/lib/mi-dia/vista.test.ts`

**Interfaces:**
- Produces:
  - `type ItemMiDia = { tipo: "TAREA" | "CUOTA"; id: string; titulo: string; detalle: string | null; vence: string /* YYYY-MM-DD */; enlace: string | null; obligatoria: boolean; puedeNoAplica: boolean }`.
  - `agrupar(items: readonly ItemMiDia[], hoy: string): { atrasadas: ItemMiDia[]; hoy: ItemMiDia[]; semana: ItemMiDia[] }`. Hoy significa `vence === hoy`; semana va hasta `hoy + 7`; cada grupo se ordena por `vence` y después por `titulo`.
  - `textoCuota(c: { numero: number; total: number; cliente: string; saldo: number; vence: string; hoy: string }): string`:
    - vence hoy: `"Cuota 2 de 3 de Martina, $250.000, vence hoy"`;
    - venció: `"Cuota 2 de 3 de Martina, $250.000, venció el 18/12"`;
    - vence más adelante: `"Cuota 2 de 3 de Martina, $250.000, vence el 30/12"`.
  - `type MiDia = { encendido: boolean; nombre: string; grupos: ReturnType<typeof agrupar>; hechasHoy: number; totalHoy: number; disponibles: number; ventasMes: { cantidad: number; comisionArs: number } | null; cuotasParaRevisar: { cantidad: number } | null; telegramConectado: boolean }`.
  - `cargarMiDia(ctx: { workspaceId: string; userId: number; esAdmin: boolean }, ahora: Date): Promise<MiDia>`.

Fuentes de `cargarMiDia`:
- **Tareas abiertas** (`doneAt` y `noAplicaAt` nulos) asignadas a la persona, con `dueAt` hasta hoy + 7. Entran también las de recorridos cerrados y las que no tienen recorrido. Las de proyectos suspendidos no entran (reusar `suspendidosEntre`).
- **Cuotas** con saldo, de pedidos no cancelados, con `dueDate` entre `encendidoDesde` y hoy + 7, cuyo `responsableDeCuota` es esta persona. Usar `planesDe` y `resumenDePlan` como `lib/pedidos/informes-datos.ts`.
- **Disponibles**: `contarDisponibles(workspaceId)`.
- **Ventas del mes**: pedidos con `vendedorUserId` igual a la persona, creados en el mes de Argentina; la comisión es `totalArs × comisionVentaEventoPct / 100`, redondeada a pesos.
- **Cuotas para revisar**: solo si `esAdmin`. Cuenta las cuotas con saldo cuyo `dueDate` es anterior a `encendidoDesde`.
- **Hechas hoy** y **total de hoy**: las tareas de la persona con `doneAt` hoy, más las que vencen hoy.

- [ ] **Step 1: Escribir las pruebas que fallan** de `agrupar` y `textoCuota`, con los tres textos de arriba (hoy = `"2026-12-22"`) y la separación correcta entre atrasadas, hoy y semana para `"2026-12-21"`, `"2026-12-22"`, `"2026-12-29"` y `"2026-12-30"`. El último queda afuera.
- [ ] **Step 2: Correrlas.** Run: `pnpm --filter fotoffice exec vitest run lib/mi-dia/vista.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implementar `vista.ts`** (puro) y **`datos.ts`** (con `import "server-only"`).
- [ ] **Step 4: Volver a correrlas.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "Juntar lo que tiene que hacer hoy cada persona: tareas y cuotas"`

---

### Task 6: La pantalla «Mi día»

**Files:**
- Create: `apps/fotoffice/app/(shell)/mi-dia/page.tsx`, `apps/fotoffice/app/(shell)/mi-dia/MiDiaCliente.tsx`, `apps/fotoffice/app/(shell)/mi-dia/acciones.ts`
- Modify: el menú lateral (buscar dónde está «Instructivos» en la navegación de `(shell)`) y `apps/fotoffice/app/(shell)/dashboard/page.tsx`

**Interfaces:**
- Consumes: `cargarMiDia` (Task 5); `generarEnlaceTelegram` (Task 8). Mientras la Task 8 no exista, el botón no aparece.
- Produces: acciones de servidor:
  - `tildarDesdeMiDia(id: string, hecha: boolean)`;
  - `noAplicaDesdeMiDia(id: string)`.

  Las dos verifican que la tarea sea de la persona o que quien la toca sea dueño o administrador, y después revalidan `/mi-dia`.

Pantalla (tomar los bocetos del artifact «Mi día — FOTOFFICE»):
- **Encabezado:** «Buen día, Sabi» y «Hecho hoy: 4 de 11».
- **Secciones:**
  - **Atrasadas**, en rojo suave;
  - **Para hacer hoy**;
  - **Lo nuevo**: «Hay 3 consultas disponibles», con enlace a la Bandeja, y solo si hay;
  - **Cuotas para revisar** (solo administración): «Hay 196 cuotas vencidas antes de encender Mi día para revisar», con enlace a Pedidos → Informes.
- **Columna lateral:** «Esta semana» y «Mis ventas de diciembre: 2 · comisión $85.000».
- **Cada fila:** casilla para tildar, título, detalle, fecha y un menú «No aplica».
- **Mensajes vacíos:**
  - sin nada para hoy: «Nada pendiente para hoy.»;
  - apagado: la página redirige a `/dashboard`.
- **Inicio:** con «Mi día» encendido, una persona `STAFF` que entra a `/dashboard` va a `/mi-dia`. Los dueños y administradores ven en el inicio un enlace «Ver mi día».

- [ ] **Step 1: Leer en `node_modules/next/dist/docs/`** cómo se hacen en esta versión las acciones de servidor, `redirect` y `revalidatePath`.
- [ ] **Step 2: Implementar la página, el componente cliente y las acciones.** El componente cliente solo importa `vista.ts` y tipos, nunca `datos.ts`.
- [ ] **Step 3: Revisar los tipos.** Run: `NODE_OPTIONS=--max-old-space-size=8192 pnpm --filter fotoffice typecheck`. Expected: 0 errores.
- [ ] **Step 4: Verificar en el navegador.** Con el servidor de desarrollo (`.claude/launch.json` sin credenciales), la sesión de Daniel y el interruptor prendido **solo en la base local o en una rama de Neon**, la pantalla carga, tildar funciona y «No aplica» saca la fila.
- [ ] **Step 5: Commit.** `git commit -m "Pantalla «Mi día» para cada persona del equipo"`

---

### Task 7: Configuración: interruptor, roles y tareas fijas

**Files:**
- Create: `apps/fotoffice/lib/mi-dia/ajustes.ts`, `apps/fotoffice/app/(shell)/equipo/mi-dia/page.tsx` (más su componente cliente y sus acciones)
- Test: `apps/fotoffice/lib/mi-dia/ajustes.test.ts`

**Interfaces:**
- Produces:
  - `leerAjustesMiDia(workspaceId): Promise<{ encendido: boolean; encendidoDesde: string | null; respaldoUserId: number | null; roles: { POSTVENTA: number | null; ESTUDIO: number | null } }>`.
  - `guardarAjustesMiDia(ctx, datos)`: al prenderlo por primera vez, fija `encendidoDesde = hoyArgentina()`. Apagarlo y volver a prenderlo **no** cambia esa fecha.
  - `cambiarRol(ctx, rol, userId)`: cambia la persona del rol y pasa a la nueva todas las tareas abiertas con ese `rol` que tenía la anterior.
  - `guardarTareaFija(ctx, { id?, title, diaSemana, horaMin, desde, rol, rolUserId, activa })` y `listarTareasFijas(workspaceId)`.
  - El título lleva entre 1 y 200 caracteres; `diaSemana` va de 0 a 6; `horaMin` de 0 a 1439; `desde` es una fecha válida. Los errores se muestran en español.
- Acceso: el mismo de Equipo (`requireEquipo`: dueño o administrador).

- [ ] **Step 1: Escribir las pruebas que fallan:**
  - prender, apagar y volver a prender mantiene el `encendidoDesde` original;
  - `cambiarRol("POSTVENTA", 1123)` mueve las tareas abiertas con rol POSTVENTA de 997 a 1123 y deja las hechas;
  - una tarea fija con `horaMin = 1440` se rechaza con «La hora no es válida.».
- [ ] **Step 2: Correrlas.** Run: `pnpm --filter fotoffice exec vitest run lib/mi-dia/ajustes.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implementar `ajustes.ts` y la pantalla** Equipo → «Mi día»:
  - interruptor;
  - «Si nadie tiene asignada una tarea, va a: …»;
  - «Postventa: …» y «Estudio: …»;
  - lista de tareas fijas con alta, edición y pausa.
- [ ] **Step 4: Volver a correr las pruebas y revisar los tipos.** Expected: PASS y 0 errores.
- [ ] **Step 5: Commit.** `git commit -m "Configurar «Mi día»: interruptor, postventa, respaldo y tareas fijas"`

---

### Task 8: Telegram por persona y resumen al empezar el horario

**Files:**
- Create: `apps/fotoffice/lib/mi-dia/resumen.ts` (puro), `apps/fotoffice/lib/mi-dia/telegram.ts` (servidor), `apps/fotoffice/app/api/cron/mi-dia/route.ts`
- Modify: `apps/fotoffice/lib/agentes/webhook-agentes.ts`, `apps/fotoffice/vercel.json`
- Test: `apps/fotoffice/lib/mi-dia/resumen.test.ts`, `apps/fotoffice/lib/agentes/webhook-agentes.test.ts`

**Interfaces:**
- Consumes: `horarioDelDia`, `fichaActivaDe` y los cambios puntuales (`lib/equipo`); `cargarMiDia` (Task 5); `sincronizarTareas` (Task 4); `mandarMensaje` y `tokenAgentes` (bot de agentes, variable `TELEGRAM_AGENTES_BOT_TOKEN`); `codigoDeVinculo` (`lib/telegram/webhook.ts`).
- Produces:
  - `leTocaResumen(h: { trabaja: boolean; inicioMin: number | null; finMin: number | null }, minutoAhora: number, yaEnviadoHoy: boolean): boolean`. Es verdadero si trabaja, `inicioMin <= minutoAhora < finMin` y no se envió todavía.
  - `textoResumen(p: { nombre: string; aprobar: number; tareas: number; atrasadas: number; enlace: string }): string | null`:
    - `"Buen día Sabi: hoy tenés 3 para aprobar y 6 tareas, 2 atrasadas.\n<enlace>"`;
    - sin nada para aprobar: `"Buen día Cami: hoy tenés 6 tareas, 2 atrasadas.\n<enlace>"`;
    - sin atrasadas: `"Buen día Eve: hoy tenés 1 tarea.\n<enlace>"`;
    - con todo en 0: `null`.

    El nombre y el enlace se escapan como HTML.
  - `generarEnlaceTelegram(workspaceId, userId): Promise<string | null>`: crea un `linkCode` con `codigoDeVinculo()`, válido 30 minutos, y devuelve `https://t.me/<botUsername>?start=<código>`. Devuelve `null` si no hay canal de agentes.
  - `vincularPersona(update: { chatId; chatPrivado; codigo; chatNombre }, ahora): Promise<boolean>`: vincula si el código está vigente y el chat es privado, y le contesta «Listo, vas a recibir acá tu resumen de cada día.».
  - `enviarResumenes(workspaceId, ahora): Promise<{ enviados: number; fallidos: number }>`. Primero reserva la fila de `FotofficeMiDiaResumen` (el único frena una corrida doble) y si el envío falla la borra.
- Webhook: en `procesarUpdateAgentes`, con un `START`, primero se intenta `vincularPersona`. Si no corresponde, se sigue con el vínculo del canal de agentes, como hoy.
- Cron: `"/api/cron/mi-dia"` con `"*/15 * * * *"` en `vercel.json`. Para cada espacio encendido, primero `sincronizarTareas` y después `enviarResumenes`. Copiar la autorización de `app/api/cron/proyectos-resumen/route.ts`. Devuelve solo contadores.

- [ ] **Step 1: Escribir las pruebas que fallan:**
  - Cami (14 a 19) a las 13:45 → falso; a las 14:00 → verdadero; a las 14:15 si ya se envió → falso.
  - Sábado libre de Sabi (`trabaja: false`) → falso.
  - Los cuatro textos de `textoResumen`.
  - Un `START` con un código vigente de persona vincula a la persona y **no** toca el canal de agentes.
  - Un `START` con el código del canal sigue vinculando el canal, como antes.
- [ ] **Step 2: Correrlas.** Run: `pnpm --filter fotoffice exec vitest run lib/mi-dia/resumen.test.ts lib/agentes/webhook-agentes.test.ts`. Expected: las nuevas FALLAN.
- [ ] **Step 3: Implementar.** Agregar en «Mi día» el botón «Conectar Telegram» (o «Telegram conectado ✓»).
- [ ] **Step 4: Volver a correr las pruebas y revisar los tipos.** Expected: PASS y 0 errores.
- [ ] **Step 5: Commit.** `git commit -m "Resumen de «Mi día» por Telegram al empezar el horario de cada persona"`

---

### Task 9: Ancla, rol y clave en las tareas modelo; sábado de Lavalle

**Files:**
- Modify: `apps/fotoffice/lib/circuitos/configuracion.ts` (alta y edición de tareas modelo), la pantalla de configuración del circuito que las edita, y el formulario del punto de recepción (buscar dónde se editan `horaDesde` y `horaHasta` de `FotofficePuntoRecepcion`).
- Test: `apps/fotoffice/lib/circuitos/configuracion.test.ts`

**Interfaces:**
- Produces: las tareas modelo aceptan y validan `ancla`, `days` (negativo solo con EVENTO o SI_NO_HECHO), `hecho` (obligatorio con HECHO o SI_NO_HECHO, y debe ser uno de `EVENTOS_DE_CIRCUITO` de `lib/circuitos/constantes.ts`), `rol`, `rolUserId` (obligatorio con PERSONA), `rolParticipanteId` (obligatorio con PARTICIPANTE) y `claveCompartida` (opcional, hasta 80 caracteres, en minúsculas y con `:` o `-`).
- En pantalla:
  - un selector «Cuándo vence»: «Al entrar a la etapa», «Días antes o después del evento», «Al crear el trabajo», «Después de que pase algo», «Si no pasó algo», «Cada año en la fecha del evento»;
  - un selector «Quién la hace»: «Responsable del trabajo», «Quien vendió», «Postventa», «Estudio en turno», «Responsable del punto», «Una persona», «Un participante del trabajo».
- Punto de recepción: «Sábado de … a …», opcional.

- [ ] **Step 1: Escribir las pruebas que fallan:**
  - `days = -7` con ancla ETAPA se rechaza con «Los días antes del evento sólo valen si vence según el evento.»;
  - HECHO sin `hecho` se rechaza;
  - una tarea vieja sin los campos nuevos se lee como ETAPA sin rol.
- [ ] **Step 2: Correrlas.** Expected: FAIL.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Volver a correr las pruebas y revisar los tipos.** Expected: PASS y 0 errores.
- [ ] **Step 5: Commit.** `git commit -m "Elegir en cada tarea modelo cuándo vence y quién la hace"`

---

### Task 10: Control final de la rama

- [ ] **Step 1: Correr todas las pruebas.** Run: `pnpm --filter fotoffice test`. Expected: todo pasa.
- [ ] **Step 2: Revisar los tipos.** Run: `NODE_OPTIONS=--max-old-space-size=8192 pnpm --filter fotoffice typecheck`. Expected: 0 errores.
- [ ] **Step 3: Compilar.** Run: `cd apps/fotoffice && NODE_OPTIONS=--max-old-space-size=8192 pnpm build`. Expected: compila, sin el error «importing a module that depends on server-only».
- [ ] **Step 4: Abrir el PR** «Mi día, etapa 1» contra `main`. La descripción explica que la migración se aplica a mano antes del deploy y que el interruptor queda apagado.

---

### Task 11: Puesta en marcha en DNX Estudio (con Daniel, después del deploy)

Nada de esto se hace sin el visto bueno de Daniel en el chat.

- [ ] **Step 1: Aplicar la migración** en producción (`divine-hall-10689679` / `br-old-rain-adwthzng`) **antes** de fusionar, y registrarla con `migrate resolve`.
- [ ] **Step 2: Datos, hechos desde las pantallas:**
  - la ficha de Eve en Equipo: lunes a viernes de 8 a 19 y sábado de 9 a 14;
  - el sábado de Lavalle 525, de 9 a 14;
  - Postventa = Cami (997);
  - respaldo = Daniel (2).
- [ ] **Step 3: Crear la tarea fija** «Pagarle los saldos a Eve»: viernes (4) a las 15:00, desde el 08/01/2027, rol POSTVENTA.
- [ ] **Step 4: Cargar las tareas modelo del anexo A** (foto de evento, video de evento y sesión) **solo cuando Daniel apruebe el anexo**. Va por la pantalla o por un script revisado por Daniel.
- [ ] **Step 5: Prender «Mi día»**, que fija `encendidoDesde`. Pedirle a Sabi, Cami y Eve que toquen «Conectar Telegram».
- [ ] **Step 6: Verificar en producción** al día siguiente:
  - salió un resumen por persona a su hora;
  - no hay tareas duplicadas;
  - las 196 cuotas viejas no aparecen en «Mi día» de Cami.
