# Planificación clase por clase y biblioteca — Plan de construcción

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que el docente arme su planificación por número de clase (unidades → clases con temas, material, tarea, TP modelo y notas privadas), la comparta entre cursos, la copie, marque al dar clase qué se dio (libro de temas) y publique versiones en una biblioteca que otros docentes buscan y copian.

**Architecture:** Tablas nuevas `DocentePlanificacion`, `DocentePlanUnidad`, `DocentePlanClase`, `DocentePlanMaterial`, `DocenteAvance` y `DocenteBibliotecaVersion`; `DocenteCurso` gana `planificacionId`. Reglas puras en `lib/registro-docente/planificacion.ts`; archivos en el bucket privado R2 vía `lib/ficha/adjuntos-r2.ts`; tres módulos de servidor (planificación propia, avance por curso, biblioteca) que siempre filtran por `workspaceId`; pantallas bajo `app/(shell)/registro-docente/`. La biblioteca guarda una foto JSON de la planificación al publicar.

**Tech Stack:** Next.js (versión nueva: leer `apps/fotoffice/node_modules/next/dist/docs/` antes de escribir pantallas), Prisma (`@repo/db`), Vitest, Cloudflare R2 (S3 SDK), Tailwind.

**Spec:** `docs/superpowers/specs/2026-12-15-fotoffice-planificacion-docente-design.md`

## Global Constraints

- Rama `docs/registro-docente-planificacion`, creada desde `origin/main`. El worktree no tiene dependencias: correr `pnpm install` en la raíz del worktree antes de la Tarea 1.
- Migración: `packages/db/prisma/migrations/20270328090000_registro_docente_planificacion/migration.sql`, escrita a mano (CREATE TABLE + índices + FKs). **No se aplica en producción** desde este plan; sólo en la rama temporal de Neon de la Tarea 9.
- Todas las funciones de servidor reciben `workspaceId` y filtran por él: un id de otro espacio nunca encuentra nada (mismo contrato que `lib/registro-docente/servidor.ts`).
- Acceso: pantallas con `requireRegistro("MANAGE")` y acciones con `contextoRegistro("MANAGE")` (`lib/registro-docente/contexto.ts`). Superadministrador = `getAuthUser()` con `globalRole === "SUPER_ADMIN"`.
- Las consultas de biblioteca leen sólo `DocenteBibliotecaVersion`; nunca cursos, estudiantes, notas, asistencia ni avance.
- Las **notas privadas** (`notasPrivadas`) nunca entran a una versión publicada. Al **copiar dentro de la misma cuenta** sí se copian; al copiar desde la biblioteca no existen.
- Tipos de archivo de material: `application/pdf` (máx. 20 MB = 20 971 520 bytes), `image/jpeg`, `image/png`, `image/webp` (máx. 8 MB = 8 388 608 bytes). Máximo 20 materiales por clase.
- Claves R2: `registro-docente/plan/<planificacionId>/<materialId>.<ext>` y `registro-docente/biblioteca/<versionId>/<n>.<ext>` (n = 1, 2, … en orden de aparición). Extensiones: pdf, jpg, png, webp. URL de subida firmada 10 min; de vista 15 min.
- Estados de avance: `COMPLETA`, `PARCIAL`, `SALTEADA`. Próxima clase = primera clase, en orden de numeración, sin avance `COMPLETA` ni `SALTEADA` en ese curso.
- Numeración: correlativa en toda la planificación, por orden de unidad y luego orden de clase, empezando en 1. No se guarda: se calcula al leer.
- TP modelo: `{ titulo: string; consignas: { texto: string; peso: number }[] }`, de 1 a 10 consignas, pesos enteros 1–100 que suman exactamente 100.
- Visibilidad de versión: `PUBLICA` o `ENLACE`. Token de enlace: 24 caracteres aleatorios url-safe (`crypto.randomBytes(18).toString("base64url")`).
- Textos de pantalla en español rioplatense, claros para alguien no técnico. Commits en español.

## Review Focus

1. Un docente con dos cursos en la misma planificación marca la clase 5 en 4° A: 4° B sigue mostrando su propia próxima clase (el avance nunca se mezcla entre cursos). → test en Tarea 4.
2. El docente borra o reordena una clase ya dada: el libro de temas sigue mostrando el número, título y temas del momento en que se dio. → test en Tarea 4.
3. Una versión publicada con un archivo no confirmado como propio: en la versión aparece sólo como referencia por nombre, sin clave R2, y las notas privadas no aparecen en ningún lado del JSON. → test en Tarea 1 y Tarea 5.
4. El autor borra su planificación o un archivo después de publicar: la versión y sus archivos siguen funcionando y quien la copia recibe todo. → test en Tarea 5.
5. Un docente intenta ver, copiar o retirar una versión retirada, o retirar la de otro sin ser superadministrador: no puede. → test en Tarea 5.

