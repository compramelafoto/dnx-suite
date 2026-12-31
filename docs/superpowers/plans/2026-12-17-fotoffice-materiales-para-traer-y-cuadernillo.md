# «Materiales para traer», aviso y cuadernillo en PDF — Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que cada clase del plan tenga «Materiales para traer a clase», que el estudiante lo vea como aviso en su panel desde la clase anterior y que pueda bajar el material clase por clase o el cuadernillo completo en un PDF.

**Architecture:** El trabajo se divide en dos partes.
- **Parte 1 (tareas 1 a 4, rama `feat/planificacion-materiales-cuadernillo`, desde `main`):**
  - columna `paraTraer` y su campo en el editor;
  - un generador puro del cuadernillo (`pdf-lib` y `sharp`) que recibe los archivos por inyección;
  - un servicio que arma, guarda en caché en el R2 privado y firma la descarga;
  - los botones de la docente.
- **Parte 2 (tareas 5 a 7, rama nueva apilada sobre `feat/registro-docente-tp-fotografia`, PR 1422):**
  - la lectura del lado del estudiante (vínculo `DocenteEstudiante.userId`);
  - el aviso en `/portal/mis-cursos`;
  - la pantalla de material y sus rutas.

**Tech Stack:** Next.js (la versión del repo: leer `node_modules/next/dist/docs/` antes de escribir rutas), Prisma, vitest, `pdf-lib` 1.17.1, `sharp`, R2 por `@aws-sdk/client-s3`.

**Spec:** `docs/superpowers/specs/2026-12-17-fotoffice-materiales-para-traer-y-cuadernillo-design.md`

## Global Constraints

- Todo texto de pantalla, de commit y de PR va en español rioplatense claro. El nombre visible del campo es exactamente «Materiales para traer a clase».
- Ayuda del campo, textual: «Lo que cada estudiante tiene que llevar (se les avisa en su panel desde la clase anterior)».
- Aviso, textual: `📌 Para la próxima clase (Clase {N} · {título}) traé: {paraTraer}`.
- Botones: «Descargar esta clase (PDF)» y «Descargar cuadernillo completo (PDF)». Mientras se arma: «Armando el cuadernillo…».
- Página en lugar de un PDF roto, textual: «Este archivo no se pudo agregar al cuadernillo: bajalo aparte desde la clase» y, debajo, el nombre del archivo.
- Tope: `MAX_BYTES_CUADERNILLO = 150 * 1024 * 1024`, sumando `tamano` de los archivos **antes** de bajar nada. Mensaje: «El cuadernillo completo es demasiado grande; bajalo clase por clase».
- Al estudiante nunca le llegan `notasPrivadas`, `tpModelo`, DNI ni reglas, ni datos de otros estudiantes o de cursos donde no está vinculado.
- `paraTraer` sí se copia al copiar una planificación, al duplicar una clase, al publicar en la biblioteca y al copiar desde la biblioteca. En versiones viejas de la biblioteca falta; leerlo como `null`.
- Migración aditiva `packages/db/prisma/migrations/20270330090000_registro_docente_para_traer/migration.sql`, cuyo contenido es exactamente `ALTER TABLE "DocentePlanClase" ADD COLUMN "paraTraer" TEXT;`. **No** se aplica a ninguna base: eso lo hace el controlador antes del despliegue.
- No agregar dependencias. No correr `next build` completo. Validar con vitest, `tsc` con `NODE_OPTIONS=--max-old-space-size=12288` y eslint de los archivos tocados.
- Commits en español, con `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` al final.

## Review Focus

1. **Plan sin archivos, o clase sin material:** el cuadernillo igual sale, con portada, índice y hojas de título. Test en la tarea 2.
2. **Texto con emojis, «», saltos de línea o un párrafo larguísimo:** no rompe el PDF. El texto se limpia y se parte en renglones y páginas. Test en la tarea 2.
3. **Imagen WEBP, PNG con transparencia o JPG muy grande:** entra en una página A4 sin deformarse. Test en la tarea 2.
4. **Estudiante dado de baja, curso archivado o material de otra planificación:** la ruta responde 404 y nunca firma. Test en la tarea 5.
5. **Dos pedidos seguidos sin cambios:** el segundo no vuelve a armar el PDF, porque la huella es la misma. Un cambio de `updatedAt` en una clase cambia la huella. Test en la tarea 3.

