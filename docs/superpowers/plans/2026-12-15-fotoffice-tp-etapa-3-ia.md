# Registro docente · Etapa 3: Autocorrección con IA — Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cuando un estudiante entrega su TP, Claude lee las fotos junto con el material de la
docente (cuadernillo en PDF o fotos) y deja una **propuesta interna**: transcripción con palabras
dudosas, puntaje de 0 a 10 por consigna con estado, comentario y cita del material, devolución
general, alertas de lectura o interpretación e «Información fuera del apunte». La docente la ve
editable, la ajusta y aprueba como en la etapa 2. La IA usa los criterios prendidos en el TP, las
reglas escritas de la docente y ejemplos de sus correcciones ya aprobadas. «Sugerir criterios» le
propone la respuesta esperada de cada consigna sacada del material.

**Architecture:**
- Todo lo nuevo vive en **tablas nuevas** (`DocenteTpIa`, `DocenteMaterial`, `DocenteCorreccionIa`,
  `DocentePreferenciaIa`, `DocenteReglaIa`). Las tablas de la etapa 2 no cambian: si la migración
  todavía no está aplicada en producción, la etapa 2 sigue andando igual y la IA queda apagada
  (se atrapa el error `P2021`).
- Módulos puros (`tp-ia.ts`, `tp-ia-pedido.ts`, `tp-ia-respuesta.ts`) con las reglas, el armado del
  pedido y la lectura de la respuesta; servidor de la IA en `tp-ia-servidor.ts` (cola en la base con
  turno, reintento y «Volver a corregir») y aprendizaje en `tp-ia-aprendizaje.ts`.
- Claude se llama con `conversar` de `lib/agentes/claude.ts` (el cliente que ya usan los agentes, vía
  `@repo/dnx-bot`: no es una dependencia nueva), extendido para aceptar bloques de imagen y PDF.
  El material va primero y con `cache_control`, así las entregas del mismo TP reusan el caché.
- Segundo plano: `after()` de `next/server` en la acción que entrega o que pide «Volver a corregir»
  (la página declara `maxDuration = 300`), y una tarea programada cada 5 minutos que retoma lo
  pendiente, lo que quedó colgado y los errores con intentos disponibles.

**Tech Stack:** Next.js (App Router; leer `node_modules/next/dist/docs/01-app/03-api-reference/04-functions/after.md`
y `.../02-route-segment-config/maxDuration.md` antes de tocar acciones), Prisma + Postgres (Neon),
vitest, Claude (`claude-sonnet-5-5`) vía `lib/agentes/claude.ts`, `sharp` (achicar imágenes) y
`pdf-lib` (contar páginas), los dos ya instalados en FOTOFFICE.

**Spec:** `docs/superpowers/specs/2026-12-14-fotoffice-tp-autocorreccion-design.md` (secciones «La
corrección automática», «Pedido de Belén», «La IA aprende el criterio de la docente», «Ajustes de
Belén tras la prueba» y «Etapas sugeridas»). Etapa 3 de 4. Parte de la etapa 2
(`feat/registro-docente-tp-entrega`); esta rama: `feat/registro-docente-tp-ia`.

## Global Constraints

- Trabajar sólo en el worktree `apps/fotoffice/.claude/worktrees/registro-docente-tp-ia`, rama
  `feat/registro-docente-tp-ia`. No cambiar de rama. Nunca `git stash` a secas.
- **Sin dependencias nuevas.** El cliente de Claude es el de `lib/agentes/claude.ts`; `sharp` y
  `pdf-lib` ya están en `apps/fotoffice/package.json`.
- Textos de pantalla en español rioplatense, simples, para una docente que no es técnica; lenguaje
  inclusivo neutro («estudiantes»). Nada de «token», «JSON», «prompt», «modelo» ni «IA» sin
  explicar: en pantalla se dice «la corrección automática» o «la propuesta».
- **Nada de lo que propone la IA le llega al estudiante sin la aprobación de la docente.** El
  estudiante sólo ve lo aprobado (`DocenteCorreccion` con `aprobadaAt` y `DocenteNota`).
  `tp-estudiante.ts` y las pantallas de `app/estudiantes/` no leen `DocenteCorreccionIa`.
- **La nota sale de los pesos de la docente.** La IA propone un puntaje de **0 a 10, con un
  decimal, por consigna**; nunca la nota final. La nota sugerida es
  `presentarNota(notaPonderada(items), reglas)` (las mismas funciones de la etapa 2).
- **Privacidad (menores):** al pedido nunca van nombre, apellido, DNI, `notaPrivada`, reglas del
  estudiante ni ids. Sólo el contenido del TP, el material y las fotos. Se le pide a la IA que, si
  en las hojas aparece un nombre, no lo transcriba y escriba `[nombre]`.
- Cada corrección guarda con ella la propuesta, los criterios, reglas y expectativas usados, el
  modelo, el uso de tokens y el costo estimado en USD (`costoUsd` de `lib/agentes/periodista/costo.ts`).
- **El aprendizaje es de cada docente:** reglas por `(workspaceId, userId, materia)`, criterios por
  defecto por `(workspaceId, userId)`, ejemplos sólo de correcciones aprobadas por ese `userId` en
  ese espacio y esa materia. Nunca se mezclan docentes, ni del mismo espacio.
- **Topes** (en `tp-ia.ts`): `MAX_MATERIALES_TP = 5`; `MAX_BYTES_MATERIAL = 15 * 1024 * 1024`;
  `MAX_PAGINAS_MATERIALES = 100` (suma de los PDF del TP); `TIPOS_MATERIAL` = pdf, jpeg, png, webp;
  imágenes (fotos y material) achicadas a `LADO_MAX_IMAGEN_IA = 1568` px y JPEG calidad 85 antes de
  mandarlas; `MAX_BYTES_PEDIDO_IA = 24 * 1024 * 1024` (bytes crudos de todo lo adjunto: en base64
  queda debajo de los 32 MB de la API); `MAX_EJEMPLOS = 8` (hasta 2 por consigna), respuesta de
  ejemplo hasta 600 caracteres y comentario hasta 300; `MAX_REGLAS = 30` de hasta 300 caracteres;
  `MAX_BUSQUEDAS_IA = 3` (sólo con el criterio de fuentes externas prendido).
- **Tiempos:** `HASTA_CORRECCION_MS = 240_000` por corrección; `HASTA_SUGERIR_MS = 120_000`;
  turno colgado (`CORRIGIENDO`) se retoma después de `TURNO_VENCE_MS = 6 * 60_000`;
  `MAX_INTENTOS_IA = 3` automáticos; un `ERROR` se reintenta solo si pasaron 5 minutos. Las funciones
  de Vercel tienen tope de 300 s.