---

### Task 1: Esquema, migración y reglas puras

**Files:**
- Modify: `packages/db/prisma/schema.prisma` (modelos nuevos junto a los `Docente*`; relación en `DocenteCurso` y `DocenteClase`)
- Create: `packages/db/prisma/migrations/20270328090000_registro_docente_planificacion/migration.sql`
- Create: `apps/fotoffice/lib/registro-docente/planificacion.ts`
- Test: `apps/fotoffice/lib/registro-docente/planificacion.test.ts`

**Modelos** (nombres de campos exactos; `@id @default(cuid())`, `createdAt`/`updatedAt` como los demás `Docente*`):
- `DocentePlanificacion`: `workspaceId`, `titulo`, `materia`, `anio`, `nivel` (`PRIMARIO`|`SECUNDARIO`|`TERCIARIO`), `descripcion String?`, `copiadaDeId String?` (planificación origen, sin FK), `copiadaDeVersionId String?` (sin FK); relaciones `unidades`, `clases`, `cursos DocenteCurso[]`, `versiones DocenteBibliotecaVersion[]`. `@@index([workspaceId])`.
- `DocentePlanUnidad`: `planificacionId` (Cascade), `orden Int`, `titulo`, `descripcion String?`; `clases`. `@@index([planificacionId])`.
- `DocentePlanClase`: `planificacionId` (Cascade), `unidadId` (Cascade), `orden Int`, `titulo`, `temas String @default("")`, `tarea String?`, `tpModelo Json?`, `notasPrivadas String?`; `materiales`, `avances`. `@@index([unidadId])`, `@@index([planificacionId])`.
- `DocentePlanMaterial`: `claseId` (Cascade), `orden Int`, `tipo` (`ARCHIVO`|`ENLACE`|`REFERENCIA`), `titulo`, `clave String?`, `nombreArchivo String?`, `mime String?`, `tamano Int?`, `url String?`, `referencia String?`. `@@index([claseId])`.
- `DocenteAvance`: `cursoId` (Cascade), `claseId` → `DocenteClase` (Cascade), `planClaseId String?` → `DocentePlanClase` (SetNull), `estado`, `nota String?`, `numero Int`, `titulo`, `temas`. `@@index([cursoId])`, `@@index([claseId])`.
- `DocenteBibliotecaVersion`: `planificacionId String?` (SetNull), `workspaceId` (autor), `numero Int`, `titulo`, `materia`, `anio`, `nivel`, `descripcion String?`, `autorNombre`, `visibilidad`, `token String @unique`, `contenido Json`, `cantidadUnidades Int`, `cantidadClases Int`, `copias Int @default(0)`, `publicadaAt DateTime @default(now())`, `retiradaAt DateTime?`, `retiradaPorUserId Int?`. `@@unique([planificacionId, numero])`, `@@index([visibilidad, retiradaAt])`, `@@index([materia, anio])`.
- `DocenteCurso`: `planificacionId String?` → `DocentePlanificacion` (SetNull); `avances DocenteAvance[]`. `DocenteClase`: `avances DocenteAvance[]`.

