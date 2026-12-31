# Registro docente · Etapa 2: TP con entrega en línea — Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** La docente crea un TP en un curso, con consignas que valen un porcentaje de la nota, y lo
publica con un enlace y un QR. El estudiante vinculado entra por el enlace, sube fotos de su trabajo
escrito a mano y lo entrega. La docente ve la bandeja (quién entregó, quién falta, quién llegó
tarde), pone un puntaje por consigna, la nota sale ponderada, escribe la devolución y aprueba. Recién
ahí el estudiante ve su nota. Sin IA: eso es la etapa 3.

**Architecture:**
- Un TP es una `DocenteEvaluacion` de tipo `tp` con una tabla 1:1 `DocenteTp`, más `DocenteTpConsigna`,
  `DocenteEntrega`, `DocenteEntregaArchivo` y `DocenteCorreccion`.
- Reglas puras en `lib/registro-docente/tp.ts`; servidor de la docente en `tp-servidor.ts` (siempre
  filtra por `workspaceId`); servidor del estudiante en `tp-estudiante.ts` (siempre sale del `userId`
  de la sesión); fotos en el bucket R2 privado con `tp-almacen.ts`.
- Las fotos se achican en el navegador (lado mayor 2000 px, JPEG) y suben directo a R2 con un enlace
  firmado, como la foto de la ficha de alta (`lib/alta-cliente/fotos.ts`).
- Al aprobar se hace un upsert en `DocenteNota`, así la nota aparece sola en la planilla del curso.

**Tech Stack:** Next.js (App Router; leer `node_modules/next/dist/docs/` antes de escribir rutas),
Prisma + Postgres (Neon), vitest, `qrcode`, `@aws-sdk/client-s3` vía `lib/ficha/adjuntos-r2.ts`.

**Spec:** `docs/superpowers/specs/2026-12-14-fotoffice-tp-autocorreccion-design.md` (secciones
«Datos», «Flujo de la docente», «Flujo del estudiante», «Pedido de Belén» y «Ajustes de Belén tras la
prueba»). Etapa 2 de 4. Parte de la etapa 1 (`feat/registro-docente-cuentas-estudiantes`, PR 1399).

## Global Constraints

- Trabajar en el worktree `apps/fotoffice/.claude/worktrees/registro-docente-tp-entrega`, rama
  `feat/registro-docente-tp-entrega`, que sale de la rama de la etapa 1.
- No sumar dependencias.
- Textos de pantalla en español rioplatense neutro e inclusivo («estudiantes», «tu docente»), sin
  «workspace», «token» ni «slug». Los estudiantes son menores: textos simples y cortos.
- Migración SQL a mano: carpeta `packages/db/prisma/migrations/20270326100000_registro_docente_tp/`.
  Sólo `CREATE TABLE`, `CREATE INDEX` y FKs; nada destructivo.
- **Pesos:** cada consigna vale un entero de 1 a 100 (% de la nota) y las de un TP suman exactamente
  100. Al agregar consignas se proponen partes iguales (el resto va a las primeras: 3 consignas →
  34, 33, 33). Sin consignas no se puede publicar.
- **Puntaje por consigna:** de 0 a 10 con hasta un decimal. Nota sugerida = Σ(puntaje × peso) / 100,
  llevada a la escala con `presentarNota` y las reglas del curso. La docente puede escribir otra nota
  final (1 a 10, o lo que admitan las reglas) y esa es la que vale.
- **Fecha de entrega:** `entregaHasta` es una fecha (`@db.Date`). Una entrega es tarde si se entregó
  después de las 23:59:59 de ese día **en hora argentina (UTC−3)**. Se puede entregar tarde mientras
  el TP esté abierto; se marca «tarde».
- **Fotos:** hasta **12** por entrega, JPEG/PNG/WebP, hasta **8 MB** cada una (después de achicar
  suelen pesar menos de 1,5 MB). Clave R2:
  `registro-docente/tp/<tpId>/<entregaId>/<id aleatorio>.jpg|png|webp`. Enlaces firmados que vencen
  (subida 10 min, vista 15 min). Nunca bucket público.