- **Estados de la IA** (en `DocenteCorreccionIa.estado`, NO en `DocenteEntrega.estado`, que sigue
  `BORRADOR | ENTREGADA | APROBADA`): `PENDIENTE → CORRIGIENDO → PROPUESTA | ERROR`.
- Variables de entorno: `ANTHROPIC_API_KEY` (ya existe) y `REGISTRO_DOCENTE_IA_MODELO` optativa (si
  falta, `MODELO_CLAUDE`). El costo se estima con los precios de Sonnet de `costo.ts`.
- Migración SQL a mano: `packages/db/prisma/migrations/20270326110000_registro_docente_tp_ia/migration.sql`.
  Sólo `CREATE TABLE`, `CREATE INDEX`, `CREATE UNIQUE INDEX` y FKs `ON DELETE CASCADE`; nada
  destructivo, ningún `ALTER` sobre tablas existentes. Las tareas **no la aplican**: sólo la Task 9,
  en una rama temporal de Neon. En producción la aplica y registra una persona aparte.
- Tests: `pnpm --filter fotoffice exec vitest run <ruta>`. **No** correr el build ni el typecheck
  completo dentro de las tareas. Para el typecheck de lo tocado:
  `NODE_OPTIONS=--max-old-space-size=8192 pnpm --filter fotoffice exec tsc --noEmit -p tsconfig.json 2>&1 | grep -E "<archivos tocados>"`
  y mirar que la salida no diga «heap out of memory» (si muere, devuelve éxito igual).
- Mensajes de commit en español, terminados con
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **El estudiante cambia fotos o vuelve a entregar mientras la IA corrige:** la propuesta vieja no
   se guarda como vigente (el turno `lote` ya no coincide) y la corrección se vuelve a encolar sobre
   la entrega nueva. Test en la Task 5.
2. **La IA devuelve algo raro** (falta una consigna, puntaje 11, `"7,5"` como texto, un número de
   consigna que no existe, estado inventado, texto fuera del bloque JSON): se rechaza con un error
   claro para el único pedido de corrección; si sigue mal, queda `ERROR` con motivo legible. Tests en
   la Task 2.
3. **Datos del estudiante en el pedido:** con un estudiante sembrado con apellido, DNI y
   `notaPrivada` llamativos, el pedido capturado por el cliente falso no contiene ninguno (ni en los
   ejemplos de otras correcciones). Tests en las Tasks 4 y 5.
4. **La migración todavía no está aplicada en producción (`P2021`):** la bandeja, la pantalla de
   corrección, entregar y aprobar funcionan como en la etapa 2 y no se encola nada. Tests en la Task 6.
5. **Material o fotos demasiado pesados** (PDF de 15 MB + 12 fotos, o más de 100 páginas): se frena
   antes de llamar a la API con un motivo que la docente entiende, no con un 400 de Anthropic. Tests
   en las Tasks 3 y 5.

---

### Task 1: Tablas nuevas y reglas puras de la IA

**Files:**
- Modify: `packages/db/prisma/schema.prisma` (modelos nuevos y back-relations en `DocenteTp` y `DocenteEntrega`)
- Create: `packages/db/prisma/migrations/20270326110000_registro_docente_tp_ia/migration.sql`
- Create: `apps/fotoffice/lib/registro-docente/tp-ia.ts`
- Test: `apps/fotoffice/lib/registro-docente/tp-ia.test.ts`

**Interfaces:**
- Produces (esquema; todos con `createdAt`/`updatedAt` salvo donde se dice):
  - `DocenteTpIa`: `id`, `tpId String @unique` (Cascade a `DocenteTp`), `corregirConIa Boolean @default(false)`,
    `expectativas String?`, `criterios Json @default("{}")` (`{ [ClaveCriterio]: boolean }`),
    `docenteUserId Int?` (la docente dueña del aprendizaje), `costoSugerirUsd Decimal @default(0) @db.Decimal(10,6)`.
    `DocenteTp` gana `ia DocenteTpIa?` y `materiales DocenteMaterial[]` (sólo relación, sin columnas).
  - `DocenteMaterial`: `id`, `tpId` (Cascade), `titulo String`, `clave String @unique`, `tipo String`,
    `tamano Int`, `paginas Int?`, `orden Int`, `createdAt`; `@@index([tpId, orden])`.
  - `DocenteCorreccionIa`: `id`, `entregaId String @unique` (Cascade a `DocenteEntrega`; `DocenteEntrega`
    gana `correccionIa DocenteCorreccionIa?`), `estado String @default("PENDIENTE")`, `intentos Int @default(0)`,
    `lote String?`, `iniciadaAt DateTime?`, `error String?`, `versionEntrega DateTime?` (el `entregadaAt` de
    la entrega que se corrigió; R16), `propuesta Json?`, `notaIa Decimal? @db.Decimal(6,2)`, `criteriosUsados Json?`,
    `modelo String?`, `uso Json?`, `costoUsd Decimal? @db.Decimal(10,6)`, `generadaAt DateTime?`,
    `decisionesFuera Json @default("{}")`, `diferencia Json?`; `@@index([estado, updatedAt])`.
  - `DocentePreferenciaIa`: `id`, `workspaceId`, `userId Int`, `criterios Json @default("{}")`,
    `criteriosGenerales String?`; `@@unique([workspaceId, userId])`.
  - `DocenteReglaIa`: `id`, `workspaceId`, `userId Int`, `materia String`, `texto String`,
    `origen String @default("MANUAL")` (la etapa 4 suma `SUGERIDA`), `createdAt`;
    `@@index([workspaceId, userId, materia])`.