**Interfaces — Produces (en `planificacion.ts`, sin `server-only`):**
```ts
export const NIVELES = ["PRIMARIO", "SECUNDARIO", "TERCIARIO"] as const;
export const ESTADOS_AVANCE = ["COMPLETA", "PARCIAL", "SALTEADA"] as const;
export const TIPOS_MATERIAL = ["ARCHIVO", "ENLACE", "REFERENCIA"] as const;
export const MAX_MATERIALES_POR_CLASE = 20;
export type EstadoAvance = (typeof ESTADOS_AVANCE)[number];
export type TpModelo = { titulo: string; consignas: { texto: string; peso: number }[] };
export function numerarClases<U extends { id: string; orden: number }, C extends { id: string; unidadId: string; orden: number }>(unidades: U[], clases: C[]): (C & { numero: number })[];
export function proximaClase<C extends { id: string; numero: number }>(clases: C[], avances: { planClaseId: string | null; estado: EstadoAvance }[]): C | null;
export function validarArchivoMaterial(mime: string, tamano: number): string | null; // null = válido; si no, el mensaje para mostrar
export function extensionDeMaterial(mime: string): "pdf" | "jpg" | "png" | "webp" | null;
export function claveMaterialPlan(planificacionId: string, materialId: string, mime: string): string;
export function claveMaterialBiblioteca(versionId: string, n: number, mime: string): string;
export function leerTpModelo(v: unknown): TpModelo | null; // valida forma, 1–10 consignas, pesos enteros 1–100 que suman 100
export function validarUrl(v: string): boolean; // sólo http/https
export type MaterialPublicado =
  | { tipo: "ARCHIVO"; titulo: string; clave: string; nombreArchivo: string; mime: string; tamano: number; confirmadoPorUserId: number; confirmadoAt: string }
  | { tipo: "ENLACE"; titulo: string; url: string }
  | { tipo: "REFERENCIA"; titulo: string; referencia: string };
export type ContenidoVersion = { unidades: { titulo: string; descripcion: string | null; clases: { titulo: string; temas: string; tarea: string | null; tpModelo: TpModelo | null; materiales: MaterialPublicado[] }[] }[] };
/** Arma la foto a publicar. `confirmados`: materialId → clave destino en la biblioteca. Un ARCHIVO no confirmado pasa a REFERENCIA con `referencia = nombreArchivo ?? titulo`. Nunca incluye notasPrivadas. */
export function armarContenidoVersion(plan: PlanParaPublicar, confirmados: Map<string, string>, confirmadoPor: { userId: number; at: Date }): ContenidoVersion;
export type PlanParaPublicar = { unidades: { id: string; orden: number; titulo: string; descripcion: string | null }[]; clases: { id: string; unidadId: string; orden: number; titulo: string; temas: string; tarea: string | null; tpModelo: unknown; notasPrivadas: string | null; materiales: { id: string; orden: number; tipo: string; titulo: string; clave: string | null; nombreArchivo: string | null; mime: string | null; tamano: number | null; url: string | null; referencia: string | null }[] }[] };
export function generarTokenEnlace(): string;
```

- [ ] **Step 1: Tests que fallan** en `planificacion.test.ts`:
  - `numerarClases`: unidades con orden 2 y 1 (ids «u2», «u1»), clases en desorden → la primera clase de «u1» es número 1; la primera de «u2» sigue a la última de «u1».
  - `proximaClase`: avances `[{planClaseId:"c1",estado:"COMPLETA"},{planClaseId:"c2",estado:"PARCIAL"}]` → devuelve c2; con c2 `SALTEADA` → c3; todas completas → `null`; avance con `planClaseId: null` se ignora.
  - `validarArchivoMaterial("application/pdf", 20_971_520)` → null; `20_971_521` → mensaje; `"image/png", 8_388_609` → mensaje; `"text/plain", 10` → mensaje; tamaño 0 → mensaje.
  - `claveMaterialPlan("p1","m1","image/jpeg")` → `"registro-docente/plan/p1/m1.jpg"`; `claveMaterialBiblioteca("v1",3,"application/pdf")` → `"registro-docente/biblioteca/v1/3.pdf"`.
  - `leerTpModelo`: pesos [40,30,30] válido; [40,30] → null; [50.5,49.5] → null; 0 consignas → null; 11 consignas → null; texto vacío → null.
  - `validarUrl("https://a.com")` true; `"javascript:alert(1)"` false; `"ftp://x"` false.
  - `armarContenidoVersion`: un plan con un ARCHIVO confirmado, uno sin confirmar, un ENLACE y `notasPrivadas: "SECRETO"` → el confirmado sale con la clave destino y `confirmadoPorUserId`; el no confirmado sale `{tipo:"REFERENCIA", referencia: nombreArchivo}`; `JSON.stringify(resultado)` no contiene `"SECRETO"`; unidades y clases en orden.
  - `generarTokenEnlace()` → 24 caracteres `[A-Za-z0-9_-]`, dos llamadas distintas.
- [ ] **Step 2:** `cd apps/fotoffice && npx vitest run lib/registro-docente/planificacion.test.ts` → FAIL (módulo inexistente).
- [ ] **Step 3:** Implementar `planificacion.ts` y agregar los modelos al esquema; escribir `migration.sql` equivalente a mano.
- [ ] **Step 4:** Tests en verde; `pnpm --filter @repo/db exec prisma validate` y `pnpm --filter @repo/db exec prisma generate` sin errores.
- [ ] **Step 5:** Commit «Agregar el modelo y las reglas de la planificación docente».

### Task 2: Archivos de material en R2