- **Estados de la entrega:** `BORRADOR` (tiene fotos, no entregó) → `ENTREGADA` → `APROBADA`. Desde
  `APROBADA` sólo se vuelve a `BORRADOR` si la docente toca «Habilitar reentrega» (queda
  `reentregaHabilitada = true` hasta que vuelva a entregar). Mientras esté `ENTREGADA` el estudiante
  todavía puede cambiar fotos (vuelve a `BORRADOR` y tiene que tocar «Entregar» otra vez).
- El enlace del TP es `/estudiantes/tp/<codigo>`, con un código de **8 caracteres** del alfabeto
  `ABCDEFGHJKMNPQRSTUVWXYZ23456789`. Así funciona la cookie de continuidad de la etapa 1.
- Un TP sin publicar no lo ve ningún estudiante, ni por enlace ni en el portal. Un TP cerrado se ve
  pero no acepta entregas nuevas ni cambios.
- El estudiante ve su nota, la devolución y los comentarios por consigna **sólo** si la corrección
  está aprobada. Nunca ve `notaPrivada`, DNI, reglas ni nada de sus compañeros.
- Tests: `pnpm --filter fotoffice exec vitest run <ruta>`. No correr el build completo. Typecheck:
  `pnpm --filter fotoffice typecheck` una sola vez al final (puede morir por memoria: mirar la salida,
  no sólo el código de salida).

## Review Focus

1. **Un estudiante de otro curso, o sin vincular, abre el enlace del TP:** ve «Este trabajo no es de
   tu curso» y el servidor le niega pedir subidas o entregar. Tests en la Task 4.
2. **Un estudiante confirma una foto con una clave de otra entrega** (la de un compañero o compañera)
   o arma una clave a mano: se rechaza; la clave tiene que empezar con la carpeta de SU entrega. Test
   en la Task 4.
3. **Entrega el día del vencimiento a las 23:30 hora argentina** (02:30 UTC del día siguiente): no es
   tarde; a las 00:10 hora argentina sí. Test en la Task 1.
4. **Pesos que no suman 100, decimales o negativos:** no se guarda ni se publica. Test en la Task 1 y
   en la Task 3.
5. **La docente aprueba una entrega de otro espacio o de otro TP cambiando el id en la URL:** no
   encuentra nada. Test en la Task 3.

---

### Task 1: Esquema, migración y reglas puras del TP

**Files:**
- Modify: `packages/db/prisma/schema.prisma` (modelos `DocenteEvaluacion`, `DocenteEstudiante` y los nuevos)
- Create: `packages/db/prisma/migrations/20270326100000_registro_docente_tp/migration.sql`
- Create: `apps/fotoffice/lib/registro-docente/tp.ts`
- Test: `apps/fotoffice/lib/registro-docente/tp.test.ts`

**Interfaces:**
- Produces (esquema):
  - `DocenteTp`: `id`, `evaluacionId String @unique` (Cascade), `consignaGeneral String?`,
    `entregaHasta DateTime? @db.Date`, `codigo String @unique`, `publicadoAt DateTime?`,
    `cerradoAt DateTime?`, `createdAt`, `updatedAt`, `consignas DocenteTpConsigna[]`,
    `entregas DocenteEntrega[]`. En `DocenteEvaluacion`: `tp DocenteTp?`.
  - `DocenteTpConsigna`: `id`, `tpId` (Cascade), `orden Int`, `texto String`, `peso Int`,
    `respuestaEsperada String?`, `@@index([tpId, orden])`.
  - `DocenteEntrega`: `id`, `tpId` (Cascade), `estudianteId` (Cascade), `estado String @default("BORRADOR")`,
    `entregadaAt DateTime?`, `tarde Boolean @default(false)`, `reentregaHabilitada Boolean @default(false)`,
    `createdAt`, `updatedAt`, `archivos DocenteEntregaArchivo[]`, `correccion DocenteCorreccion?`,
    `@@unique([tpId, estudianteId])`, `@@index([estudianteId])`. En `DocenteEstudiante`: `entregas DocenteEntrega[]`.
  - `DocenteEntregaArchivo`: `id`, `entregaId` (Cascade), `clave String @unique`, `orden Int`,
    `tipo String`, `tamano Int`, `createdAt`, `@@index([entregaId, orden])`.
  - `DocenteCorreccion`: `id`, `entregaId String @unique` (Cascade), `puntajes Json @default("{}")`
    (`{ [consignaId]: { puntaje: number | null, comentario: string | null } }`), `notaSugerida Decimal? @db.Decimal(6,2)`,
    `notaFinal Decimal? @db.Decimal(6,2)`, `devolucion String?`, `aprobadaAt DateTime?`, `aprobadaPorUserId Int?`,
    `createdAt`, `updatedAt`. (La etapa 3 le suma columnas de la IA.)