- Produces (`tp-ia.ts`, puro):
  - Las constantes de topes y tiempos de «Global Constraints» con esos nombres.
  - `ESTADOS_IA = ["PENDIENTE","CORRIGIENDO","PROPUESTA","ERROR"] as const`, `type EstadoIa`.
  - `CRITERIOS_TP`: lista cerrada `{ clave, pregunta, porDefecto, textoSi, textoNo }[]` con claves
    `ortografiaBaja` («¿La ortografía baja puntaje?», false), `exigeVocabulario` («¿Se exige el
    vocabulario de la materia?», true), `cuentaPresentacion` («¿Cuenta la prolijidad y la
    presentación?», false), `parcialConPuntaje` («¿Una respuesta parcial tiene puntaje parcial?», true),
    `fuentesExternas` («¿La corrección puede consultar fuentes fuera del material para verificar lo que
    agregó el estudiante?», false). `type ClaveCriterio`.
  - `resolverCriterios(docente: unknown, tp: unknown): Record<ClaveCriterio, boolean>` (sistema ←
    docente ← TP; ignora claves desconocidas y valores no booleanos).
  - `CRITERIOS_GENERALES_POR_DEFECTO: string` (texto de «Pedido de Belén»: escala 1 a 10, aprueba
    desde 7, no suma puntos sueltos ni busca palabras clave; valora comprensión, causas y consecuencias,
    vocabulario de la materia, aprovechamiento del material y proceso de aprendizaje).
  - `type EstadoConsigna = "BIEN" | "INCOMPLETA" | "MAL" | "SIN_RESPUESTA"`.
  - `consignasConFallaComun(propuestas: Record<string, EstadoConsigna>[], minimo = 5, proporcion = 0.7): string[]`
    (ids de consigna en las que, con al menos `minimo` propuestas, la parte con `MAL` es ≥ `proporcion`).
  - `type Decision = "SUMA" | "NO_CUENTA" | "RESTA"` y `leerDecisiones(v: unknown): Record<string, Decision>`.
  - `turnoVencido(iniciadaAt: Date | null, ahora: Date): boolean`.
  - `MARCA_DUDOSA = /\[\[(.+?)\?\]\]/g` (formato de palabra dudosa en la transcripción: `[[palabra?]]`).

- [ ] **Step 1: Tests** en `tp-ia.test.ts`:
  - `resolverCriterios({}, {})` da los valores por defecto de las 5 claves;
    `resolverCriterios({ ortografiaBaja: true }, { ortografiaBaja: false, otra: true, exigeVocabulario: "si" })`
    → `ortografiaBaja === false`, `exigeVocabulario === true` (el texto se ignora) y sin clave `otra`.
  - `consignasConFallaComun`: 5 propuestas con `c3: "MAL"` en 4 → `["c3"]`; con 4 propuestas en total → `[]`;
    `c1` con 3 `MAL` y 2 `INCOMPLETA` de 5 → no aparece.
  - `leerDecisiones({ a: "SUMA", b: "OTRA", c: 3 })` → `{ a: "SUMA" }`.
  - `turnoVencido(null, ahora)` → true; hace 5 min → false; hace 7 min → true.
  - `"La [[Constitucion?]] de 1949".match(MARCA_DUDOSA)` encuentra una.
- [ ] **Step 2:** correr y ver que fallan.
- [ ] **Step 3:** esquema, migración (tablas, índices y FKs de arriba) y `tp-ia.ts`. Regenerar el
  cliente con `pnpm --filter @repo/db db:generate`.
- [ ] **Step 4:** tests en verde; typecheck de lo tocado.
- [ ] **Step 5:** commit «Registro docente: tablas y reglas de la corrección automática».

### Task 2: El pedido a Claude y la lectura de la respuesta

**Files:**
- Modify: `apps/fotoffice/lib/agentes/claude.ts` (`Conversacion.pedido` acepta bloques; `modelo` optativo)
- Modify: `apps/fotoffice/lib/agentes/claude.test.ts`
- Create: `apps/fotoffice/lib/registro-docente/tp-ia-pedido.ts`, `apps/fotoffice/lib/registro-docente/tp-ia-respuesta.ts`
- Test: `apps/fotoffice/lib/registro-docente/tp-ia-pedido.test.ts`, `apps/fotoffice/lib/registro-docente/tp-ia-respuesta.test.ts`

**Interfaces:**
- Consumes: `CRITERIOS_TP`, `ClaveCriterio`, `EstadoConsigna`, `CRITERIOS_GENERALES_POR_DEFECTO` (Task 1);
  `extraerJson` de `lib/agentes/periodista/salida.ts`.
- Produces (`claude.ts`): `Conversacion.pedido: string | BloqueUsuario[]` con
  `export type BloqueUsuario = Anthropic.Beta.BetaContentBlockParam`, y `Conversacion.modelo?: string`
  (por omisión `MODELO_CLAUDE`). Los usos actuales (Periodista, Buscador) no cambian.
- Produces (`tp-ia-pedido.ts`, puro):
  - `type AdjuntoIa = { tipo: "pdf" | "imagen"; mediaType: string; base64: string; titulo?: string }`.
  - `type ContextoTpIa = { materia: string; consignaGeneral: string | null; expectativas: string | null;
    consignas: { numero: number; texto: string; peso: number; respuestaEsperada: string | null }[];
    criterios: Record<ClaveCriterio, boolean>; criteriosGenerales: string; reglas: string[];
    ejemplos: EjemploIa[]; notaMaxima: number }`.
  - `type EjemploIa = { consignaTexto: string; respuesta: string; puntaje: number; comentario: string | null }`.
  - `armarPedidoCorreccion(ctx: ContextoTpIa, material: AdjuntoIa[], fotos: AdjuntoIa[]): { sistema: string; bloques: BloqueUsuario[] }`
    — orden de los bloques: material (PDF como `document`, imágenes como `image`; el **último** bloque
    del material lleva `cache_control: { type: "ephemeral" }`), texto del TP (consignas con número y
    peso, respuesta esperada o «sacala del material», expectativas, criterios en palabras, criterios
    generales, reglas, ejemplos), fotos en orden, e instrucciones con la forma del JSON.
  - `armarPedidoSugerencia(ctx: Omit<ContextoTpIa, "ejemplos" | "reglas">, material: AdjuntoIa[]): { sistema: string; bloques: BloqueUsuario[] }`.
- Produces (`tp-ia-respuesta.ts`, puro):
  - `type PropuestaIa = { consignas: { consignaId: string; transcripcion: string; dudosas: string[];
    estado: EstadoConsigna; puntaje: number; comentario: string; cita: string | null;
    respuestaEsperadaUsada: string; origenRespuesta: "DOCENTE" | "MATERIAL" }[];
    fueraDelApunte: { id: string; consignaId: string; texto: string; veredicto: "CORRECTA" | "DUDOSA" | "INCORRECTA"; fuente: string | null }[];
    alertas: { consignaId: string | null; tipo: "LECTURA" | "INTERPRETACION"; texto: string }[];
    devolucion: string }`.
  - `parsearPropuesta(texto: string, consignas: { id: string; orden: number }[]): ResultadoParseo<PropuestaIa>`
    (la IA responde por `numero` = `orden`; acá se pasa a `consignaId`; los `id` de `fueraDelApunte`
    se generan acá, `f1`, `f2`…; suma una alerta `LECTURA` si una consigna tiene 3 dudosas o más).
  - `type SugerenciaIa = { expectativas: string | null; consignas: { consignaId: string; respuestaEsperada: string; cita: string | null }[]; avisos: string[] }`
    y `parsearSugerencia(texto: string, consignas: { id: string; orden: number }[]): ResultadoParseo<SugerenciaIa>`.