**Files:**
- Create: `apps/fotoffice/lib/registro-docente/plan-almacen.ts`
- Modify: `apps/fotoffice/lib/ficha/adjuntos-r2.ts` (sólo si hace falta exportar algo; agregar `copiarObjeto` ahí si no existe)
- Test: `apps/fotoffice/lib/registro-docente/plan-almacen.test.ts`

**Interfaces:**
- Consumes: `clienteR2Privado`, `bucketR2Privado`, `adjuntosR2Configurado`, `urlDeSubida(clave, tipo, tamano)`, `tamanoReal(clave)`, `borrarObjeto(clave)` de `lib/ficha/adjuntos-r2.ts`; `claveMaterialPlan`, `validarArchivoMaterial` de Task 1.
- Produces:
```ts
export function almacenPlanConfigurado(): boolean;
export async function urlSubidaMaterial(clave: string, mime: string, tamano: number): Promise<string>; // 600 s
export async function urlVistaMaterial(clave: string, nombreArchivo: string): Promise<string>; // 900 s, inline
export async function tamanoMaterial(clave: string): Promise<number | null>;
export async function copiarMaterial(origen: string, destino: string): Promise<void>; // CopyObjectCommand dentro del mismo bucket
export async function borrarMaterial(clave: string): Promise<void>; // no falla si no existe
```
- [ ] **Step 1:** Tests con `vi.mock("@aws-sdk/client-s3")` y `vi.mock("@aws-sdk/s3-request-presigner")`: `copiarMaterial` manda `CopyObjectCommand` con `Bucket`, `Key: destino` y `CopySource: "<bucket>/<origen>"` (con el origen codificado con `encodeURIComponent` por segmento); `urlVistaMaterial` firma por 900 s con `ResponseContentDisposition` inline; `urlSubidaMaterial` firma por 600 s.
- [ ] **Step 2:** Correr → FAIL. **Step 3:** Implementar reutilizando el cliente de `adjuntos-r2.ts`. **Step 4:** Verde. **Step 5:** Commit «Guardar el material de la planificación en el almacenamiento privado».

### Task 3: Servidor de la planificación propia

**Files:**
- Create: `apps/fotoffice/lib/registro-docente/plan-servidor.ts`
- Test: `apps/fotoffice/lib/registro-docente/plan-servidor.test.ts` (mock de `@repo/db` y de `plan-almacen`, como `servidor.ts` usa `prisma`)