---

## Parte 1 — desde `main`

### Task 1: Campo `paraTraer` de punta a punta

**Files:**
- Modify: `packages/db/prisma/schema.prisma` (`model DocentePlanClase`: `paraTraer String?` debajo de `tarea`, con el comentario `/// Lo que cada estudiante tiene que llevar a esa clase (se les avisa en su panel).`).
- Create: `packages/db/prisma/migrations/20270330090000_registro_docente_para_traer/migration.sql`.
- Modify: `apps/fotoffice/lib/registro-docente/plan-servidor.ts`:
  - `guardarClase` (tipo de `d` + `paraTraer: texto(d.paraTraer)`);
  - `obtenerPlanificacion` (devuelve `paraTraer`);
  - `copiarPlanificacion` y `duplicarClase` (lo copian).
- Modify: `apps/fotoffice/lib/registro-docente/planificacion.ts`:
  - `ContenidoVersion` y `PlanParaPublicar`: clase con `paraTraer: string | null` (en `ContenidoVersion` como `paraTraer?: string | null`);
  - `armarContenidoVersion` lo incluye.
- Modify: `apps/fotoffice/lib/registro-docente/biblioteca-servidor.ts`: `publicarVersion` lo lee y `copiarVersion` lo escribe (`c.paraTraer ?? null`).
- Modify: `apps/fotoffice/app/(shell)/registro-docente/planificaciones/planificacion-actions.ts`: `DatosClase` con `paraTraer: string | null`; la clase nueva arranca en `null`.
- Modify: `apps/fotoffice/app/(shell)/registro-docente/planificaciones/_componentes/editor-clase.tsx`:
  - `ClaseEditable` y `Valores` con `paraTraer`;
  - `armarClase` envía `paraTraer: v.paraTraer || null`;
  - textarea `rows={2} maxLength={2000}` debajo de «Tarea», con la etiqueta y la ayuda de Global Constraints.
- Modify: la página que arma `ClaseEditable` (`planificaciones/[pid]/clases/[cid]/page.tsx`).
- Test: `apps/fotoffice/lib/registro-docente/planificacion.test.ts`, `plan-servidor.test.ts`, `biblioteca-servidor.test.ts` (siguiendo el estilo de mocks que ya usan).

**Interfaces:**
- Produces: `DocentePlanClase.paraTraer: string | null`. `PlanCompleto["unidades"][n]["clases"][m].paraTraer: string | null`.

- [ ] **Step 1: Tests que fallan**
  - En `planificacion.test.ts`: `armarContenidoVersion incluye paraTraer y nunca notasPrivadas`. Es una clase con `paraTraer: "Cartulina y tijera"` y `notasPrivadas: "x"`. Espera `contenido.unidades[0].clases[0].paraTraer === "Cartulina y tijera"` y que `JSON.stringify(contenido)` no contenga `"x"` como notas.
  - En `plan-servidor.test.ts`:
    - `guardarClase guarda paraTraer recortado y vacío como null`: `"  regla  "` → `"regla"`, `"   "` → `null`;
    - `copiarPlanificacion copia paraTraer`.
  - En `biblioteca-servidor.test.ts`: `copiarVersion lee paraTraer ausente como null`, con un contenido viejo sin la clave.
- [ ] **Step 2: Correr** `cd apps/fotoffice && npx vitest run lib/registro-docente` → FALLAN los nuevos.
- [ ] **Step 3: Implementar** los cambios de la lista Files. Generar el cliente de Prisma del worktree (`cd packages/db && npx prisma generate`) para que `tsc` vea la columna.
- [ ] **Step 4: Correr** `npx vitest run lib/registro-docente` → todo verde. Correr `npx tsc --noEmit -p .` con `NODE_OPTIONS=--max-old-space-size=12288` → sin errores. Correr eslint de los archivos tocados → limpio.
- [ ] **Step 5: Commit** «Planificación: campo "Materiales para traer a clase"».