- [ ] **Step 1: Tests**:
  - `claude.test.ts`: con un cliente falso que captura el pedido, `pedido: [bloqueImagen, bloqueTexto]`
    llega como `messages[0].content` igual; `modelo: "otro"` llega en `model`; sin `modelo`, `MODELO_CLAUDE`.
  - `tp-ia-pedido.test.ts`: con 1 PDF y 2 fotos, el primer bloque es `document`, el último bloque del
    material tiene `cache_control`, las fotos aparecen en orden después del texto del TP; una consigna
    sin respuesta esperada dice que se saque del material; con `fuentesExternas: false` el texto dice
    que sólo marque lo que está fuera del material; las reglas y los ejemplos aparecen;
    `JSON.stringify(armarPedidoCorreccion(...))` no contiene ningún id de consigna (sólo números).
  - `tp-ia-respuesta.test.ts`: una respuesta válida con 3 consignas se lee y queda con los `consignaId`
    correctos; falta la consigna 2 → `{ ok: false }` con un error que nombra «consigna 2»; `puntaje: 11`,
    `puntaje: "7,5"`, `numero: 9` y `estado: "REGULAR"` → error; puntaje `7.25` se lleva a `7.3`;
    `veredicto` desconocido → error; texto sin bloque JSON → error; 3 dudosas en una consigna → hay
    alerta `LECTURA` de esa consigna. `parsearSugerencia` exige una respuesta por consigna.
- [ ] **Step 2:** correr y ver que fallan.
- [ ] **Step 3:** implementar. En el sistema: corregir como la docente, no inventar lo que no se lee
  (marcar `[[palabra?]]`), no castigar ni premiar lo que está fuera del material (va aparte), no
  transcribir nombres (`[nombre]`), puntaje de 0 a 10 con un decimal por consigna, nunca la nota final.
- [ ] **Step 4:** tests en verde; `vitest run lib/agentes` sigue en verde; typecheck de lo tocado.
- [ ] **Step 5:** commit «Registro docente: pedido a Claude y lectura de la propuesta».

### Task 3: Material del TP y archivos para la IA

**Files:**
- Modify: `apps/fotoffice/lib/registro-docente/tp-almacen.ts` (material y lectura de bytes)
- Modify: `apps/fotoffice/lib/registro-docente/tp-almacen.test.ts`
- Create: `apps/fotoffice/lib/registro-docente/tp-ia-archivos.ts`
- Test: `apps/fotoffice/lib/registro-docente/tp-ia-archivos.test.ts`

**Interfaces:**
- Consumes: `clienteR2Privado`, `bucketR2Privado`, `esNoEncontrado` (`lib/ficha/adjuntos-r2.ts`); topes
  de la Task 1; `AdjuntoIa` (Task 2).
- Produces (`tp-almacen.ts`):
  - `claveDeMaterial(tpId: string, id: string, tipo: string): string` → `registro-docente/tp/<tpId>/material/<id>.<pdf|jpg|png|webp>`
    y `esClaveDeMaterial(clave: string, tpId: string): boolean` (puras; se exportan desde `tp-almacen.ts`
    o, si se prefiere, desde `tp.ts`).
  - `urlSubidaMaterial(clave: string, tipo: string, tamano: number): Promise<string>` (PUT firmado 10 min,
    tipo y tamaño en la firma, hasta `MAX_BYTES_MATERIAL`).
  - `urlVistaMaterial(clave: string): Promise<string>` (15 min, `inline`).
  - `leerObjeto(clave: string): Promise<Uint8Array>` (sólo claves de foto de entrega o de material).
  - `borrarMaterial(clave: string): Promise<void>` (idempotente).
- Produces (`tp-ia-archivos.ts`, `server-only`):
  - `contarPaginasPdf(bytes: Uint8Array): Promise<number>` (con `pdf-lib`; lanza `PDF_INVALIDO` si no abre).
  - `imagenParaIa(bytes: Uint8Array): Promise<Uint8Array>` (con `sharp`: rota según EXIF, lado mayor ≤
    `LADO_MAX_IMAGEN_IA`, JPEG calidad 85).
  - `adjuntosParaIa(material: { clave: string; tipo: string; titulo: string }[], fotos: { clave: string }[], leer?: (clave: string) => Promise<Uint8Array>): Promise<{ ok: true; material: AdjuntoIa[]; fotos: AdjuntoIa[]; bytes: number } | { ok: false; motivo: string }>`
    (`motivo` en palabras de la docente si se pasa de `MAX_BYTES_PEDIDO_IA`).

- [ ] **Step 1: Tests**:
  - `esClaveDeMaterial` acepta la clave de `claveDeMaterial` y rechaza la de otro TP, una de foto de
    entrega, `..` y `.exe`; `esClaveDeFotoTp` **rechaza** una clave de material (ajustarla si hoy la
    acepta: la carpeta `material` no es una entrega).
  - `urlSubidaMaterial` rechaza 16 MB y `text/html` antes de firmar.
  - `contarPaginasPdf` con un PDF de 3 páginas hecho en el test con `pdf-lib` → 3; bytes basura → lanza.
  - `imagenParaIa` con una PNG de 3000×2000 hecha con `sharp` → JPEG de 1568×1045 (±1).
  - `adjuntosParaIa` con un `leer` falso: PDF queda `tipo: "pdf"` sin tocar; imágenes pasan por
    `imagenParaIa`; si la suma supera `MAX_BYTES_PEDIDO_IA` → `{ ok: false }` con un motivo que dice
    «material» y «fotos».
- [ ] **Step 2:** fallan. **Step 3:** implementar. **Step 4:** verde; typecheck de lo tocado.
- [ ] **Step 5:** commit «Registro docente: material del TP en el almacén privado».

### Task 4: Lo que la IA aprende de la docente

**Files:**
- Create: `apps/fotoffice/lib/registro-docente/tp-ia-aprendizaje.ts`
- Test: `apps/fotoffice/lib/registro-docente/tp-ia-aprendizaje.test.ts`

**Interfaces:**
- Consumes: `resolverCriterios`, `CRITERIOS_GENERALES_POR_DEFECTO`, `MAX_EJEMPLOS`, `MAX_REGLAS`,
  `ClaveCriterio` (Task 1); `EjemploIa`, `PropuestaIa` (Task 2).