**Interfaces — Produces** (todas con `workspaceId` primero; las que fallan por id ajeno tiran `Error("NO_EXISTE")`):
```ts
export type DatosPlanificacion = { titulo: string; materia: string; anio: string; nivel: Nivel; descripcion: string | null };
export async function listarPlanificaciones(workspaceId: string): Promise<{ id: string; titulo: string; materia: string; anio: string; nivel: string; cantidadClases: number; cursos: { id: string; nombre: string }[] }[]>;
export async function crearPlanificacion(workspaceId: string, d: DatosPlanificacion): Promise<string>; // crea también «Unidad 1» vacía
export async function editarPlanificacion(workspaceId: string, id: string, d: DatosPlanificacion): Promise<void>;
export async function borrarPlanificacion(workspaceId: string, id: string): Promise<void>; // borra archivos R2 (best-effort) y deja a los cursos sin planificación; las versiones publicadas quedan
export async function obtenerPlanificacion(workspaceId: string, id: string): Promise<PlanCompleto | null>; // unidades, clases numeradas (numerarClases) y materiales en orden
export async function guardarUnidad(workspaceId: string, planificacionId: string, d: { id?: string; titulo: string; descripcion: string | null }): Promise<string>;
export async function borrarUnidad(workspaceId: string, unidadId: string): Promise<void>; // no se puede borrar la última unidad → Error("ULTIMA_UNIDAD")
export async function guardarClase(workspaceId: string, unidadId: string, d: { id?: string; titulo: string; temas: string; tarea: string | null; tpModelo: TpModelo | null; notasPrivadas: string | null }): Promise<string>; // nueva va al final de la unidad; tpModelo inválido → Error con el mensaje
export async function duplicarClase(workspaceId: string, claseId: string): Promise<string>; // queda justo después, con materiales (archivos copiados)
export async function borrarClase(workspaceId: string, claseId: string): Promise<void>; // avances quedan con planClaseId null (SetNull)
export async function moverClase(workspaceId: string, claseId: string, destino: { unidadId: string; posicion: number }): Promise<void>; // reescribe `orden` 0..n de ambas unidades en una transacción
export async function moverUnidad(workspaceId: string, unidadId: string, posicion: number): Promise<void>;
export async function pedirSubidaMaterial(workspaceId: string, claseId: string, a: { nombreArchivo: string; mime: string; tamano: number; titulo: string }): Promise<{ ok: true; materialId: string; url: string } | { ok: false; error: string }>; // crea el material ARCHIVO con clave; tope 20
export async function confirmarSubidaMaterial(workspaceId: string, materialId: string): Promise<{ ok: true } | { ok: false; error: string }>; // tamanoMaterial debe existir y coincidir con validarArchivoMaterial; si no, borra el registro
export async function agregarMaterialTexto(workspaceId: string, claseId: string, d: { tipo: "ENLACE" | "REFERENCIA"; titulo: string; url?: string; referencia?: string }): Promise<{ ok: true; id: string } | { ok: false; error: string }>;
export async function borrarMaterial(workspaceId: string, materialId: string): Promise<void>;
export async function urlDeMaterial(workspaceId: string, materialId: string): Promise<string | null>;
export async function copiarPlanificacion(workspaceId: string, id: string, titulo: string): Promise<string>; // copia todo, notas privadas incluidas, archivos duplicados con claves nuevas; copiadaDeId = id
export async function engancharCurso(workspaceId: string, cursoId: string, planificacionId: string | null): Promise<void>; // el curso y la planificación deben ser del mismo workspace
export type PlanCompleto = NonNullable<Awaited<ReturnType<typeof obtenerPlanificacion>>>;
```
- [ ] **Step 1:** Tests: id de otro workspace → `NO_EXISTE` en editar/borrar/guardarClase/engancharCurso; `crearPlanificacion` crea «Unidad 1»; `guardarClase` con pesos [40,30] tira el mensaje; `moverClase` de la unidad A posición 0 a la unidad B posición 1 deja órdenes 0..n sin huecos en ambas; `pedirSubidaMaterial` con 20 materiales → `{ok:false}`; con PDF de 21 MB → `{ok:false}`; `confirmarSubidaMaterial` con tamaño real distinto → borra y `{ok:false}`; `copiarPlanificacion` llama `copiarMaterial` una vez por archivo con claves `registro-docente/plan/<nuevoId>/…` y conserva `notasPrivadas`; `engancharCurso` con planificación de otro workspace → `NO_EXISTE`; `agregarMaterialTexto` con `javascript:` → `{ok:false}`.
- [ ] **Step 2–4:** FAIL → implementar → verde.
- [ ] **Step 5:** Commit «Armar el servidor de la planificación del docente».

### Task 4: Avance por curso y libro de temas

**Files:**
- Create: `apps/fotoffice/lib/registro-docente/avance-servidor.ts`
- Modify: `apps/fotoffice/lib/registro-docente/servidor.ts` (`guardarAsistencia`: si `sinClase` y la clase del día ya tiene avances → `Error("TIENE_AVANCE")`)
- Modify: la acción de asistencia en `app/(shell)/registro-docente/actions.ts` y `asistencia/pasar-lista.tsx` / `lib/registro-docente/cola-asistencia.ts`: `TIENE_AVANCE` se muestra como «Ese día tiene temas marcados. Deshacé las marcas en la clase del día antes de ponerlo como sin clase.» y **no** se reintenta.
- Test: `apps/fotoffice/lib/registro-docente/avance-servidor.test.ts`; agregar el caso a los tests existentes de la cola si los hay.