- Produces (`tp.ts`, todo puro):
  - `ALFABETO_CODIGO_TP`, `generarCodigoTp(rand?: () => number): string` (8 caracteres).
  - `repartirPesos(n: number): number[]` (suman 100; resto a las primeras).
  - `validarPesos(pesos: readonly number[]): { ok: true } | { ok: false; error: string }`.
  - `notaPonderada(items: readonly { peso: number; puntaje: number | null }[]): number | null`
    (`null` si falta algún puntaje; redondeo a 2 decimales con `redondear2`).
  - `leerPuntaje(texto: string): { ok: true; valor: number | null } | { ok: false; error: string }`
    (acepta coma decimal; vacío = `null`; 0 a 10, un decimal).
  - `finDelDiaArgentina(fecha: Date): Date` y `esTarde(entregadaAt: Date, entregaHasta: Date | null): boolean`.
  - `ESTADOS_ENTREGA`, `type EstadoEntrega`, `puedeEditarEntrega(e: { estado: EstadoEntrega; tpCerrado: boolean }): boolean`
    (true en `BORRADOR` y `ENTREGADA` si el TP no está cerrado).
  - `MAX_FOTOS_ENTREGA = 12`, `MAX_BYTES_FOTO = 8 * 1024 * 1024`, `TIPOS_FOTO` (jpeg, png, webp),
    `carpetaDeEntrega(tpId, entregaId): string`, `claveDeFoto(tpId, entregaId, id, tipo): string`,
    `esClaveDeEntrega(clave, tpId, entregaId): boolean`.

- [ ] **Step 1: Tests** en `tp.test.ts`:
  - `repartirPesos(3)` → `[34, 33, 33]`; `repartirPesos(4)` → `[25,25,25,25]`; `repartirPesos(0)` → `[]`.
  - `validarPesos([40,30,30])` ok; `[50,40]` error «suman 90 %»; `[50.5,49.5]` error; `[0,100]` error; `[]` error.
  - `notaPonderada([{peso:40,puntaje:10},{peso:30,puntaje:5},{peso:30,puntaje:7}])` → `7.6`; con un `null` → `null`.
  - `leerPuntaje("7,5")` → 7.5; `"11"` error; `"7.55"` error; `""` → `null`; `"-1"` error.
  - `esTarde`: con `entregaHasta = 2027-04-10` → `2027-04-11T02:30:00Z` (23:30 ART) **no** es tarde;
    `2027-04-11T03:10:00Z` (00:10 ART) **sí**; `entregaHasta = null` nunca es tarde.
  - `generarCodigoTp` da 8 caracteres del alfabeto; `esClaveDeEntrega` acepta la clave armada con
    `claveDeFoto` y rechaza otra entrega, `..`, otro prefijo y otra extensión.
  - `puedeEditarEntrega`: `APROBADA` → false; `ENTREGADA` con TP cerrado → false.
- [ ] **Step 2:** correr y ver que fallan.
- [ ] **Step 3:** esquema, migración (con FKs `ON DELETE CASCADE` y los índices de arriba) y `tp.ts`.
  `pnpm --filter @repo/db exec prisma generate` (o el comando que use el repo) para el cliente.
- [ ] **Step 4:** tests en verde.
- [ ] **Step 5:** commit «Registro docente: tablas y reglas del TP con entrega en línea».

### Task 2: Almacén de fotos de la entrega

**Files:**
- Create: `apps/fotoffice/lib/registro-docente/tp-almacen.ts`
- Test: `apps/fotoffice/lib/registro-docente/tp-almacen.test.ts`

**Interfaces:**
- Consumes: `clienteR2Privado`, `bucketR2Privado`, `esNoEncontrado`, `adjuntosR2Configurado` de
  `lib/ficha/adjuntos-r2.ts`; `esClaveDeEntrega`, `TIPOS_FOTO`, `MAX_BYTES_FOTO` de `tp.ts`.