### Task 2: Generador puro del cuadernillo

**Files:**
- Create: `apps/fotoffice/lib/registro-docente/cuadernillo.ts`
- Test: `apps/fotoffice/lib/registro-docente/cuadernillo.test.ts`

**Interfaces:**
- Produces:

```ts
export const MAX_BYTES_CUADERNILLO = 150 * 1024 * 1024;
export type MaterialCuadernillo =
  | { tipo: "ARCHIVO"; titulo: string; clave: string; nombreArchivo: string; mime: string; tamano: number }
  | { tipo: "ENLACE"; titulo: string; url: string }
  | { tipo: "REFERENCIA"; titulo: string; referencia: string };
export type ClaseCuadernillo = { numero: number; titulo: string; temas: string; tarea: string | null; paraTraer: string | null; materiales: MaterialCuadernillo[] };
export type EntradaCuadernillo = {
  portada: { titulo: string; lineas: string[] }; // título grande + renglones (curso, escuela, «Prof. …», ciclo)
  unidades: { titulo: string; clases: ClaseCuadernillo[] }[];
};
export type FilaIndice = { nivel: "UNIDAD" | "CLASE"; texto: string; pagina: number };
export function textoParaPdf(s: string): string;          // deja sólo lo que Helvetica (WinAnsi) dibuja; \r\n → \n; tabs → espacio
export function bytesDeArchivos(e: EntradaCuadernillo): number; // suma de `tamano` de los ARCHIVO
export function armarIndice(e: EntradaCuadernillo, paginasPorClase: number[], primeraPagina: number): FilaIndice[];
export async function armarCuadernillo(
  e: EntradaCuadernillo,
  leerArchivo: (clave: string) => Promise<Uint8Array>,
): Promise<Uint8Array>;
```

- Orden de páginas: portada → índice (las páginas que hagan falta) → por cada clase, su hoja de título (puede ocupar varias páginas si el texto es largo) y después sus ARCHIVO en orden.
- La hoja de título muestra:
  - «Clase {numero} · {titulo}», y la unidad arriba en chico;
  - las secciones «Temas», «Tarea» y «Materiales para traer a clase», cada una sólo si tiene texto;
  - «Material de estudio», con la lista de todos los materiales: el ARCHIVO como «{titulo} (incluido a continuación)», el ENLACE como «{titulo}: {url}» y la REFERENCIA como «{titulo}: {referencia}».
- **PDF:** `PDFDocument.load(bytes, { ignoreEncryption: false })` y `copyPages` de todas sus páginas. Si `load` o `copyPages` falla, o `leerArchivo` falla, va **una** página con el texto de Global Constraints y el `nombreArchivo`.
- **Imagen:**
  - JPG con `embedJpg` y PNG con `embedPng`;
  - WEBP: `sharp(bytes).jpeg({ quality: 85 }).toBuffer()` y después `embedJpg`;
  - una página A4 (595 × 842) con márgenes de 36, escalada con `Math.min` para que entre sin deformarse.
- **Índice:** `armarIndice` es puro. `primeraPagina` es el número (contando desde 1) de la primera página de contenido. Se usa en dos pasadas: primero se arma el contenido y se cuentan las páginas por clase, después se calcula el índice y se insertan la portada y el índice al principio. El número de páginas del índice se calcula antes, con `Math.ceil(filas / FILAS_POR_PAGINA)`, siendo `FILAS_POR_PAGINA = 40`.
- Letras: `StandardFonts.Helvetica` y `HelveticaBold`. Todo texto pasa por `textoParaPdf` y se parte en renglones con `widthOfTextAtSize`.

- [ ] **Step 1: Tests que fallan**, armando PDF de prueba con `pdf-lib` y una imagen con `sharp({ create: … })`. Cada test con su resultado esperado:

| Test | Entrada | Resultado esperado |
|---|---|---|
| `textoParaPdf quita emojis y conserva tildes, ñ y «»` | `"Traé 📌 «tijera» ñ"` | `"Traé  «tijera» ñ"`, o con un solo espacio (implementador: colapsar espacios dobles) |
| `bytesDeArchivos suma sólo ARCHIVO` | `[{ARCHIVO 10}, {ENLACE}, {ARCHIVO 5}]` | `15` |
| `armarIndice numera unidades y clases` | 2 unidades; clases de 3, 1 y 2 páginas; `primeraPagina = 3` | filas `[U1@3, C1@3, C2@6, U2@7, C3@7]` |
| `cuadernillo sin archivos` | 1 unidad, 1 clase sin materiales | 3 páginas (portada, índice, hoja de clase) |
| `incluye todas las páginas de un PDF y una página por imagen` | clase con un PDF de 2 páginas, un PNG y un WEBP | 1 + 1 + 1 + 2 + 1 + 1 = 7 páginas |
| `un PDF roto se reemplaza por una página de aviso` | `leerArchivo` devuelve `Uint8Array([1,2,3])` para una clave y rechaza para otra | cada uno suma exactamente 1 página y no lanza |
| `texto larguísimo y emojis no rompen` | `temas` de 20.000 caracteres con emojis | resuelve, y la hoja de la clase ocupa más de 1 página |
| `la imagen entra en A4 sin deformarse` | PNG de 4000 × 1000 | la página mide 595 × 842 |

  Implementador: si hace falta, exponer `medidasDeImagenEnPagina(w, h): { x; y; ancho; alto }` y testear que `ancho/alto === 4` y `ancho <= 595 - 72`.

- [ ] **Step 2: Correr** `cd apps/fotoffice && npx vitest run lib/registro-docente/cuadernillo.test.ts` → FALLA.
- [ ] **Step 3: Implementar** `cuadernillo.ts`, sin acceso a base de datos ni a R2.
- [ ] **Step 4: Correr** el mismo comando → PASA. `tsc` y eslint → limpios.
- [ ] **Step 5: Commit** «Cuadernillo: armar el PDF de la planificación».

### Task 3: Servicio del cuadernillo (caché en R2 y descarga)

**Files:**
- Modify: `apps/fotoffice/lib/registro-docente/plan-almacen.ts`. Agregar:
  - `leerArchivoMaterial(clave: string): Promise<Uint8Array>`, con `GetObjectCommand` y `transformToByteArray`;
  - `guardarArchivoMaterial(clave: string, bytes: Uint8Array, mime: string): Promise<void>`, con `PutObjectCommand`;
  - `urlDescargaMaterial(clave: string, nombre: string): Promise<string>`, igual que `urlVistaMaterial` pero con `attachment;`.
- Create: `apps/fotoffice/lib/registro-docente/cuadernillo-servidor.ts`
- Test: `apps/fotoffice/lib/registro-docente/cuadernillo-servidor.test.ts` (mockear `@/lib/prisma`, si así lo hacen los otros tests, y `./plan-almacen`).

**Interfaces:**
- Consumes: Task 2 (`armarCuadernillo`, `bytesDeArchivos`, `MAX_BYTES_CUADERNILLO`, `EntradaCuadernillo`).
- Produces:

```ts
export type ResultadoCuadernillo = { ok: true; url: string } | { ok: false; error: string; status: 404 | 413 | 500 };
export function huellaCuadernillo(partes: string[]): string; // sha256 hex de partes.join("\n")
export function claveCuadernillo(workspaceId: string, huella: string): string; // `registro-docente/cuadernillos/${workspaceId}/${huella}.pdf`
export function entradaDesdePlan(plan: PlanCompleto, portada: EntradaCuadernillo["portada"], claseId?: string): EntradaCuadernillo | null; // null si claseId no existe en el plan
export async function cuadernilloListo(
  workspaceId: string,
  entrada: EntradaCuadernillo,
  huellaContenido: string[],   // ids + updatedAt de plan, unidades, clases y materiales, más las líneas de la portada
  nombreDescarga: string,
): Promise<ResultadoCuadernillo>;
export async function cuadernilloDeLaDocente(workspaceId: string, planificacionId: string, claseId?: string): Promise<ResultadoCuadernillo>;
```