**Interfaces:**
- Consumes: `numerarClases`, `proximaClase`, `EstadoAvance` (Task 1); `obtenerPlanificacion` (Task 3); `aFecha`, `nombreDeCurso` de `servidor.ts`; `fechaArgentina` de `asistencia.ts`.
- Produces:
```ts
export async function claseDelDia(workspaceId: string, cursoId: string, fecha: string): Promise<{
  curso: { id: string; nombre: string; planificacionId: string | null };
  sinClase: { motivo: string | null } | null;          // el día está cargado como SIN_CLASE
  proxima: (PlanCompleto["clases"][number]) | null;      // con materiales; null si no hay planificación o terminó
  marcadasHoy: { id: string; numero: number; titulo: string; estado: EstadoAvance; nota: string | null }[];
  avance: { dadas: number; total: number };              // dadas = clases con COMPLETA o SALTEADA
} | null>;
export async function marcarClase(workspaceId: string, a: { cursoId: string; planClaseId: string; fecha: string; estado: EstadoAvance; nota: string | null }): Promise<{ ok: true } | { ok: false; error: string }>;
// upsert de DocenteClase(curso, fecha) como DICTADA si no existe; si existe SIN_CLASE → {ok:false, error:"Ese día está cargado sin clase."}; la planClase debe ser de la planificación enganchada al curso; guarda copia de numero/titulo/temas.
export async function deshacerMarca(workspaceId: string, avanceId: string): Promise<void>;
export async function libroDeTemas(workspaceId: string, cursoId: string): Promise<{
  curso: { id: string; nombre: string; escuela: string; cicloLectivo: number; planificacion: string | null };
  filas: { fecha: string; sinClase: { motivo: string | null } | null; marcas: { numero: number; titulo: string; temas: string; estado: EstadoAvance; nota: string | null }[] }[]; // una por DocenteClase, en orden de fecha
  avance: { dadas: number; total: number; porUnidad: { titulo: string; dadas: number; total: number }[] };
} | null>;
```
- [ ] **Step 1:** Tests: (Review Focus 1) dos cursos con la misma planificación, marcar c1 COMPLETA en el curso A → `claseDelDia` del curso B sigue devolviendo c1; marcar PARCIAL → la misma clase vuelve como próxima; marcar en día SIN_CLASE → `{ok:false}`; planClase de otra planificación → `{ok:false}`; (Review Focus 2) marcar c2, luego renombrar y borrar c2 → `libroDeTemas` muestra número, título y temas originales; `guardarAsistencia` con `sinClase: true` sobre un día con avances → `TIENE_AVANCE`, y sin avances funciona como antes; curso de otro workspace → `null`.
- [ ] **Step 2–4:** FAIL → implementar → verde. Correr también `npx vitest run lib/registro-docente` completo.
- [ ] **Step 5:** Commit «Registrar qué se dio en cada clase y armar el libro de temas».

### Task 5: Servidor de la biblioteca

**Files:**
- Create: `apps/fotoffice/lib/registro-docente/biblioteca-servidor.ts`
- Test: `apps/fotoffice/lib/registro-docente/biblioteca-servidor.test.ts`

**Interfaces:**
- Consumes: `armarContenidoVersion`, `claveMaterialBiblioteca`, `claveMaterialPlan`, `generarTokenEnlace`, `ContenidoVersion` (Task 1); `copiarMaterial`, `urlVistaMaterial` (Task 2); `obtenerPlanificacion` (Task 3).
- Produces:
```ts
export async function publicarVersion(workspaceId: string, userId: number, a: { planificacionId: string; autorNombre: string; visibilidad: "PUBLICA" | "ENLACE"; descripcion: string | null; archivosConfirmados: string[] /* materialIds */; mantenerAnteriores: boolean }): Promise<{ id: string; numero: number; token: string }>;
// numero = máximo + 1 de esa planificación; copia cada archivo confirmado a claveMaterialBiblioteca ANTES de crear el registro; si no mantenerAnteriores, retira las versiones PUBLICA anteriores de esa planificación (retiradaAt = now). autorNombre vacío → Error("Falta el nombre de autor.")
export async function versionesDeMiPlanificacion(workspaceId: string, planificacionId: string): Promise<{ id: string; numero: number; visibilidad: string; token: string; publicadaAt: Date; retiradaAt: Date | null; copias: number }[]>;
export async function buscarEnBiblioteca(f: { materia?: string; anio?: string; nivel?: string; texto?: string; pagina?: number }): Promise<{ total: number; fichas: FichaVersion[] }>; // sólo PUBLICA y no retiradas; 20 por página; orden publicadaAt desc; texto busca en titulo, materia y descripcion (insensitive)
export type FichaVersion = { id: string; titulo: string; materia: string; anio: string; nivel: string; autorNombre: string; numero: number; publicadaAt: Date; cantidadUnidades: number; cantidadClases: number; copias: number };
export async function verVersion(a: { id: string } | { token: string }): Promise<(FichaVersion & { descripcion: string | null; contenido: ContenidoVersion; visibilidad: string }) | null>; // por id: sólo PUBLICA; por token: PUBLICA o ENLACE; retiradas → null
export async function urlArchivoDeVersion(versionId: string, clave: string): Promise<string | null>; // la clave debe figurar en el contenido de esa versión no retirada
export async function copiarVersion(workspaceId: string, a: { id: string } | { token: string }): Promise<string>; // crea planificación con copiadaDeVersionId, archivos copiados a claves del plan nuevo, notasPrivadas null, copias += 1
export async function retirarVersion(workspaceId: string, user: { id: number; globalRole: string }, versionId: string): Promise<void>; // autor (mismo workspaceId) o SUPER_ADMIN; si no → Error("NO_PERMITIDO")
```
- [ ] **Step 1:** Tests: (Review Focus 3) publicar con un archivo confirmado y uno no → `copiarMaterial` se llama una sola vez y el contenido guardado no tiene `"SECRETO"` de las notas; `numero` sube 1, 2; publicar sin `mantenerAnteriores` retira la anterior PUBLICA; `buscarEnBiblioteca` no devuelve ENLACE ni retiradas (verificar el `where` armado); `verVersion({id})` de una ENLACE → null, `verVersion({token})` → la devuelve; (Review Focus 4) `copiarVersion` después de borrar la planificación origen (planificacionId null) funciona y copia los archivos desde las claves de biblioteca; `copias` se incrementa; (Review Focus 5) `retirarVersion` de otro workspace sin SUPER_ADMIN → `NO_PERMITIDO`, con SUPER_ADMIN → retira; `copiarVersion` de retirada → `Error("NO_EXISTE")`; `urlArchivoDeVersion` con clave que no está en el contenido → null.
- [ ] **Step 2–4:** FAIL → implementar → verde.
- [ ] **Step 5:** Commit «Armar la biblioteca de planificaciones por versión publicada».