- Produces: `urlSubidaFoto(clave, tipo, tamano): Promise<string>` (10 min, valida clave y tipo),
  `urlVistaFoto(clave): Promise<string>` (15 min, `inline`), `tamanoFoto(clave): Promise<number | null>`,
  `borrarFoto(clave): Promise<void>` (ignora «no encontrado»), `almacenTpConfigurado(): boolean`.

- [ ] **Step 1:** tests con el cliente S3 simulado (mismo estilo que `lib/ficha/adjuntos-r2.test.ts`):
  rechaza clave inválida y tipo no permitido antes de firmar; usa el bucket privado; `borrarFoto` no
  falla si el objeto no existe.
- [ ] **Step 2:** fallan. **Step 3:** implementar. **Step 4:** verde.
- [ ] **Step 5:** commit «Registro docente: fotos de la entrega en el almacén privado».

### Task 3: Servidor de la docente (TP, bandeja y corrección)

**Files:**
- Create: `apps/fotoffice/lib/registro-docente/tp-servidor.ts`
- Test: `apps/fotoffice/lib/registro-docente/tp-servidor.test.ts`

**Interfaces:**
- Consumes: `tp.ts`, `tp-almacen.ts`, `presentarNota`/`reglasDeEstudiante`/`obtenerCurso` de
  `servidor.ts`, `prisma` de `@repo/db`.
- Produces:
  - `type DatosTp = { titulo; periodo; consignaGeneral: string | null; entregaHasta: string | null (ISO fecha); consignas: { id?: string; texto: string; peso: number; respuestaEsperada: string | null }[] }`.
  - `crearTp(workspaceId, cursoId, d): Promise<string>` (crea la `DocenteEvaluacion` tipo `tp`, el
    `DocenteTp` con código único —reintenta si choca— y las consignas en orden; valida pesos).
  - `editarTp(workspaceId, tpId, d)` (reemplaza consignas; si ya hay correcciones aprobadas, no deja
    cambiar pesos ni borrar consignas: error `TIENE_CORRECCIONES`).
  - `publicarTp`, `cerrarTp`, `reabrirTp(workspaceId, tpId)` (publicar exige pesos válidos y ≥ 1 consigna).
  - `tpsDelCurso(workspaceId, cursoId)` (lista con contadores: entregadas, por corregir, aprobadas, faltan).
  - `bandejaTp(workspaceId, tpId)` → `{ tp, consignas, filas: { estudiante: {id, nombre}, entrega: { id, estado, entregadaAt, tarde, fotos: number } | null, nota: number | null }[] }`,
    estudiantes ordenados por apellido; incluye los que no entregaron.
  - `entregaParaCorregir(workspaceId, entregaId)` → entrega + fotos con `urlVistaFoto` + consignas +
    corrección guardada + `siguienteId` (próxima ENTREGADA sin aprobar del mismo TP).
  - `guardarCorreccion(workspaceId, entregaId, { puntajes, notaFinal: string, devolucion }, userId, aprobar: boolean)`:
    valida puntajes con `leerPuntaje`, calcula `notaSugerida` con `notaPonderada` + `presentarNota`
    según las reglas del estudiante, guarda; si `aprobar`, pasa la entrega a `APROBADA`, pone
    `aprobadaAt/aprobadaPorUserId` y hace upsert en `DocenteNota` (`valor = notaFinal ?? notaSugerida`,
    `devolucion`, `entregaTarde = entrega.tarde`). Aprobar sin nota final ni sugerida → error.
  - `habilitarReentrega(workspaceId, entregaId)`.
  - Todas filtran por `workspaceId` a través de `evaluacion.curso.workspaceId`.

- [ ] **Step 1:** tests con `prisma` simulado: crear con pesos que no suman 100 lanza; código que
  choca reintenta; `bandejaTp` lista también a quien no entregó; `guardarCorreccion` con
  `aprobar=true` hace upsert en `DocenteNota` con `entregaTarde`; con un `entregaId` de otro espacio
  no encuentra nada y no escribe; `editarTp` con correcciones aprobadas y pesos nuevos → `TIENE_CORRECCIONES`.
- [ ] **Step 2-4:** fallan, implementar, verde.
- [ ] **Step 5:** commit «Registro docente: servidor del TP para la docente».

### Task 4: Servidor del estudiante (ver, subir y entregar)