- `cuadernilloListo` sigue este orden:
  1. si `bytesDeArchivos > MAX`, devuelve `{ ok:false, status:413, error: <mensaje de Global Constraints> }`;
  2. calcula la huella y la clave;
  3. si `tamanoMaterial(clave) !== null`, no arma nada;
  4. si no existe, arma con `leerArchivoMaterial` y guarda con `mime` `application/pdf`;
  5. devuelve `urlDescargaMaterial(clave, nombreDescarga)`.
- `entradaDesdePlan` excluye `notasPrivadas` y `tpModelo`.
- La huella necesita los `updatedAt`, que `obtenerPlanificacion` hoy no devuelve. `cuadernilloDeLaDocente` hace su propia consulta liviana de `id` y `updatedAt` de la planificación, de sus unidades, clases y materiales.
- La portada de la docente es:
  - título: `plan.titulo`;
  - renglones: `${plan.materia} · ${plan.anio}`, `Prof. ${nombre comercial del espacio}` y `Planificación`.
  - Para el nombre, buscar cómo lo resuelve hoy el registro (`commercialName` del workspace).
- `nombreDescarga`:
  - completo: `Cuadernillo - ${plan.titulo}.pdf`;
  - por clase: `Clase ${n} - ${titulo}.pdf`.

- [ ] **Step 1: Tests que fallan:**
  - `huellaCuadernillo cambia si cambia un updatedAt`;
  - `claveCuadernillo pasa la validación de claves de plan-almacen` (empieza con `registro-docente/`);
  - `entradaDesdePlan con claseId deja sólo esa clase y su unidad`;
  - `entradaDesdePlan nunca copia notasPrivadas ni tpModelo`;
  - `cuadernilloListo no arma si el PDF ya existe` (`tamanoMaterial` resuelve 123 → `leerArchivoMaterial` y `guardarArchivoMaterial` no se llaman);
  - `cuadernilloListo arma y guarda si no existe`;
  - `cuadernilloListo devuelve 413 sin bajar nada si pasa el tope`.
- [ ] **Step 2: Correr** `npx vitest run lib/registro-docente/cuadernillo-servidor.test.ts` → FALLA.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Correr** → PASA. `tsc` y eslint → limpios.
- [ ] **Step 5: Commit** «Cuadernillo: guardarlo en R2 y firmar la descarga».

### Task 4: Ruta y botones de la docente

**Files:**
- Create: `apps/fotoffice/app/(shell)/registro-docente/planificaciones/[pid]/cuadernillo/route.ts`.
  - `GET`, con `export const maxDuration = 300`, `contextoRegistro("MANAGE")` (403 si no) y `?clase=<cid>` opcional.
  - Llama a `cuadernilloDeLaDocente`. Si sale bien, `302` a `url`; si no, texto plano con `status` y el mensaje. Es el mismo patrón de `planificaciones/material/[mid]/route.ts`.
- Create: `apps/fotoffice/app/(shell)/registro-docente/planificaciones/_componentes/boton-cuadernillo.tsx`.
  - Componente de cliente `BotonCuadernillo({ href, texto })`: al tocarlo muestra «Armando el cuadernillo…» y hace `window.location.assign(href)`.
  - Antes, conviene un `fetch(href, { method: "HEAD" })` o similar si se puede mostrar el mensaje de error en pantalla en lugar de una página de texto. Implementador: elegir y justificar en el reporte.
- Modify:
  - `planificaciones/[pid]/page.tsx`: «Descargar cuadernillo completo (PDF)» arriba;
  - `planificaciones/[pid]/clases/[cid]/page.tsx`: «Descargar esta clase (PDF)» junto a los materiales.
- Test: lo cubren los tests de la tarea 3. Para esta tarea alcanza con `tsc` y eslint, más una prueba a mano opcional que hace el controlador.