### Task 6: Pantallas de la planificación

**Files:**
- Create: `app/(shell)/registro-docente/planificaciones/page.tsx` (lista + «Nueva planificación» + «Hacer una copia»), `planificaciones/[pid]/page.tsx` (editor: datos, unidades y clases numeradas, mover arriba/abajo y a otra unidad, agregar/duplicar/borrar), `planificaciones/[pid]/clases/[cid]/page.tsx` (temas, tarea, TP modelo con «Suman X %» en vivo, notas privadas marcadas «Sólo vos las ves», material: subir archivo con subida directa firmada, agregar enlace o referencia, ver, borrar), `planificaciones/planificacion-actions.ts`, componentes cliente en `planificaciones/_componentes/`.
- Modify: `app/(shell)/registro-docente/page.tsx` (acceso a «Planificaciones» y «Biblioteca»), `cursos/[id]/page.tsx` (sección «Planificación»: elegir cuál usa el curso —primero las de igual materia y año—, «va por la clase X de Y», enlaces a «Clase de hoy» y «Libro de temas»), `_componentes/curso-nav.tsx` si corresponde.

**Interfaces:** Consumes Task 3 completo. Acciones con `contextoRegistro("MANAGE")`, devuelven `{ ok: true } | { ok: false; error: string }` y llaman `revalidatePath` de la página afectada.

- [ ] **Step 1:** Leer `node_modules/next/dist/docs/` (server actions, `params` como promesa) y copiar el estilo de `cursos/[id]/page.tsx` y de la subida directa de `lib/alta-cliente/fotos.ts`.
- [ ] **Step 2:** Implementar las pantallas. Borrar planificación, unidad, clase o material pide confirmación en pantalla (sin `window.confirm`).
- [ ] **Step 3:** `cd apps/fotoffice && npx tsc --noEmit -p tsconfig.json` sin errores nuevos (una sola vez al final) y `npx vitest run lib/registro-docente` en verde.
- [ ] **Step 4:** Commit «Agregar las pantallas para armar la planificación».

### Task 7: Clase de hoy y libro de temas

**Files:**
- Create: `app/(shell)/registro-docente/cursos/[id]/clase/page.tsx` (fecha = hoy en Argentina, o `?fecha=AAAA-MM-DD`; muestra la próxima clase con temas, material con botón «Ver», tarea, TP modelo y notas privadas; botones «Se dio completa», «Se dio en parte» —con nota opcional de qué faltó—, «Saltear»; lista de lo ya marcado hoy con «Deshacer»; si el día está sin clase lo dice y no ofrece marcar; si no hay planificación enganchada, enlace para elegir una; si el curso está archivado, muestra todo en sólo lectura y no ofrece marcar ni deshacer), `cursos/[id]/libro-de-temas/page.tsx` (tabla por fecha, días sin clase con motivo, avance total y por unidad; botón «Imprimir» con `window.print()` y estilos `print:` que ocultan la navegación), `cursos/[id]/avance-actions.ts`.
- Modify: `asistencia/pasar-lista.tsx`: junto a cada curso, enlace «Ver la clase de hoy» a `/registro-docente/cursos/<id>/clase` (sin tocar la cola sin conexión).

**Interfaces:** Consumes Task 4 (`claseDelDia`, `marcarClase`, `deshacerMarca`, `libroDeTemas`) y `urlDeMaterial` de Task 3.