**Files:**
- Create: `apps/fotoffice/lib/registro-docente/tp-estudiante.ts`
- Test: `apps/fotoffice/lib/registro-docente/tp-estudiante.test.ts`

**Interfaces:**
- Consumes: `tp.ts`, `tp-almacen.ts`, `prisma`.
- Produces:
  - `type VistaTp = { estado: "NO_EXISTE" } | { estado: "NO_ES_DE_TU_CURSO" } | { estado: "OK"; tp: { codigo; titulo; consignaGeneral; entregaHasta; cerrado; curso; docente; consignas: { texto; peso }[] }; entrega: { id; estado; entregadaAt; tarde; reentregaHabilitada; fotos: { id; url; orden }[] } | null; correccion: { notaFinal; devolucion; porConsigna: { texto; puntaje; comentario }[] } | null }`.
  - `verTp(codigo, userId): Promise<VistaTp>` (sólo TP publicados; el estudiante es el
    `DocenteEstudiante` del curso del TP con `userId`; `correccion` sólo si `APROBADA`; nunca
    `respuestaEsperada`).
  - `pedirSubidaFoto(codigo, userId, tipo, tamano): Promise<{ ok: true; clave; url } | { ok: false; error }>`
    (crea la entrega en `BORRADOR` si no existe; respeta `puedeEditarEntrega` y `MAX_FOTOS_ENTREGA`).
  - `confirmarFoto(codigo, userId, clave)` (la clave tiene que pasar `esClaveDeEntrega` con SU
    entrega; mide el tamaño real; si la entrega estaba `ENTREGADA`, vuelve a `BORRADOR`).
  - `quitarFoto(codigo, userId, archivoId)`, `ordenarFotos(codigo, userId, idsEnOrden)`.
  - `entregar(codigo, userId)`: exige ≥ 1 foto y TP abierto; pone `ENTREGADA`, `entregadaAt = now`,
    `tarde = esTarde(...)`, `reentregaHabilitada = false`.
  - `tpsDeLaCuenta(userId)` → por cada `DocenteEstudiante` de la cuenta, sus TP publicados con
    `{ codigo, titulo, entregaHasta, estadoParaEstudiante: "PENDIENTE" | "BORRADOR" | "ENTREGADO" | "CORREGIDO" | "CERRADO_SIN_ENTREGA", nota: number | null }`
    (la nota sólo si está aprobada).
- [ ] **Step 1:** tests: cuenta sin vincular al curso → `NO_ES_DE_TU_CURSO` y `pedirSubidaFoto`
  rechaza; TP sin publicar → `NO_EXISTE`; `confirmarFoto` con clave de otra entrega → error y no
  escribe; entrega `APROBADA` no deja subir; reentrega habilitada sí; `entregar` sin fotos → error;
  `verTp` con corrección sin aprobar no devuelve nota.
- [ ] **Step 2-4:** fallan, implementar, verde.
- [ ] **Step 5:** commit «Registro docente: el estudiante sube y entrega su TP».

### Task 5: Pantallas de la docente

**Files:**
- Modify: `apps/fotoffice/app/(shell)/registro-docente/cursos/[id]/page.tsx` (sección «Trabajos prácticos» con la lista y «Nuevo TP»)
- Create: `apps/fotoffice/app/(shell)/registro-docente/cursos/[id]/tp/nuevo/page.tsx`
- Create: `apps/fotoffice/app/(shell)/registro-docente/cursos/[id]/tp/[tpId]/page.tsx` (bandeja + publicar/cerrar + enlace y QR)
- Create: `apps/fotoffice/app/(shell)/registro-docente/cursos/[id]/tp/[tpId]/editar/page.tsx`
- Create: `apps/fotoffice/app/(shell)/registro-docente/cursos/[id]/tp/[tpId]/entregas/[entregaId]/page.tsx`
- Create: `actions.ts` y componentes cliente al lado de cada página que los necesite (formulario de consignas, corrección).

**Interfaces:**
- Consumes: Task 3; `requireRegistro("MANAGE")`; el QR como en `cursos/[id]/cuentas/codigo-qr.tsx`.