- Produces (puras, exportadas para test):
  - `similitud(a: string, b: string): number` (Jaccard de palabras de 4 letras o más, sin tildes ni mayúsculas).
  - `elegirEjemplos(candidatos: CandidatoEjemplo[], objetivo: { consignaId: string; texto: string }[]): EjemploIa[]`
    con `type CandidatoEjemplo = { consignaId: string; consignaTexto: string; respuesta: string; puntaje: number; comentario: string | null; aprobadaAt: Date }`:
    primero misma consigna (más recientes primero), después `similitud ≥ 0.2`; hasta 2 por consigna
    objetivo y `MAX_EJEMPLOS` en total; recorta respuesta a 600 y comentario a 300 caracteres.
  - `diferenciaConIa(propuesta: PropuestaIa, notaIa: number | null, aprobado: { puntajes: Record<string, { puntaje: number | null; comentario: string | null }>; nota: number | null; devolucion: string | null }): DiferenciaIa`
    con `type DiferenciaIa = { difNota: number | null; devolucionReescrita: boolean; consignas: Record<string, { difPuntaje: number | null; comentarioCambiado: boolean }>; sinCambios: boolean }`
    (compara textos sin espacios de más; `difNota = aprobada − IA` con 2 decimales).
- Produces (servidor, `server-only`):
  - `preferenciasDe(workspaceId: string, userId: number): Promise<{ criterios: Record<ClaveCriterio, boolean>; criteriosGenerales: string }>`
    y `guardarPreferencias(workspaceId: string, userId: number, d: { criterios: Record<string, boolean>; criteriosGenerales: string | null }): Promise<void>`.
  - `reglasDe(workspaceId: string, userId: number, materia: string): Promise<{ id: string; texto: string }[]>`,
    `agregarRegla(workspaceId: string, userId: number, materia: string, texto: string): Promise<{ ok: true } | { ok: false; error: string }>`
    (vacía, más de 300 caracteres o pasar `MAX_REGLAS` → error en palabras), `borrarRegla(workspaceId: string, userId: number, id: string): Promise<void>`,
    `editarRegla(workspaceId: string, userId: number, id: string, texto: string): Promise<{ ok: true } | { ok: false; error: string }>`.
  - `ejemplosPara(args: { workspaceId: string; docenteUserId: number; materia: string; excluirEntregaId: string; objetivo: { consignaId: string; texto: string }[] }): Promise<EjemploIa[]>`
    (lee hasta 60 correcciones aprobadas por esa docente en ese espacio y esa materia que tengan
    `DocenteCorreccionIa.propuesta`; la respuesta sale de la transcripción de la propuesta; el puntaje
    y el comentario, de lo aprobado en `DocenteCorreccion.puntajes`).
  - `registrarDiferencia(entregaId: string): Promise<void>` (calcula y guarda `DocenteCorreccionIa.diferencia`
    si hay propuesta y corrección aprobada; no lanza nunca: anota en consola y sigue).

- [ ] **Step 1: Tests** (base en memoria, mismo estilo que `tp-servidor.test.ts`):
  - `elegirEjemplos`: con 3 de la misma consigna y 5 parecidos, da 2 de la misma consigna (los más
    nuevos) y completa con parecidos; un candidato con `similitud < 0.2` no entra; una respuesta de
    900 caracteres sale con 600.
  - `diferenciaConIa`: aprobada igual a la propuesta → `sinCambios: true`, `difNota: 0`; la docente sube
    1 punto la consigna 2 → `consignas[c2].difPuntaje === 1` y `sinCambios: false`; devolución con un
    espacio de más no cuenta como reescrita.
  - `ejemplosPara`: dos docentes (`userId` 1 y 2) en el mismo espacio, más otro espacio; para la docente 1
    sólo salen sus correcciones, de su materia y de su espacio; nunca la entrega excluida;
    `JSON.stringify` del resultado no contiene el apellido, el DNI ni la `notaPrivada` sembrados.
  - `reglasDe` de la docente 2 no ve las de la docente 1; `agregarRegla` con 31 reglas → error.
  - `preferenciasDe` sin fila → valores por defecto y `CRITERIOS_GENERALES_POR_DEFECTO`.
- [ ] **Step 2:** fallan. **Step 3:** implementar. **Step 4:** verde; typecheck de lo tocado.
- [ ] **Step 5:** commit «Registro docente: la corrección automática aprende el criterio de cada docente».

### Task 5: Motor de la corrección automática y «Sugerir criterios»

**Files:**
- Create: `apps/fotoffice/lib/registro-docente/tp-ia-servidor.ts`
- Test: `apps/fotoffice/lib/registro-docente/tp-ia-servidor.test.ts`

**Interfaces:**
- Consumes: `conversar`, `ClienteClaude`, `DepsClaude`, `MODELO_CLAUDE` (`claude.ts`); `armarPedidoCorreccion`,
  `armarPedidoSugerencia`, `parsearPropuesta`, `parsearSugerencia` (Task 2); `adjuntosParaIa`, `leerObjeto`
  (Task 3); `preferenciasDe`, `reglasDe`, `ejemplosPara` (Task 4); `notaPonderada` (`tp.ts`),
  `presentarNota` (`notas.ts`), `obtenerCurso`, `reglasDeEstudiante` (`servidor.ts`).