- [ ] **Step 1: Leer** en `node_modules/next/dist/docs/` la guía de route handlers y de `maxDuration` de esta versión.
- [ ] **Step 2: Implementar** la ruta, el botón y los dos lugares donde va.
- [ ] **Step 3: Correr** `tsc` y eslint de los archivos tocados → limpios. Correr `npx vitest run lib/registro-docente` → verde.
- [ ] **Step 4: Commit** «Planificación: botones para descargar el cuadernillo».

> **Fin de la Parte 1.** El controlador:
> 1. hace la revisión final de la rama;
> 2. aplica la migración a una rama Neon temporal y prueba a mano la generación, si hay R2 local; si no, lo dice;
> 3. abre el PR;
> 4. espera el permiso de Daniel para fusionar;
> 5. aplica la migración en producción antes del despliegue.

---

## Parte 2 — rama `feat/registro-docente-material-estudiantes`

Se crea desde `origin/feat/registro-docente-tp-fotografia` y se le hace `git merge feat/planificacion-materiales-cuadernillo`. El PR tiene base `feat/registro-docente-tp-fotografia`.

### Task 5: Lectura del lado del estudiante

**Files:**
- Create: `apps/fotoffice/lib/registro-docente/material-estudiante.ts`
- Test: `apps/fotoffice/lib/registro-docente/material-estudiante.test.ts` (con el mismo estilo de mocks que `tp-estudiante.test.ts`).

**Interfaces:**
- Consumes:
  - `proximaClase` y `numerarClases` (`planificacion.ts`);
  - `entradaDesdePlan`, `cuadernilloListo` y `huellaCuadernillo` (tarea 3);
  - `urlVistaMaterial` (`plan-almacen.ts`).
- Produces:

```ts
export type AvisoParaTraer = { cursoId: string; numero: number; titulo: string; paraTraer: string };
export async function avisosParaTraer(userId: number): Promise<Map<string, AvisoParaTraer>>; // clave: cursoId
export type MaterialDelCurso = {
  cursoId: string; curso: string; escuela: string; docente: string;
  unidades: { titulo: string; clases: { id: string; numero: number; titulo: string; temas: string; tarea: string | null; paraTraer: string | null;
    materiales: ({ id: string; tipo: "ARCHIVO"; titulo: string; nombreArchivo: string; tamano: number } | { id: string; tipo: "ENLACE"; titulo: string; url: string } | { id: string; tipo: "REFERENCIA"; titulo: string; referencia: string })[] }[] }[];
};
export async function materialDelCursoParaCuenta(userId: number, cursoId: string): Promise<MaterialDelCurso | null>;
export async function urlMaterialParaCuenta(userId: number, materialId: string): Promise<string | null>;
export async function cuadernilloParaCuenta(userId: number, cursoId: string, claseId?: string): Promise<ResultadoCuadernillo>;
```

- **Vínculo válido:**
  - un `DocenteEstudiante` con `userId`, `bajaAt: null` y `curso.archivadoAt: null`;
  - el curso tiene `planificacionId`.
- **Material visible:** su clase pertenece a esa planificación y el material está listo (`esMaterialListo`).
- **Datos del curso y de la portada:** los mismos que ya muestra `tpsDeLaCuenta`. Hay que reutilizar su forma de armar `curso`, `escuela` y `docente`.
  - Título de la portada: la materia.
  - Renglones: curso, escuela, `Prof. …` y `Ciclo lectivo {n}`.
- **Huella:** incluye `cursoId`, así dos cursos con el mismo plan no comparten el PDF.
- `avisosParaTraer`:
  - avances del curso → `proximaClase` → aviso sólo si `paraTraer` tiene texto después de recortar;
  - todo en pocas consultas, nunca una por curso dentro de un bucle de consultas anidadas.

