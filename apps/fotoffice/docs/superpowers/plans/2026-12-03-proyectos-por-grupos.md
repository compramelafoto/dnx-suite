# Proyectos por grupos — plan de construcción

> **Para agentes:** ejecutar con superpowers:executing-plans (nativo). Pasos con casillas `- [ ]`.

**Objetivo:** separar Proyectos en Mostrador / Eventos / Diseño y redes, con vista Todos y bandeja «Para revisar», antes de cargar los proyectos de Alboom.

**Arquitectura:** el flujo gana `grupo`; la etapa gana `fase` (sólo de vista) y `retiraEnLocal`; el proyecto gana `revisarDesde`. Un módulo puro nuevo (`lib/proyectos/grupos-puro.ts`) decide grupo y fase de vista. Las reglas de negocio (`faseDeEtapa`, `esEtapaDeEntrega`, candado, aviso de listo) no se tocan.

**Tecnología:** Next.js (App Router, server actions), Prisma, Postgres (Neon), Vitest.

**Diseño:** `docs/superpowers/specs/2026-12-03-proyectos-vista-por-grupos-design.md`

## Restricciones globales

- Todo texto de pantalla en español rioplatense.
- `faseDeEtapa`, `FASES`, `esEtapaDeEntrega` y `destinoParaFase` quedan **idénticos** (son reglas).
- Columnas nuevas nullable o con default: no rompen lecturas existentes. Migración aplicada a mano en las bases que tengan las tablas y registrada en `_prisma_migrations`.
- Un proyecto con `revisarDesde` no aparece en ningún tablero ni cuenta como vencido.
- Ninguna acción de la bandeja avisa al cliente.

## Foco de revisión

1. Un flujo sin `grupo` cargado (columna recién creada) → cae en MOSTRADOR: el tablero de hoy no cambia.
2. Etapa con `fase` inválida para su grupo (p. ej. «CAPTURA» en un flujo de Mostrador) → se ignora y se adivina.
3. Proyecto suspendido + `revisarDesde` → «Sigue pendiente» limpia ambos.
4. Proyecto de Eventos en etapa con `retiraEnLocal` → aparece en Mostrador columna LISTO una sola vez (no duplicado).
5. Lista «Todos» con filtro estado PARA_REVISAR y vencidos=sí → los de la bandeja nunca salen como vencidos.

---

### Tarea 1: Datos nuevos (schema + migración)

**Archivos:** `packages/db/prisma/schema.prisma`; crear `packages/db/prisma/migrations/20270312090000_fotoffice_proyectos_grupos/migration.sql`.

- [ ] `FotofficeCircuit.grupo String @default("MOSTRADOR")` (CHECK MOSTRADOR|EVENTOS|DISENO).
- [ ] `FotofficeStage.fase String?` y `FotofficeStage.retiraEnLocal Boolean @default(false)`.
- [ ] `FotofficeProyecto.revisarDesde DateTime?` + índice `(workspaceId, revisarDesde)`.
- [ ] SQL idempotente (`ADD COLUMN IF NOT EXISTS`, CHECK con `DO $$`).
- [ ] `pnpm --filter @repo/db exec prisma generate` y `prisma validate` sin errores.

### Tarea 2: Módulo puro de grupos y fases

**Archivos:** crear `apps/fotoffice/lib/proyectos/grupos-puro.ts` y `grupos-puro.test.ts`.

**Produce:**
- `GRUPOS = ["MOSTRADOR","EVENTOS","DISENO"] as const`, `type Grupo`, `esGrupo(v)`, `GRUPO_INFO: Record<Grupo,{titulo, href}>`.
- `FASES_DE_GRUPO: Record<Grupo, readonly string[]>`: MOSTRADOR = `FASES`; EVENTOS = `POR_HACER, CAPTURA, EDICION, ELECCION, PRODUCCION, ENTREGA, TERMINADO`; DISENO = `MATERIAL, EDICION, CORRECCIONES, ENTREGADO`.
- `FASE_VISTA_INFO: Record<string,{titulo, ayuda}>`.
- `faseDeVista(grupo, etapa: {name,color,order,fase?:string|null}, esUltima): string` — MOSTRADOR → `faseDeEtapa` (idéntico a hoy). Otros: `fase` válida para el grupo manda; si no, reglas por nombre; última etapa → TERMINADO/ENTREGADO.
- `grupoDeNombreDeFlujo(nombre): Grupo` — sugerencia usada por el script de siembra.

**Tests:** MOSTRADOR devuelve lo mismo que `faseDeEtapa` para las etapas de «Impresión en laboratorio»; «Descarga / Backup de archivos» → EDICION; «Publicación de galería Proof + Drive» → ELECCION; «Esperar selección del cliente» → ELECCION; «Impresión de fotolibro» → PRODUCCION; «Entregar al cliente» → ENTREGA; «Finalizado» (última) → TERMINADO; `fase:"CAPTURA"` en MOSTRADOR se ignora; «Esperar correcciones» (DISENO) → CORRECCIONES.