- Produces:
  - `type DepsIa = DepsClaude & { leer?: (clave: string) => Promise<Uint8Array>; ahora?: () => number }`.
  - `encolarCorreccionIa(entregaId: string): Promise<boolean>` — si el TP tiene `corregirConIa` y la
    entrega está `ENTREGADA`, deja `estado: "PENDIENTE"`, `intentos: 0`, `lote: null`, `error: null`
    (upsert por `entregaId`). Devuelve false (y no escribe) si el TP no usa IA, si la entrega no está
    `ENTREGADA` o si la tabla no existe (`P2021`).
  - `correrCorreccionIa(entregaId: string, deps?: DepsIa): Promise<{ estado: EstadoIa | "SIN_TURNO"; motivo?: string }>`:
    1. Toma el turno con `updateMany` condicional (`PENDIENTE`, o `ERROR` con `intentos < MAX_INTENTOS_IA`, o
       `CORRIGIENDO` con `turnoVencido`) → `CORRIGIENDO`, `intentos + 1`, `lote` nuevo, `iniciadaAt`.
       Si no lo toma: `SIN_TURNO`.
    2. Lee sólo `entrega.{id,tpId,estado,updatedAt}`, consignas, `DocenteTpIa`, curso (`materia`), material
       y fotos; arma el contexto (criterios con `resolverCriterios(preferencias, tpIa.criterios)`, reglas y
       ejemplos de `tpIa.docenteUserId`; sin `docenteUserId`, sin reglas ni ejemplos).
    3. `conversar` con `hasta = ahora + HASTA_CORRECCION_MS`, `conBusqueda = criterios.fuentesExternas`,
       `maxBusquedas: MAX_BUSQUEDAS_IA`, modelo `REGISTRO_DOCENTE_IA_MODELO || MODELO_CLAUDE`.
    4. Guarda **sólo si** `estado = CORRIGIENDO` y `lote` sigue siendo el suyo, y la entrega sigue
       `ENTREGADA` con el mismo `updatedAt`: `PROPUESTA`, `propuesta`, `notaIa` (ponderada y
       presentada con las reglas del estudiante), `criteriosUsados` (`{ criterios, criteriosGenerales,
       reglas, expectativas, ejemplos: n }`), `modelo`, `uso`, `costoUsd`, `generadaAt`, `versionEntrega`.
       Si falló: `ERROR` con `error` legible y el uso/costo que hubo. Nunca lanza.
  - `pendientesIa(ahora: Date, tope: number): Promise<string[]>` (ids de entrega: `PENDIENTE` más viejas
    primero; luego `CORRIGIENDO` vencidas; luego `ERROR` con `intentos < MAX_INTENTOS_IA` y `updatedAt`
    de hace más de 5 min).
  - `volverACorregir(workspaceId: string, entregaId: string): Promise<{ ok: true } | { ok: false; error: string }>`
    (filtra por espacio; no si la entrega está `APROBADA` o `BORRADOR`, ni si el TP no usa IA; deja
    `PENDIENTE` con `intentos: 0`).
  - `sugerirCriterios(workspaceId: string, tpId: string, deps?: DepsIa): Promise<{ ok: true; sugerencia: SugerenciaIa } | { ok: false; error: string }>`
    (sin material → error «Subí primero el cuadernillo o el material»; suma el costo a
    `DocenteTpIa.costoSugerirUsd`; no guarda la sugerencia: la docente la revisa en el formulario).

- [ ] **Step 1: Tests** (base en memoria + `ClienteClaude` falso que captura los pedidos + `leer` falso):
  - Camino feliz: entrega `ENTREGADA` con 3 consignas 40/30/30 y propuesta 10/5/7 → `PROPUESTA`,
    `notaIa` 7.6 presentada con las reglas del curso, `costoUsd > 0`, `modelo` y `criteriosUsados` guardados.
  - Privacidad: estudiante sembrado con apellido «Zarlenga», DNI «40111222» y `notaPrivada`
    «SECRETO-NP»: ninguno aparece en `JSON.stringify` de los pedidos capturados.
  - Carrera: el cliente falso, mientras «piensa», cambia `updatedAt` de la entrega y llama a
    `encolarCorreccionIa` → el resultado no se guarda como `PROPUESTA` y queda `PENDIENTE` para correr de nuevo.
  - Dos `correrCorreccionIa` a la vez sobre la misma entrega: uno solo llama al cliente; el otro `SIN_TURNO`.
  - Respuesta inválida dos veces → `ERROR` con motivo; con 3 intentos ya hechos no toma turno.
  - `CORRIGIENDO` hace 7 minutos → `pendientesIa` la devuelve y `correrCorreccionIa` la retoma.
  - `adjuntosParaIa` devuelve `{ ok: false }` → `ERROR` sin llamar al cliente.
  - `fuentesExternas` apagado → el pedido no lleva herramienta de búsqueda; prendido → la lleva con `max_uses: 3`.
  - `encolarCorreccionIa` con TP sin IA → false; con `P2021` simulado → false sin lanzar.
  - `volverACorregir` desde otro espacio → error; de una entrega `APROBADA` → error.
  - `sugerirCriterios` sin material → error; con material → sugerencia leída y costo sumado.
- [ ] **Step 2:** fallan. **Step 3:** implementar. **Step 4:** verde; typecheck de lo tocado.
- [ ] **Step 5:** commit «Registro docente: corrección automática en segundo plano con reintento».

### Task 6: Engancharlo con la etapa 2 (entrega, bandeja, corrección y tarea programada)

**Files:**
- Modify: `apps/fotoffice/lib/registro-docente/tp-estudiante.ts` (`entregar` devuelve el id)
- Modify: `apps/fotoffice/lib/registro-docente/tp-servidor.ts` (`bandejaTp`, `entregaParaCorregir`, `guardarCorreccion`)
- Modify: `apps/fotoffice/lib/registro-docente/tp-formulario.ts` (decisiones sobre lo «fuera del apunte»)
- Create: `apps/fotoffice/lib/registro-docente/tp-ia-vista.ts` (lectura tolerante para pantallas y ajustes del TP)
- Create: `apps/fotoffice/app/api/cron/registro-docente-ia/route.ts`
- Modify: `apps/fotoffice/vercel.json` (cron `/api/cron/registro-docente-ia`, `*/5 * * * *`)
- Modify: `apps/fotoffice/app/estudiantes/tp/[codigo]/actions.ts`, `apps/fotoffice/app/estudiantes/tp/[codigo]/page.tsx` (`maxDuration = 300`)
- Test: `tp-servidor.test.ts`, `tp-estudiante.test.ts`, `tp-formulario.test.ts`, `tp-ia-vista.test.ts`, `app/estudiantes/tp/[codigo]/actions.test.ts`

**Interfaces:**
- Consumes: Task 4 (`registrarDiferencia`), Task 5 (`encolarCorreccionIa`, `correrCorreccionIa`, `pendientesIa`).
- Produces:
  - `entregar(codigo, userId)` → `{ ok: true; entregaId: string; recienEntregada: boolean } | { ok: false; error: string }`
    (`recienEntregada` false si ya estaba `ENTREGADA`).
  - `entregarAction`: si `recienEntregada` y `await encolarCorreccionIa(entregaId)`, `after(() => correrCorreccionIa(entregaId))`.
    Al estudiante le sigue devolviendo `{ ok: true }` (no se entera de la IA).
  - `tp-ia-vista.ts`: `iaDeEntrega(entregaId: string): Promise<VistaIa | null>` y `iaDeTp(tpId: string): Promise<{ porEntrega: Map<string, ResumenIa>; fallaComun: string[]; costoUsd: number } | null>`
    (null si la tabla no existe), `ajustesIaDeTp(tpId: string): Promise<AjustesIaTp | null>`,
    `guardarAjustesIaTp(workspaceId: string, tpId: string, userId: number, a: { corregirConIa: boolean; expectativas: string | null; criterios: Record<string, boolean> }): Promise<{ ok: true } | { ok: false; error: string }>`
    (si `docenteUserId` está vacío lo toma de quien guarda). Con
    `type ResumenIa = { estado: EstadoIa; alertas: number; notaIa: number | null }` y
    `type VistaIa = { estado: EstadoIa; error: string | null; propuesta: PropuestaIa | null; notaIa: number | null; generadaAt: string | null; decisionesFuera: Record<string, Decision>; costoUsd: number | null; vigente: boolean }`
    (`vigente` = `versionEntrega` igual al `entregadaAt` actual de la entrega; R2).
  - `bandejaTp` suma `ia: ResumenIa | null` a cada fila y `iaTp: { fallaComun: string[]; costoUsd: number } | null`.
  - `entregaParaCorregir` suma `ia: VistaIa | null`, `fallaComun: string[]` y `correccion.updatedAt: string`
    (ISO; lo usa `hayPropuestaNueva` en la Task 8).
  - `DatosCorreccion` suma `decisionesFuera?: Record<string, Decision>`; `leerFormularioCorreccion` lee
    campos `fuera_<id>`. `guardarCorreccion` guarda las decisiones en `DocenteCorreccionIa` **fuera** de
    la transacción de la etapa 2 y, al aprobar, llama a `registrarDiferencia` (las dos cosas toleran
    `P2021` y nunca hacen fallar la aprobación).
  - Cron: `GET/POST` autorizado con `isAuthorizedCronRequest` (como `agente-periodista`), `maxDuration = 300`,
    corre hasta 3 de `pendientesIa(ahora, 3)` a la vez (Promise.all), con el mismo plazo.