- [ ] **Step 1: Tests que fallan:**
  - `aviso de la próxima clase según los avances`: la clase 1 COMPLETA da el aviso de la clase 2; la clase 2 PARCIAL sigue dando el de la clase 2;
  - `sin aviso si la próxima clase no tiene paraTraer`;
  - `sin aviso ni material si el estudiante está dado de baja o el curso archivado`;
  - `materialDelCursoParaCuenta nunca incluye notasPrivadas ni tpModelo` (con `JSON.stringify` del resultado);
  - `urlMaterialParaCuenta devuelve null para un material de otra planificación` (y `urlVistaMaterial` no se llama);
  - `cuadernilloParaCuenta usa una huella distinta por curso`.
- [ ] **Step 2: Correr** `npx vitest run lib/registro-docente/material-estudiante.test.ts` → FALLA.
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Correr** → PASA. `tsc` y eslint → limpios.
- [ ] **Step 5: Commit** «Panel del estudiante: aviso de qué traer y material del curso».

### Task 6: Aviso en «Mis cursos»

**Files:**
- Modify: `apps/fotoffice/app/portal/mis-cursos/page.tsx`.
  - Llamar a `avisosParaTraer(user.id)` en paralelo con `tpsDeLaCuenta`.
  - En la tarjeta de cada curso, arriba de los TP, mostrar el aviso con el texto de Global Constraints. Usar un recuadro destacado (`rounded-lg border border-[var(--fo-warning)] p-3 text-sm`) y `whitespace-pre-line` para el texto.
  - Debajo, un enlace «Material de estudio» a `/portal/mis-cursos/${cursoId}`, visible sólo si el curso tiene planificación. Hay que exponer `cursoId` y `conPlanificacion` donde haga falta: si `tpsDeLaCuenta` no los da, sacarlos del mapa de avisos o de una función chica en `material-estudiante.ts` con test.

- [ ] **Step 1: Implementar.**
- [ ] **Step 2:** `tsc` y eslint → limpios. Correr `npx vitest run lib/registro-docente` → verde.
- [ ] **Step 3: Commit** «Mis cursos: aviso de lo que hay que traer a la próxima clase».

### Task 7: Pantalla de material y rutas del estudiante

**Files:**
- Create: `apps/fotoffice/app/portal/mis-cursos/[cursoId]/page.tsx`.
  - `requireAuth`, después `materialDelCursoParaCuenta` (si da `null`, `notFound()`);
  - arriba, `BotonCuadernillo` con «Descargar cuadernillo completo (PDF)»;
  - después, unidades y clases, cada una con temas, tarea, «Materiales para traer a clase», sus materiales y «Descargar esta clase (PDF)»;
  - `robots` noindex, como `mis-cursos`.
- Create: `apps/fotoffice/app/estudiantes/material/[mid]/route.ts`: `GET`, `requireAuth`-equivalente para route handlers (sin sesión → 401), después `urlMaterialParaCuenta` y `302`, o 404 con «Ese material no está disponible.».
- Create: `apps/fotoffice/app/estudiantes/cursos/[cursoId]/cuadernillo/route.ts`: `GET`, `maxDuration = 300`, `?clase=` opcional, `cuadernilloParaCuenta`, después `302` o texto con `status`.
- Reutilizar `BotonCuadernillo` de la tarea 4. Si vive bajo `(shell)/…/_componentes`, moverlo a un lugar compartido (`apps/fotoffice/components/registro-docente/boton-cuadernillo.tsx`) y actualizar las importaciones.
- Comprobar que `/estudiantes/*` y `/portal/*` sigan las mismas reglas de sesión que las rutas de TP (`estudiantes/tp/[codigo]`).

- [ ] **Step 1: Leer** cómo `estudiantes/tp/[codigo]` resuelve la sesión en un route handler y copiar el patrón.
- [ ] **Step 2: Implementar.**
- [ ] **Step 3:** `tsc` y eslint → limpios. Correr `npx vitest run lib/registro-docente` → verde.
- [ ] **Step 4: Commit** «Panel del estudiante: material de estudio y cuadernillo en PDF».

> **Fin de la Parte 2.** El controlador hace la revisión final, sube la rama y abre el PR con base `feat/registro-docente-tp-fotografia`. Se fusiona después de la pila.