Comportamiento:
- **Formulario del TP:** título, período (de las reglas del curso), fecha de entrega, consigna general,
  y consignas numeradas, cada una con su texto, su **% de la nota** y una respuesta esperada opcional
  («Si la dejás vacía, en la próxima etapa la saca la IA del material»). Al agregar o quitar una
  consigna se reparten los % con `repartirPesos` (la docente después los cambia). Se ve la suma en
  vivo («Suman 100 %» en verde o «Suman 90 %: tienen que sumar 100» en rojo) y «Guardar» queda
  deshabilitado si no suman 100.
- **Bandeja del TP:** enlace completo `https://fotoffice.com/estudiantes/tp/<codigo>` con «Copiar» y
  QR (sólo si está publicado), botones Publicar / Cerrar entregas / Reabrir, contadores (entregaron,
  faltan, por corregir, aprobadas, tarde) y la tabla de estudiantes con estado, fecha, «tarde», nota y
  «Corregir».
- **Corrección:** fotos grandes a la izquierda (clic abre la foto en otra pestaña), a la derecha cada
  consigna con su % , puntaje (0 a 10) y comentario; abajo la nota sugerida con la cuenta
  («10 × 40 % + 5 × 30 % + 7 × 30 % = 7,6 → 8») y la nota final editable, la devolución y los botones
  «Guardar», «Aprobar», «Aprobar y siguiente» y, si está aprobada, «Habilitar reentrega».
- [ ] **Step 1:** construir las pantallas y las acciones (`"use server"`, `revalidatePath`).
- [ ] **Step 2:** tests de las acciones donde haya lógica propia (permisos y parseo del formulario).
- [ ] **Step 3:** commit «Registro docente: pantallas del TP para la docente».

### Task 6: Pantalla del estudiante y portal

**Files:**
- Create: `apps/fotoffice/app/estudiantes/tp/[codigo]/page.tsx`, `actions.ts`, `subir-fotos.tsx`
- Create: `apps/fotoffice/components/registro-docente/achicar-foto-tp.ts` (como `components/eventos/achicar-foto.ts`, lado 2000 px, JPEG 0,85)
- Modify: `apps/fotoffice/app/portal/mis-cursos/page.tsx` (lista de TP por curso con `tpsDeLaCuenta`)
- Modify si hace falta: `apps/fotoffice/lib/post-login.ts` (el destino guardado `/estudiantes/tp/…` ya pasa la continuidad; verificar con un test)

Comportamiento:
- Sin sesión: guarda la continuidad con la ruta del TP y manda a iniciar sesión (mismo patrón que
  `/estudiantes/unirme/[codigo]`).
- `NO_EXISTE`: «Este enlace no existe o todavía no está publicado». `NO_ES_DE_TU_CURSO`: «Este
  trabajo no es de tu curso. Si creés que es un error, avisale a tu docente.»
- `OK`: título, curso, docente, fecha de entrega, consigna general y consignas con su %; el estado
  («Todavía no entregaste», «Entregado el … — tarde», «Corregido»); «Sacar o elegir fotos»
  (`accept="image/*"` con `capture` opcional, varias), miniaturas reordenables con flechas, «Quitar» y
  «Entregar». Cada foto se achica, se pide la subida, se hace el PUT y se confirma; si falla una, se
  avisa y se puede reintentar.
- Con corrección aprobada: nota, devolución y, por consigna, puntaje y comentario.
- Portal «Mis cursos»: debajo de cada curso, sus TP con fecha, estado y nota (si está corregido),
  cada uno con enlace a su pantalla.
- [ ] **Step 1:** construir; tests de las acciones (pasan el `userId` de la sesión, nunca de la URL).
- [ ] **Step 2:** commit «Registro docente: el estudiante entrega su TP desde el celular».

### Task 7: Verificación de punta a punta

- [ ] Aplicar la migración en una **rama temporal de Neon** creada desde producción (nunca en el
  espacio real de Belén) y levantar FOTOFFICE local contra ella.
- [ ] Con un curso de prueba en un espacio de prueba: crear TP con 3 consignas (40/30/30), publicar,
  vincular una cuenta de estudiante de prueba, entrar por el enlace, subir 2 fotos, entregar, corregir
  con puntajes 10/5/7, ver la nota 8 en la bandeja, en la planilla del curso y en «Mis cursos».
- [ ] Probar el foco de revisión 1 y 2 con una segunda cuenta.
- [ ] Borrar la rama temporal de Neon.