### Tarea 3: Tableros por grupo

**Archivos:** modificar `lib/proyectos/en-curso.ts`, `app/(shell)/proyectos/en-curso/page.tsx`, `components/proyectos/armazon.tsx`; crear `app/(shell)/proyectos/eventos/page.tsx`, `app/(shell)/proyectos/diseno/page.tsx`, `components/proyectos/tablero-grupo.tsx`, `lib/proyectos/grupo-tablero.ts`.

- [ ] `cargarTrabajosEnCurso(ctx, ahora, { grupo: "MOSTRADOR" })`: sólo flujos del grupo, más los proyectos de otros grupos cuya etapa actual tiene `retiraEnLocal` (fase LISTO, marca `deEvento: true`). Excluye `revisarDesde != null`.
- [ ] `cargarTableroDeGrupo(ctx, grupo, ahora): TarjetaGrupo[]` con etapa real, paso N de M, fase de vista, responsable, fecha de evento, vencimiento (`stageDueAt`) y semáforo (`urgenciaDeEntrega`).
- [ ] `TableroGrupo` (cliente): columnas de `FASES_DE_GRUPO[grupo]`, buscador, tarjeta con semáforo, botón «Avanzar» (`moverAction`/`cerrarAction` con la etapa siguiente) y enlace a la ficha.
- [ ] Pestañas: Mostrador (`/proyectos/en-curso`) · Eventos · Diseño y redes · Todos (`/proyectos/lista`) · Por flujo (`/proyectos`) · Para revisar (sólo si hay). Contadores con rojo si hay vencidos (`contarPorGrupo(workspaceId, hoy)`).
- [ ] Última pestaña usada: cookie `fo_proyectos_pestana`; `/proyectos/inicio` redirige a ella (Mostrador por defecto). El menú lateral apunta a `/proyectos/inicio`.

### Tarea 4: Bandeja «Para revisar»

**Archivos:** crear `app/(shell)/proyectos/revisar/page.tsx`, `components/proyectos/bandeja-revisar.tsx`, `lib/proyectos/revisar.ts`, `app/actions/proyectos-revisar.ts`, test `lib/proyectos/revisar.test.ts`.

- [ ] `resolverRevision(ctx, ids, decision: "ENTREGADO"|"PENDIENTE"|"CANCELADO", fecha?)`: ENTREGADO/CANCELADO cierran el recorrido (outcome TERMINADO/CANCELADO, `closedAt` = fecha o ahora) sin avisos ni candado de saldo (es histórico); PENDIENTE limpia `revisarDesde` y `suspendedAt` y reinicia `enteredStageAt`=ahora y `stageDueAt`=ahora+días de la etapa. Siempre limpia `revisarDesde`. Permiso «operar» de Proyectos.
- [ ] Botón «Mandar a revisar» en la ficha del proyecto (pone `revisarDesde = ahora`).
- [ ] Lista agrupada por flujo, con selección múltiple.

### Tarea 5: Lista «Todos»

**Archivos:** `lib/proyectos/listado.tsx` (+ test).

- [ ] Filtro `grupo` (opción) → `circuit: { grupo }`.
- [ ] Estado `PARA_REVISAR` → `revisarDesde not null`; EN_CURSO excluye `revisarDesde`; vencido excluye `revisarDesde`.
- [ ] Columna «Flujo» y estado «Para revisar» en la celda de estado.

### Tarea 6: Configuración de flujos

**Archivos:** `lib/circuitos/configuracion.ts`, `app/workspace/configuracion/circuitos/{actions.ts,circuitos-lista.tsx,editor-etapas.tsx}`.

- [ ] Selector de grupo por flujo (`cambiarGrupoCircuito`).
- [ ] En cada etapa: fase en la que cae (calculada) con selector para fijarla, y casilla «Retira en el local».

### Tarea 7: Traductor de Alboom

**Archivos:** `lib/alboom/carga/traductores/trabajos.ts` (+ test) y quien arma `CtxProyectos`.

- [ ] `CtxProyectos` suma `ahora: Date` y `diasDeEtapa: Map<string, number>`.
- [ ] Abierto con evento < hoy−60 días, o sin evento y `modified` < hoy−60 → `revisarDesde = ahora`.
- [ ] Abierto fuera de la bandeja: `enteredStageAt` histórico se guarda en el paso; el recorrido arranca con `enteredStageAt = ahora` y `stageDueAt = ahora + días` (0 días → null).

### Tarea 8: Siembra de DNX y publicación

- [ ] Script `apps/fotoffice/scripts/sembrar-grupos-dnx.ts` (modo mirar / `--aplicar`): grupo de los 21 flujos (tabla del diseño §3) y fase de las 82 etapas; `retiraEnLocal` en «Entregar al cliente» de Fotolibro y Pendrive.
- [ ] typecheck + tests de fotoffice en verde; PR; aplicar SQL en las bases con las tablas; registrar migración; fusionar; correr siembra; verificar en fotoffice.com.