- [ ] **Step 1: Tests**:
  - `tp-estudiante.test.ts`: `entregar` devuelve `entregaId` y `recienEntregada: true`; el segundo toque
    `recienEntregada: false`. Test de fuente: `tp-estudiante.ts` no menciona `docenteCorreccionIa` ni importa `tp-ia`.
  - `verTp` de una entrega con propuesta de la IA sin aprobar no devuelve nota, comentarios ni devolución.
  - `actions.test.ts` (estudiante): con `entregar` → `recienEntregada: true` y `encolarCorreccionIa` → true,
    se registra un `after`; con `recienEntregada: false` no.
  - `tp-servidor.test.ts`: con `prisma.docenteCorreccionIa` lanzando `P2021`, `bandejaTp`,
    `entregaParaCorregir` y `guardarCorreccion(..., aprobar = true)` funcionan como en la etapa 2
    (`ia: null`); aprobar con una propuesta guardada deja `diferencia` con `sinCambios` correcto;
    `decisionesFuera` se guarda.
  - `tp-ia-vista.test.ts`: `iaDeTp` con 5 propuestas, 4 con la consigna 3 `MAL` → `fallaComun` con su id;
    `vigente: false` si la entrega cambió después de la propuesta; `guardarAjustesIaTp` de otro espacio → error.
  - `tp-formulario.test.ts`: `fuera_f1=SUMA` y `fuera_f2=OTRA` → `{ f1: "SUMA" }`.
- [ ] **Step 2:** fallan. **Step 3:** implementar (leer las guías de `after` y `maxDuration` primero).
- [ ] **Step 4:** verde; typecheck de lo tocado.
- [ ] **Step 5:** commit «Registro docente: la corrección automática arranca sola al entregar».

### Task 7: Pantallas de la docente para preparar el TP

**Files:**
- Modify: `apps/fotoffice/app/(shell)/registro-docente/cursos/[id]/tp/formulario-tp.tsx`
- Modify: `apps/fotoffice/app/(shell)/registro-docente/cursos/[id]/tp/actions.ts` (+ `actions.test.ts`)
- Modify: `.../tp/nuevo/page.tsx`, `.../tp/[tpId]/editar/page.tsx` (`maxDuration = 300` en editar)
- Create: `.../tp/[tpId]/editar/materiales.tsx` (subir, ver y borrar material)
- Create: `apps/fotoffice/app/(shell)/registro-docente/correccion-automatica/page.tsx` y `actions.ts`
  (criterios por defecto, criterios generales y reglas por materia de la docente)
- Modify: el menú o tablero del Registro docente para llegar a «Corrección automática»

**Interfaces:**
- Consumes: `guardarAjustesIaTp`, `ajustesIaDeTp` (Task 6); `sugerirCriterios` (Task 5);
  `preferenciasDe`, `guardarPreferencias`, `reglasDe`, `agregarRegla`, `editarRegla`, `borrarRegla` (Task 4);
  `urlSubidaMaterial`, `urlVistaMaterial`, `borrarMaterial`, `claveDeMaterial` (Task 3); `contarPaginasPdf` (Task 3).
- Produces (acciones, todas con `contextoRegistro("MANAGE")`; `userId` y `workspaceId` de la sesión):
  `pedirSubidaMaterialAction(tpId, tipo, tamano)`, `confirmarMaterialAction(tpId, clave, titulo)` (cuenta
  páginas y frena si se pasa de `MAX_PAGINAS_MATERIALES` o de `MAX_MATERIALES_TP`, y borra el objeto),
  `borrarMaterialAction(tpId, materialId)`, `sugerirCriteriosAction(tpId)`; `guardarTpAction` además
  guarda los ajustes de IA con `guardarAjustesIaTp` después de crear o editar el TP.

- Pantalla del TP (nuevo y editar), en este orden: lo de la etapa 2; «Expectativas de aprendizaje»
  (texto); interruptor «Proponer la corrección automáticamente» (prendido por defecto en un TP
  nuevo; ayuda: «Nada le llega al estudiante sin tu aprobación»); los 5 criterios como sí/no,
  arrancando con los valores de la docente; en editar, «Material del TP» (PDF o fotos del cuadernillo,
  «no hace falta subrayarlo») y el botón «Sugerir respuestas desde el material», que completa la
  respuesta esperada de cada consigna y las expectativas vacías **en el formulario, sin guardar**, y
  muestra los avisos (por ejemplo una fecha de la consigna que no coincide con el material).
- Pantalla «Corrección automática»: los 5 criterios por defecto, el texto de criterios generales
  (con el por defecto si está vacío) y, por cada materia de sus cursos, la lista de reglas para
  agregar, editar o borrar. Texto de ayuda: «Estas reglas sólo las usa la corrección de tus trabajos».
- Si falta `ANTHROPIC_API_KEY`, el interruptor se ve apagado y deshabilitado con «La corrección
  automática no está disponible por ahora».

- [ ] **Step 1: Tests** de acciones: sin permiso `MANAGE` vuelve al tablero; `confirmarMaterialAction` con
  un PDF de 120 páginas (simulado) devuelve error y borra el objeto; con una clave de otro TP, error;
  `sugerirCriteriosAction` pasa el `workspaceId` de la sesión; las reglas se guardan con el `userId` de la
  sesión, nunca con uno del formulario.