- [ ] **Step 1:** Implementar. **Step 2:** `tsc` una vez y tests del módulo en verde. **Step 3:** Commit «Mostrar la clase de hoy y el libro de temas».

### Task 8: Pantallas de la biblioteca

**Files:**
- Create: `app/(shell)/registro-docente/biblioteca/page.tsx` (filtros materia, año, nivel, texto; fichas con título, autor, versión, fecha, unidades, clases, «copiada N veces»; paginado de 20), `biblioteca/[vid]/page.tsx` (contenido completo en sólo lectura: unidades → clases → temas, tarea, TP modelo, material con «Ver»; botón «Copiar a mi cuenta» que lleva a la planificación nueva; si es superadministrador, «Retirar»), `biblioteca/enlace/[token]/page.tsx` (igual, por token), `biblioteca/biblioteca-actions.ts`, `planificaciones/[pid]/publicar/page.tsx` (nombre de autor —precargado con el nombre de la cuenta, editable—, visibilidad, descripción, una casilla por cada archivo «Es material mío o de uso libre» con la aclaración de que si no se marca se publica sólo el nombre, «Mantener también las versiones anteriores»; después de publicar muestra el enlace para copiar; lista de versiones publicadas con «Retirar»).
- Modify: `planificaciones/[pid]/page.tsx` (botón «Publicar en la biblioteca»).

**Interfaces:** Consumes Task 5 completo.

- [ ] **Step 1:** Implementar. Los archivos de una versión se abren con `urlArchivoDeVersion` desde una acción, nunca exponiendo claves de otro plan. **Step 2:** `tsc` una vez y tests en verde. **Step 3:** Commit «Agregar la biblioteca de planificaciones».

### Task 9: Prueba de punta a punta en una rama temporal de Neon

**Files:** ninguno nuevo (salvo arreglos que aparezcan).

- [ ] **Step 1:** Crear rama temporal de Neon desde producción (proyecto `divine-hall-10689679`), aplicar `migration.sql` y verificar con `prisma migrate diff --from-url <rama> --to-schema-datamodel packages/db/prisma/schema.prisma` que no queda diferencia para las tablas nuevas.
- [ ] **Step 2:** Con datos inventados (workspace de prueba, dos cursos «4° A» y «4° B», ningún dato real de Belén) recorrer: crear «Historia 4° — prueba» con 2 unidades y 4 clases; subir un PDF chico; enganchar ambos cursos; en 4° A marcar clase 1 completa y clase 2 en parte; ver que 4° B sigue en clase 1; marcar un día sin clase; ver el libro de temas e imprimir; renombrar la clase 1 y ver que el libro no cambia; publicar con el PDF confirmado y la otra imagen sin confirmar; desde otro workspace de prueba buscar, ver y copiar; borrar la planificación original y copiar de nuevo; retirar y comprobar que ya no se ve ni por enlace.
- [ ] **Step 3:** Borrar la rama temporal de Neon y los objetos R2 de prueba (prefijos de los ids usados).
- [ ] **Step 4:** Anotar el resultado en el informe y commitear los arreglos si hubo.

### Task 10 (bloqueada hasta que la etapa 2 del TP esté en `main`): Crear el TP desde la clase

**Precondición:** la rama `feat/registro-docente-tp-entrega` (TP etapa 2, con `DocenteTp`, `DocenteTpConsigna` y `crearTp` en `lib/registro-docente/tp-servidor.ts`) ya fusionada en `main` y esta rama rebasada sobre `main`. Si no, esta tarea queda pendiente y se informa.

**Files:**
- Modify: `packages/db/prisma/schema.prisma` + migración `20270329090000_registro_docente_tp_desde_plan` (`DocenteTp.planClaseId String?` → `DocentePlanClase`, SetNull).
- Modify: `avance-servidor.ts` (`crearTpDesdeClase(workspaceId, cursoId, planClaseId): Promise<{ ok: true; tpId: string } | { ok: false; error: string }>`: crea `DocenteEvaluacion` tipo `tp`, período en curso según las reglas del curso, nota máxima 10, y el TP en borrador con las consignas y pesos del modelo, ligado a la clase; si ya existe uno para ese curso y clase devuelve ese).
- Modify: `cursos/[id]/clase/page.tsx` (botón «Crear el TP para este curso» o «Ver el TP creado»).

- [ ] **Step 1:** Tests: crea uno; segunda llamada devuelve el mismo; clase sin TP modelo → `{ok:false}`. **Step 2–4:** FAIL → implementar → verde. **Step 5:** Commit «Crear el TP del curso desde la clase planificada».