- [ ] **Step 2:** fallan. **Step 3:** construir, siguiendo el estilo de las pantallas actuales del Registro.
- [ ] **Step 4:** verde; typecheck de lo tocado; mirar las pantallas en el navegador local (sin base
  real alcanza con que compilen y rendericen con datos simulados si el proyecto lo permite; si no, se
  ven en la Task 9).
- [ ] **Step 5:** commit «Registro docente: material, criterios y reglas para la corrección automática».

### Task 8: Pantalla de corrección con la propuesta editable

**Files:**
- Modify: `apps/fotoffice/app/(shell)/registro-docente/cursos/[id]/tp/[tpId]/entregas/[entregaId]/correccion.tsx`
- Modify: `.../entregas/[entregaId]/page.tsx` (`maxDuration = 300`)
- Modify: `.../tp/[tpId]/page.tsx` (bandeja)
- Modify: `.../tp/actions.ts` (+ `actions.test.ts`): `volverACorregirAction`
- Create: `apps/fotoffice/lib/registro-docente/tp-ia-pantalla.ts` (puro: valores iniciales y textos)
- Test: `apps/fotoffice/lib/registro-docente/tp-ia-pantalla.test.ts`

**Interfaces:**
- Consumes: `VistaIa`, `ResumenIa`, `fallaComun` (Task 6); `volverACorregir`, `correrCorreccionIa` (Task 5);
  `MARCA_DUDOSA` (Task 1).
- Produces (`tp-ia-pantalla.ts`):
  - `valoresIniciales(correccion: EntregaParaCorregir["correccion"], ia: VistaIa | null, consignaIds: string[]): { puntajes: Record<string, { puntaje: string; comentario: string }>; devolucion: string; desdePropuesta: boolean }`
    (si la docente ya guardó algo, eso; si no, la propuesta con coma decimal, «7,5»; si no, vacío).
  - `hayPropuestaNueva(correccionUpdatedAt: string | null, ia: VistaIa | null): boolean` (propuesta
    generada después del último guardado de la docente → cartel «Hay una propuesta nueva» con botón
    «Usar la propuesta», que reemplaza los campos en pantalla sin guardar).
  - `partesTranscripcion(texto: string): { texto: string; dudosa: boolean }[]`.
  - `textoEstadoIa(estado: EstadoIa | null, alertas: number): string` («Corrigiendo…», «Propuesta lista»,
    «Revisar: 2 alertas», «No se pudo corregir»).
  - `volverACorregirAction(fd)` → `volverACorregir(ctx.workspaceId, entregaId)` y, si va bien,
    `after(() => correrCorreccionIa(entregaId))`; vuelve con `?ok=`.

- Pantalla de corrección (las fotos al lado, como en la etapa 2): arriba, las alertas de lectura o
  interpretación y, si corresponde, «Casi todos tuvieron mal la consigna N: revisá si la pregunta
  está bien escrita». Por consigna: transcripción con las dudosas resaltadas, estado, puntaje y
  comentario editables, cita del material, respuesta esperada usada (con «sacada del material» si
  corresponde) y la «Información fuera del apunte» con su veredicto, su fuente y tres botones
  «Suma», «No cuenta», «Resta» (ayuda: «Si suma o resta, ajustá el puntaje de la consigna»). Debajo,
  la cuenta de la nota sugerida («40 % × 10 + 30 % × 5 + 30 % × 7 = 7,6») que se recalcula al editar.
  Mientras está `PENDIENTE` o `CORRIGIENDO`: «Estamos preparando la propuesta, tarda un par de
  minutos» y la página se refresca sola cada 10 s. En `ERROR`: el motivo y «Volver a corregir». Con
  `vigente: false`: «El estudiante cambió la entrega después de esta propuesta». El costo estimado se
  ve chico, al pie.
- Bandeja: columna con `textoEstadoIa` por fila, el aviso de falla común y el costo total del TP.

- [ ] **Step 1: Tests** de `tp-ia-pantalla.ts`: sin guardado y con propuesta 7.5 → `"7,5"` y
  `desdePropuesta: true`; con guardado de la docente → lo guardado; `hayPropuestaNueva` verdadero sólo
  si `generadaAt` es posterior; `partesTranscripcion("La [[Constitucion?]] de 1949")` → tres partes con
  la del medio dudosa; `textoEstadoIa("PROPUESTA", 2)` → «Revisar: 2 alertas». Acción: `volverACorregirAction`
  de otro espacio no registra `after`.
- [ ] **Step 2:** fallan. **Step 3:** construir. **Step 4:** verde; typecheck de lo tocado.
- [ ] **Step 5:** commit «Registro docente: la docente revisa y ajusta la propuesta automática».

### Task 9: Verificación de punta a punta

- [ ] Crear una **rama temporal de Neon** en el proyecto `divine-hall-10689679` desde
  `br-old-rain-adwthzng` (nunca producción ni el espacio real de Belén). Aplicar ahí las migraciones
  `20270326100000_registro_docente_tp` (si la rama no la tiene) y `20270326110000_registro_docente_tp_ia`
  y registrarlas con `prisma migrate resolve --applied`. Levantar FOTOFFICE local contra esa rama.
- [ ] En un espacio y curso de prueba: crear un TP **con contenido inventado** (no trabajos reales):
  un cuadernillo sintético de 2 páginas hecho con `pdf-lib` (por ejemplo «Las huelgas de 1954» con
  datos inventados), 3 consignas 40/30/30, una consigna con un año distinto al del material, y dos
  «hojas» de estudiante generadas como imagen con `sharp` (texto sobre fondo claro, con una palabra
  borroneada). Guardar el script en el scratchpad, no en el repo.
- [ ] «Sugerir respuestas desde el material»: completa las respuestas esperadas y avisa la diferencia de año.
- [ ] Entregar con una cuenta de estudiante de prueba. **Si hay `ANTHROPIC_API_KEY` local**, correr la IA
  real una vez: la propuesta llega a `PROPUESTA` en menos de 4 minutos, con transcripción, dudosas,
  puntajes, devolución, costo y modelo. **Si no hay clave**, correr `correrCorreccionIa` con un cliente
  falso que devuelve una propuesta fija.
- [ ] Revisar y aprobar cambiando un puntaje: la nota llega a la planilla y a «Mis cursos»; `diferencia`
  queda guardada. Con la cuenta del estudiante, antes de aprobar, no se ve nada de la propuesta.
- [ ] Cambiar una foto mientras corre (foco 1) y pedir «Volver a corregir».
- [ ] Llamar a `/api/cron/registro-docente-ia` con el secreto del cron y ver que retoma un `ERROR`.
- [ ] Borrar la rama temporal de Neon y anotar en el PR el costo de la corrección real.
