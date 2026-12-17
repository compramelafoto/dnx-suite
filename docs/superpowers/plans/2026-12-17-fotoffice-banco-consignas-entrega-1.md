# Banco de consignas y documentos imprimibles (entrega 1) — plan de construcción

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Objetivo:** Una docente puede:
- escribir consignas una sola vez, en su planificación;
- compartir material entre consignas;
- ver todo ordenado en «Recursos»;
- armar TP, pruebas, recuperatorios, integradoras, guías y cuadernillos;
- imprimirlos en PDF con formato escolar, en versiones A–D y con clave;
- copiar o publicar todo con la planificación.

**Arquitectura:**
- El banco vive en la planificación: tablas nuevas `DocenteConsigna`, `DocenteConsignaMaterial`, `DocentePlanDocumento` y `DocenteDocumentoItem`.
- El material de la planificación puede ser de una clase o de una unidad.
- La lógica sin base de datos (validar, mezclar versiones, maquetar el PDF) va en módulos puros con tests.
- Las lecturas y escrituras van en un `banco-servidor.ts` que filtra por `workspaceId`, como `plan-servidor.ts`.
- El PDF se arma con `pdf-lib` en dos pasos: primero se maqueta (puro, con tests) y después se dibuja.

**Tecnología:** Next.js (versión con cambios: leer `apps/fotoffice/node_modules/next/dist/docs/` antes de escribir rutas o acciones), Prisma 6.19.2, Postgres (Neon), Vitest, `pdf-lib` 1.17.1, R2 (bucket privado ya usado por la planificación).

**Diseño:** `docs/superpowers/specs/2026-12-17-fotoffice-banco-consignas-design.md` (secciones 5.1 a 5.4 y 5.6 en lo que hace a versiones en blanco). Las entregas 2 (papel con corrección) y 3 (en línea) tienen planes propios, después de esta.

**Rama y lugar:** worktree `apps/fotoffice/.claude/worktrees/registro-docente-banco`, rama `feat/registro-docente-banco-consignas`, sobre `origin/main`. **Nunca** escribir en el checkout principal `/Users/danielcuart/Desktop/PROGRAMACIONES/dnx-suite/apps/fotoffice`. Si el worktree no tiene `node_modules`, correr `pnpm install --frozen-lockfile` en su raíz.

## Restricciones generales

- Todo texto de pantalla, mensaje de error, commit y PR va en español rioplatense, claro para quien no programa.
- Toda función de servidor recibe el `workspaceId` del contexto y filtra por él. Un id de otro espacio no encuentra nada, y las escrituras tiran `Error("NO_EXISTE")`, igual que en `plan-servidor.ts`.
- Migración escrita a mano en `packages/db/prisma/migrations/20270401090000_registro_docente_banco/migration.sql`. Se aplica a mano antes del deploy y se registra con `migrate resolve`. No se corre `migrate dev`.
- Prisma: usar `packages/db/node_modules/.bin/prisma` (6.19.2), nunca `npx prisma` (que trae la 7). Para validar hacen falta `DATABASE_URL` y `DIRECT_URL` de mentira.
- No correr el build completo ni el typecheck de todo el monorepo (se queda sin memoria). Correr vitest de los archivos tocados y `tsc --noEmit -p apps/fotoffice` solo si entra en memoria. Si no entra, decirlo.
- Sin dependencias nuevas: `pdf-lib` ya está en `apps/fotoffice`.
- Tipos de pregunta: `DESARROLLO`, `OPCION_MULTIPLE`, `VERDADERO_FALSO`.
- Opción múltiple: de 2 a 6 opciones y exactamente una correcta.
- Desarrollo: 6 renglones por defecto (rango 1 a 30).
- Tipos de documento: `TP`, `PRUEBA`, `RECUPERATORIO`, `INTEGRADORA`, `GUIA`, `CUADERNILLO`. Los que llevan nota son TP, PRUEBA, RECUPERATORIO e INTEGRADORA.
- Versiones: 1 a 4 (letras A–D). La A tiene el orden del documento. Verdadero/falso no mezcla nada. Guías y cuadernillos no tienen versiones.
- Puntaje en puntos, decimal con 2 decimales, mayor que 0 y como mucho 100 por consigna.
- La justificación de un verdadero/falso tiene puntos propios y su propia respuesta esperada.
- Hoja A4. Fuente Helvetica de `StandardFonts`. Todo texto se pasa por un saneador a WinAnsi antes de dibujar.
- Una consigna usada en algún documento no se puede borrar: solo archivar. Archivar no cambia los documentos que ya la usan.
- Una consigna solo puede enlazar materiales de su misma planificación.
- La biblioteca publica consignas (con clave y respuestas esperadas) y documentos. Las notas privadas nunca se publican.

## Foco de revisión

1. Editar las opciones de una opción múltiple (borrar o reordenar): la marca de correcta tiene que seguir a su texto, no a su posición vieja. Si se borra la correcta, se pide elegir otra.
2. Texto con caracteres que Helvetica no tiene (emoji, `≈`, `→`): el PDF se genera igual, con el carácter reemplazado, sin tirar error.
3. Una consigna, opción o bloque más largo que lo que queda de la hoja: pasa a la hoja siguiente sin superponerse ni salirse del margen. Una consigna con 30 renglones entra.
4. Copiar una planificación cuya consigna apunta al material de una clase: la copia apunta al material **copiado**, no al original.
5. Una versión vieja de la biblioteca (publicada antes de esta entrega, sin consignas ni documentos) se sigue viendo y copiando igual.

---

### Tarea 1: Esquema y migración

**Archivos:**
- Modificar: `packages/db/prisma/schema.prisma` (modelos `DocentePlanMaterial`, `DocentePlanUnidad`, `DocentePlanClase`, `DocentePlanificacion`, `DocenteEscuela`)
- Crear: `packages/db/prisma/migrations/20270401090000_registro_docente_banco/migration.sql`

**Produce** (nombres de Prisma que usan todas las tareas):
- `DocentePlanMaterial`:
  - `claseId String?` (antes obligatorio);
  - nuevo `unidadId String?`, con relación `unidad DocentePlanUnidad?` y borrado en cascada;
  - CHECK `num_nonnulls("claseId","unidadId") = 1`;
  - `@@index([unidadId])`;
  - relación inversa `consignas DocenteConsignaMaterial[]`.
- `DocenteConsigna`:
  - `id`, `planificacionId` (cascada), `unidadId` (cascada), `claseId String?` (`onDelete: SetNull`);
  - `tipo String`, `enunciado String`;
  - `opciones Json?` con forma `string[]`;
  - `correcta Int?` (índice en `opciones`), `verdadera Boolean?`;
  - `pideJustificacion Boolean @default(false)`, `puntosJustificacion Decimal? @db.Decimal(6,2)`, `respuestaJustificacion String?`;
  - `respuestaEsperada String?`, `renglones Int @default(6)`;
  - `puntaje Decimal @db.Decimal(6,2)`, `temas String @default("")`;
  - `orden Int`, `archivadaAt DateTime?`, `createdAt`, `updatedAt`;
  - relaciones `materiales DocenteConsignaMaterial[]` e `items DocenteDocumentoItem[]`;
  - `@@index([planificacionId])`, `@@index([unidadId, orden])`.
- `DocenteConsignaMaterial`:
  - `consignaId` (cascada), `materialId` (cascada a `DocentePlanMaterial`);
  - `ubicacion String?`, `orden Int`;
  - `@@id([consignaId, materialId])`, `@@index([materialId])`.
- `DocentePlanDocumento`:
  - `id`, `planificacionId` (cascada), `unidadId String?` (cascada; `null` = de toda la planificación);
  - `tipo String`, `titulo String`, `instrucciones String?`;
  - `versiones Int @default(1)`, `semilla String`;
  - `orden Int`, `createdAt`, `updatedAt`;
  - relación `items DocenteDocumentoItem[]`;
  - `@@index([planificacionId])`.
- `DocenteDocumentoItem`:
  - `id`, `documentoId` (cascada), `orden Int`;
  - `consignaId String?` (relación con `onDelete: Restrict`), `texto String?`;
  - `puntaje Decimal? @db.Decimal(6,2)` (si es `null`, se usa el de la consigna);
  - CHECK `num_nonnulls("consignaId","texto") = 1`;
  - `@@index([documentoId, orden])`, `@@index([consignaId])`.
- Relaciones inversas en `DocentePlanificacion` (`consignas`, `documentos`), `DocentePlanUnidad` (`materiales`, `consignas`, `documentos`) y `DocentePlanClase` (`consignas`).
- `DocenteEscuela`: `logoClave String?`, `logoMime String?`.

- [ ] **Paso 1.** Escribir los cambios en `schema.prisma`.
- [ ] **Paso 2.** Escribir `migration.sql` a mano:
  - `ALTER COLUMN "claseId" DROP NOT NULL`;
  - agregar columnas, tablas, claves foráneas, índices y los dos CHECK.
  - Que no toque nada fuera de estos modelos. Compararlo con lo que daría `prisma migrate diff --from-schema-datamodel <schema de origin/main> --to-schema-datamodel packages/db/prisma/schema.prisma --script`, y quedarse con la versión escrita a mano más los CHECK.
- [ ] **Paso 3.** Validar.
  ```bash
  cd packages/db && DATABASE_URL=postgresql://x@localhost/x DIRECT_URL=postgresql://x@localhost/x node_modules/.bin/prisma validate && DATABASE_URL=postgresql://x@localhost/x DIRECT_URL=postgresql://x@localhost/x node_modules/.bin/prisma generate
  ```
  Esperado: «The schema at prisma/schema.prisma is valid» y el cliente generado.
- [ ] **Paso 4.** Probar la migración en una rama temporal de Neon:
  - proyecto `divine-hall-10689679`, padre `br-old-rain-adwthzng`;
  - aplicar el SQL y verificar que no rompe los materiales existentes (todos tienen `claseId`, así que el CHECK se cumple);
  - borrar la rama.
- [ ] **Paso 5.** Commit: `Registro docente: tablas del banco de consignas y de los documentos`.

### Tarea 2: Reglas del banco (módulo puro)

**Archivos:**
- Crear: `apps/fotoffice/lib/registro-docente/banco.ts`
- Test: `apps/fotoffice/lib/registro-docente/banco.test.ts`

**Interfaces que produce:**

```ts
export const TIPOS_CONSIGNA = ["DESARROLLO", "OPCION_MULTIPLE", "VERDADERO_FALSO"] as const;
export type TipoConsigna = (typeof TIPOS_CONSIGNA)[number];
export const NOMBRE_TIPO_CONSIGNA: Record<TipoConsigna, string>; // "Desarrollo", "Opción múltiple", "Verdadero o falso"
export const TIPOS_DOCUMENTO = ["TP", "PRUEBA", "RECUPERATORIO", "INTEGRADORA", "GUIA", "CUADERNILLO"] as const;
export type TipoDocumento = (typeof TIPOS_DOCUMENTO)[number];
export const NOMBRE_TIPO_DOCUMENTO: Record<TipoDocumento, string>; // "Trabajo práctico", "Prueba escrita", "Recuperatorio", "Integradora", "Guía", "Cuadernillo"
export function llevaNota(t: TipoDocumento): boolean;      // TP, PRUEBA, RECUPERATORIO, INTEGRADORA
export function admiteVersiones(t: TipoDocumento): boolean; // igual que llevaNota
export const MAX_OPCIONES = 6, MIN_OPCIONES = 2, MAX_VERSIONES = 4, MAX_RENGLONES = 30, MAX_ITEMS_DOCUMENTO = 60;

/** Lo que llega del formulario. Las opciones llegan como lista de { texto, correcta } para que la marca siga al texto. */
export type ConsignaEntrada = {
  tipo: string; enunciado: string; puntaje: string | number;
  opciones?: { texto: string; correcta: boolean }[];
  verdadera?: boolean | null;
  pideJustificacion?: boolean; puntosJustificacion?: string | number | null; respuestaJustificacion?: string | null;
  respuestaEsperada?: string | null; renglones?: number | null; temas?: string | null;
};
export type ConsignaValida = {
  tipo: TipoConsigna; enunciado: string; puntaje: number;
  opciones: string[] | null; correcta: number | null; verdadera: boolean | null;
  pideJustificacion: boolean; puntosJustificacion: number | null; respuestaJustificacion: string | null;
  respuestaEsperada: string | null; renglones: number; temas: string;
};
export function validarConsigna(e: ConsignaEntrada): { ok: true; datos: ConsignaValida } | { ok: false; error: string };

/** Puntos de una consigna dentro de un documento: el del ítem si lo tiene, si no el de la consigna; más la justificación. */
export function puntosDeItem(item: { puntaje: number | null }, c: { puntaje: number; pideJustificacion: boolean; puntosJustificacion: number | null }): number;
export function puntosTotales(items: { puntos: number }[]): number; // redondeado a 2 decimales

/** Unión sin repetir de los materiales de las consignas, en orden de primera aparición. */
export function materialesDelDocumento<M extends { id: string }>(consignas: { materiales: M[] }[]): M[];
```

- [ ] **Paso 1.** Escribir los tests que fallan, en `banco.test.ts`:
  - `validarConsigna` con enunciado vacío o solo espacios → error «Escribí el enunciado.»
  - Puntaje `0`, `-1`, `101` o `"abc"` → error «El puntaje tiene que ser un número mayor que 0 y de hasta 100.» Con `"2,5"` → `puntaje === 2.5`.
  - Opción múltiple:
    - con 1 opción o con 7 → error que nombra «de 2 a 6 opciones»;
    - con una opción vacía → error «Hay una opción sin texto.»;
    - con 0 o 2 marcadas como correctas → error «Marcá una sola opción correcta.»;
    - `opciones: [{texto:"a",correcta:false},{texto:"b",correcta:true}]` → `opciones: ["a","b"]`, `correcta: 1`.
  - Opción múltiple con opciones reordenadas `[{texto:"b",correcta:true},{texto:"a",correcta:false}]` → `correcta: 0` (la marca sigue al texto; foco de revisión 1).
  - Verdadero/falso sin `verdadera` → error «Indicá si la afirmación es verdadera o falsa.»
  - Verdadero/falso con `pideJustificacion` y `puntosJustificacion` vacío → error.
  - Verdadero/falso con `pideJustificacion` cuando es verdadera → error «Solo se pide justificar cuando la afirmación es falsa.»
  - Desarrollo con `renglones: 0` o `31` → error. Con `renglones` sin dar → `6`.
  - Desarrollo: `opciones`, `correcta` y `verdadera` quedan en `null` aunque lleguen.
  - `puntosDeItem({puntaje:null},{puntaje:2,pideJustificacion:true,puntosJustificacion:1})` → `3`. Con `{puntaje:4}` → `5`.
  - `materialesDelDocumento([{materiales:[{id:"m1"},{id:"m2"}]},{materiales:[{id:"m1"}]},{materiales:[{id:"m3"}]}])` → ids `["m1","m2","m3"]`.
- [ ] **Paso 2.** Correr y ver que fallan: `cd apps/fotoffice && npx vitest run lib/registro-docente/banco.test.ts`.
- [ ] **Paso 3.** Implementar `banco.ts`. Los números aceptan coma decimal. Los textos se recortan, y uno vacío queda en `null`.
- [ ] **Paso 4.** Correr los tests. Esperado: PASS.
- [ ] **Paso 5.** Commit: `Registro docente: reglas de las consignas del banco`.

### Tarea 3: Versiones A–D (módulo puro)

**Archivos:**
- Crear: `apps/fotoffice/lib/registro-docente/versiones.ts`
- Test: `apps/fotoffice/lib/registro-docente/versiones.test.ts`

**Interfaces que produce:**

```ts
export const LETRAS_VERSION = ["A", "B", "C", "D"] as const;
export type LetraVersion = (typeof LETRAS_VERSION)[number];
export function generarSemilla(): string; // 16 caracteres al azar con crypto.getRandomValues
export type ItemParaVersion = { id: string; tipo: TipoConsigna | null; opciones: string[] | null }; // tipo null = bloque de texto
export type ItemEnVersion = { id: string; ordenOpciones: number[] | null }; // ordenOpciones[i] = índice original que va en el lugar i
export function armarVersion(items: ItemParaVersion[], semilla: string, letra: LetraVersion): ItemEnVersion[];
```

**Algoritmo** (no lo determinan los tests por sí solos):
- generador `mulberry32`, sembrado con un hash FNV-1a de 32 bits de `${semilla}:${letra}`;
- mezcla Fisher–Yates del orden de los ítems, y aparte de las opciones de cada opción múltiple;
- con `letra === "A"` se devuelve el orden original y las opciones sin mezclar;
- verdadero/falso y desarrollo llevan `ordenOpciones: null`.

Si con 2 o más ítems la B sale igual a la A, se prueba con `${semilla}:${letra}:1`, `:2`… hasta 10 intentos. Lo mismo vale entre versiones: B, C y D no pueden repetir el orden de una versión anterior.

- [ ] **Paso 1.** Escribir los tests que fallan:
  - `armarVersion(items, "s", "A")` devuelve los ids en el orden dado y las opciones en `[0,1,2,3]`.
  - Para la misma semilla y letra, dos llamadas dan exactamente lo mismo.
  - Con 5 ítems, A, B, C y D tienen órdenes distintos entre sí.
  - En la B, cada `ordenOpciones` de una opción múltiple es una permutación de `0..n-1`. Verdadero/falso lleva `null`.
  - Con 1 solo ítem no se cuelga y devuelve ese ítem.
  - `generarSemilla()` tiene 16 caracteres y dos llamadas difieren.
- [ ] **Paso 2.** Correr y ver que fallan: `npx vitest run lib/registro-docente/versiones.test.ts`.
- [ ] **Paso 3.** Implementar.
- [ ] **Paso 4.** Correr. Esperado: PASS.
- [ ] **Paso 5.** Commit: `Registro docente: versiones A a D de un documento`.

### Tarea 4: Material de la unidad

**Archivos:**
- Modificar: `apps/fotoffice/lib/registro-docente/plan-servidor.ts` (bloque de materiales, `obtenerPlanificacion`, `copiarPlanificacion`), `apps/fotoffice/lib/registro-docente/planificacion.ts`
- Modificar: `apps/fotoffice/app/(shell)/registro-docente/planificaciones/planificacion-actions.ts`, `apps/fotoffice/app/(shell)/registro-docente/planificaciones/_componentes/materiales.tsx`, `apps/fotoffice/app/(shell)/registro-docente/planificaciones/_componentes/editor-unidades.tsx`, `apps/fotoffice/app/(shell)/registro-docente/planificaciones/material/[mid]/route.ts`
- Test: `apps/fotoffice/lib/registro-docente/plan-servidor.test.ts`

**Interfaces que produce:**
- `export type DestinoMaterial = { claseId: string } | { unidadId: string };`
- `pedirSubidaMaterial(workspaceId, destino: DestinoMaterial, a)` y `agregarMaterialTexto(workspaceId, destino: DestinoMaterial, …)` reemplazan el `claseId` del primer argumento.
- `MAX_MATERIALES_POR_CLASE` (20) vale también por unidad. Se renombra a `MAX_MATERIALES_POR_LUGAR` y se deja un alias.
- `obtenerPlanificacion` devuelve, además, `unidades[i].materiales` (solo los de la unidad, ordenados).
- `materialDelEspacio` encuentra materiales de clase y de unidad.

- [ ] **Paso 1.** Escribir los tests que fallan en `plan-servidor.test.ts`. Sumar `material.unidad → ["unidad","unidadId"]` a `RELACIONES` de la base falsa.
  - `pedirSubidaMaterial(ws, { unidadId })` crea un material con `unidadId` y `claseId` nulo, y la clave sale de `claveMaterialPlan(planificacionId, …)`.
  - Con una `unidadId` de otro espacio → `NO_EXISTE`.
  - El material 21 de una unidad → error de tope.
  - `obtenerPlanificacion` lista los materiales de la unidad aparte de los de sus clases.
  - `copiarPlanificacion` copia los materiales de unidad a la unidad nueva, con archivo duplicado.
  - Las pruebas que ya existen de materiales de clase siguen pasando.
- [ ] **Paso 2.** Correr y ver que fallan: `npx vitest run lib/registro-docente/plan-servidor.test.ts`.
- [ ] **Paso 3.** Implementar en el servidor. En la pantalla de la planificación, cada unidad muestra su bloque «Material de la unidad», con el mismo componente `materiales.tsx`, que ahora recibe un `destino`.
- [ ] **Paso 4.** Correr los tests. Esperado: PASS, incluidas las pruebas viejas.
- [ ] **Paso 5.** Commit: `Registro docente: material de la unidad, además del de cada clase`.

### Tarea 5: Servidor del banco y de los documentos

**Archivos:**
- Crear: `apps/fotoffice/lib/registro-docente/banco-servidor.ts`
- Test: `apps/fotoffice/lib/registro-docente/banco-servidor.test.ts` (base falsa en memoria, con el mismo estilo que `plan-servidor.test.ts`)

**Consume:** `validarConsigna`, `puntosDeItem`, `materialesDelDocumento` y `llevaNota` (tarea 2); `generarSemilla` (tarea 3).

**Interfaces que produce:**

```ts
export async function listarConsignas(workspaceId: string, planificacionId: string, f?: { unidadId?: string; claseId?: string; tipo?: TipoConsigna; texto?: string; archivadas?: boolean }): Promise<ConsignaResumen[]>;
export type ConsignaResumen = { id: string; unidadId: string; claseId: string | null; tipo: TipoConsigna; enunciado: string; puntaje: number; temas: string; archivada: boolean; usos: number };
export async function obtenerConsigna(workspaceId: string, id: string): Promise<ConsignaCompleta | null>; // con materiales enlazados { materialId, titulo, tipo, ubicacion }
export async function guardarConsigna(workspaceId: string, a: { id?: string; planificacionId: string; unidadId: string; claseId: string | null; entrada: ConsignaEntrada; materiales: { materialId: string; ubicacion: string | null }[] }): Promise<{ ok: true; id: string } | { ok: false; error: string }>;
export async function archivarConsigna(workspaceId: string, id: string, archivada: boolean): Promise<void>;
export async function borrarConsigna(workspaceId: string, id: string): Promise<{ ok: true } | { ok: false; error: string }>; // si tiene usos: error "Esta consigna está en N documento(s). Podés archivarla."
export async function traerConsignas(workspaceId: string, a: { ids: string[]; planificacionId: string; unidadId: string }): Promise<number>; // copia desde otra planificación propia, sin materiales enlazados

export async function listarDocumentos(workspaceId: string, planificacionId: string): Promise<DocumentoResumen[]>;
export type DocumentoResumen = { id: string; unidadId: string | null; tipo: TipoDocumento; titulo: string; items: number; puntos: number; versiones: number };
export async function crearDocumento(workspaceId: string, a: { planificacionId: string; unidadId: string | null; tipo: TipoDocumento; titulo: string }): Promise<string>;
export async function guardarDocumento(workspaceId: string, id: string, a: { titulo: string; instrucciones: string | null; versiones: number; items: { consignaId: string | null; texto: string | null; puntaje: string | number | null }[] }): Promise<{ ok: true } | { ok: false; error: string }>;
export async function regenerarMezcla(workspaceId: string, id: string): Promise<void>; // semilla nueva
export async function borrarDocumento(workspaceId: string, id: string): Promise<void>;
export async function documentoParaImprimir(workspaceId: string, id: string): Promise<DocumentoParaImprimir | null>;
export type DocumentoParaImprimir = {
  tipo: TipoDocumento; titulo: string; instrucciones: string | null; versiones: number; semilla: string;
  materia: string; anio: string;
  items: ({ id: string; tipo: null; texto: string } | { id: string; tipo: TipoConsigna; enunciado: string; opciones: string[] | null; correcta: number | null; verdadera: boolean | null; pideJustificacion: boolean; puntosJustificacion: number | null; respuestaJustificacion: string | null; respuestaEsperada: string | null; renglones: number; puntos: number })[];
  puntosTotales: number;
  materiales: { titulo: string; tipo: string; ubicaciones: string[] }[]; // unión sin repetir
};
```

**Reglas:**
- `guardarConsigna`:
  - la unidad, la clase (si hay) y cada material tienen que ser de la misma planificación; si no, `NO_EXISTE`;
  - la clase tiene que ser de esa unidad;
  - reemplaza los enlaces de material en la misma transacción;
  - una consigna nueva va al final de su unidad.
- `guardarDocumento`:
  - solo consignas de la misma planificación y no archivadas, salvo que el documento ya las tuviera;
  - bloques de texto solo en `GUIA` y `CUADERNILLO`;
  - como mucho `MAX_ITEMS_DOCUMENTO`;
  - `versiones` entre 1 y 4, y se fuerza a 1 si el tipo no admite versiones;
  - al menos una consigna si el documento lleva nota.
- `crearDocumento` guarda `semilla = generarSemilla()`.

- [ ] **Paso 1.** Escribir los tests que fallan:
  - Cada lectura y escritura con un id de otro espacio no encuentra nada o tira `NO_EXISTE`.
  - `guardarConsigna` con un material de otra planificación → `NO_EXISTE`.
  - `guardarConsigna` con una clase de otra unidad → `NO_EXISTE`.
  - `borrarConsigna` de una consigna usada en 2 documentos → `{ ok:false, error:"Esta consigna está en 2 documentos. Podés archivarla." }`.
  - `borrarConsigna` de una consigna sin usos → la borra con sus enlaces.
  - Archivar una consigna usada no la saca del documento: `documentoParaImprimir` la sigue trayendo.
  - `guardarDocumento` con un bloque de texto en una `PRUEBA` → error.
  - `guardarDocumento` de una `GUIA` con `versiones: 3` → guarda 1.
  - `documentoParaImprimir`:
    - con dos consignas que comparten material → `materiales` tiene ese material una sola vez y junta las dos ubicaciones;
    - `puntosTotales` suma los puntajes del ítem o de la consigna, más la justificación.
  - `traerConsignas` desde otra planificación del mismo espacio → crea copias en la unidad destino, sin enlaces de material. Desde otro espacio → `NO_EXISTE`.
- [ ] **Paso 2.** Correr y ver que fallan: `npx vitest run lib/registro-docente/banco-servidor.test.ts`.
- [ ] **Paso 3.** Implementar.
- [ ] **Paso 4.** Correr. Esperado: PASS.
- [ ] **Paso 5.** Commit: `Registro docente: servidor del banco de consignas y de los documentos`.

### Tarea 6: Copiar la planificación y la biblioteca con consignas y documentos

**Archivos:**
- Modificar: `apps/fotoffice/lib/registro-docente/plan-servidor.ts` (`copiarPlanificacion`), `apps/fotoffice/lib/registro-docente/planificacion.ts` (`ContenidoVersion`, `PlanParaPublicar`, `armarContenidoVersion`), `apps/fotoffice/lib/registro-docente/biblioteca-servidor.ts` (`publicarVersion`, `copiarVersion`, `contenidoDe`), `apps/fotoffice/app/(shell)/registro-docente/biblioteca/_componentes/vista-version.tsx`
- Test: `plan-servidor.test.ts`, `planificacion.test.ts`, `biblioteca-servidor.test.ts`

**Produce:**
- `ContenidoVersion.unidades[i]` suma tres campos **opcionales**:
  - `materiales?: MaterialPublicado[]`;
  - `consignas?: ConsignaPublicada[]`;
  - `documentos?: DocumentoPublicado[]`.
- `ConsignaPublicada` = los campos de `ConsignaValida`, más:
  - `clase: number | null` (posición de la clase dentro de la unidad);
  - `materiales: { ref: MaterialRef; ubicacion: string | null }[]`, donde `MaterialRef = { lugar: "unidad"; n: number } | { lugar: "clase"; clase: number; n: number }` (índices dentro del contenido publicado).
- `DocumentoPublicado` = `{ tipo, titulo, instrucciones, versiones, items: ({ consigna: number; puntaje: number | null } | { texto: string })[] }`, donde `consigna` es el índice dentro de `consignas` de la misma unidad. Los documentos «de toda la planificación» van en `ContenidoVersion.documentosGenerales?`, y sus consignas se refieren como `{ unidad: number; consigna: number }`.
- Las consignas archivadas no se publican, salvo que un documento publicado las use.

- [ ] **Paso 1.** Escribir los tests que fallan:
  - `copiarPlanificacion`:
    - copia consignas, enlaces, documentos e ítems;
    - el enlace de una consigna apunta al **material copiado** (foco de revisión 4);
    - el ítem del documento apunta a la consigna copiada;
    - la semilla se copia igual.
  - `armarContenidoVersion` incluye consignas (con `respuestaEsperada`, `correcta` y `verdadera`) y documentos. Un material de archivo no confirmado pasa a referencia, también cuando lo usa una consigna.
  - `copiarVersion` de un contenido **sin** `consignas`, `documentos` ni `materiales` de unidad (versión vieja) → funciona igual que hoy (foco de revisión 5).
  - `copiarVersion` de un contenido nuevo → crea consignas, enlaces y documentos en la planificación nueva.
- [ ] **Paso 2.** Correr y ver que fallan: `npx vitest run lib/registro-docente/plan-servidor.test.ts lib/registro-docente/planificacion.test.ts lib/registro-docente/biblioteca-servidor.test.ts`.
- [ ] **Paso 3.** Implementar. La pantalla de la versión en la biblioteca muestra, por unidad, la cantidad de consignas y los títulos de los documentos.
- [ ] **Paso 4.** Correr. Esperado: PASS.
- [ ] **Paso 5.** Commit: `Registro docente: la copia y la biblioteca llevan las consignas y los documentos`.

### Tarea 7: Maquetado del PDF (módulo puro)

**Archivos:**
- Crear: `apps/fotoffice/lib/registro-docente/documento-maqueta.ts`
- Test: `apps/fotoffice/lib/registro-docente/documento-maqueta.test.ts`

**Consume:** `DocumentoParaImprimir` (tarea 5), `armarVersion` (tarea 3).

**Interfaces que produce:**

```ts
export type Medidor = (texto: string, tamano: number, negrita: boolean) => number; // ancho en puntos
export type Encabezado = { escuela: string | null; curso: string | null; materia: string; docente: string | null; fecha: string | null; logo: boolean };
export type OpcionesImpresion = { letra: LetraVersion | null; conClave: boolean; encabezado: Encabezado };
export type Pieza =
  | { tipo: "texto"; x: number; y: number; texto: string; tamano: number; negrita: boolean }
  | { tipo: "linea"; x1: number; y1: number; x2: number; y2: number; grosor: number }
  | { tipo: "circulo"; x: number; y: number; r: number; relleno: boolean }
  | { tipo: "rect"; x: number; y: number; ancho: number; alto: number }
  | { tipo: "logo"; x: number; y: number; ancho: number; alto: number };
export type Pagina = { piezas: Pieza[] };
export function sanearWinAnsi(t: string): string; // reemplaza lo que Helvetica no puede dibujar
export function maquetarDocumento(doc: DocumentoParaImprimir, op: OpcionesImpresion, medir: Medidor): Pagina[];
```

**Medidas de la hoja:**
- A4 = 595,28 × 841,89 puntos, con márgenes de 50;
- cuerpo en 11 puntos, título en 14 en negrita;
- renglones de respuesta cada 22 puntos.

**Encabezado** (solo en la primera hoja), en este orden:
1. logo a la izquierda, si `logo`;
2. escuela; curso; materia; docente;
3. «Fecha: ____» si `fecha` es `null`, o la fecha;
4. tipo de documento y título;
5. «Nombre y apellido: ______»;
6. «Versión B» si `letra` no es `null` y `doc.versiones > 1`;
7. recuadro «Nota» a la derecha, solo si `llevaNota`.

**Cuerpo:**
- Instrucciones, si hay.
- Cada consigna, numerada «1.», «2.»…, con «(2 puntos)» o «(1 punto)», con dos decimales solo si hace falta («(2,5 puntos)»).
- Opción múltiple: letras a) b) c)… en el orden de la versión, cada una con un círculo para marcar.
- Verdadero/falso: «V» y «F», cada una con su círculo. Si pide justificar: «Si es falsa, justificá:» y 3 renglones.
- Desarrollo: tantos renglones como `renglones`.
- Bloques de texto (guías y cuadernillos), sin número.
- Una consigna se parte entre hojas solo por renglones. El enunciado y sus opciones no se separan, salvo que no entren en una hoja vacía.

**Pie:** «Hoja 1 de 3» centrado.

**Con `conClave`:**
- el título suma «— Clave»;
- la opción correcta lleva el círculo relleno, y el V/F correcto también;
- en lugar de renglones va «Respuesta esperada: …» en cursiva simulada (texto normal precedido por esa etiqueta);
- sin renglón de nombre ni recuadro de nota.

Las guías y los cuadernillos no tienen recuadro de nota ni versión.

- [ ] **Paso 1.** Escribir los tests que fallan, con un `medir` de mentira: `(t, tam) => t.length * tam * 0.5`.
  - Una prueba de 3 consignas → 1 hoja. La primera tiene un texto «Nombre y apellido:», un `rect` de nota y «Hoja 1 de 1».
  - Con `letra: "B"`, `versiones: 2` → aparece «Versión B», y el orden de las consignas es el de `armarVersion(…, "B")`.
  - Una guía → sin `rect` de nota y sin «Versión».
  - `conClave: true` en una opción múltiple con `correcta: 2` → exactamente un `circulo` con `relleno: true` por pregunta, y está en la fila de la opción original 2 aunque la versión la haya movido.
  - Una consigna con 30 renglones al final de una hoja casi llena → pasa a la hoja siguiente. Ninguna pieza queda con `y < 50` ni `y > 791,89` (foco de revisión 3).
  - Un enunciado de 3.000 caracteres → se reparte en líneas, y ninguna línea mide más que el ancho útil.
  - `sanearWinAnsi("Hola 👋 ≈ → «sí»")` → no contiene caracteres fuera de WinAnsi, conserva «sí», y «→» pasa a «->» (foco de revisión 2).
  - Puntos: `2` → «(2 puntos)», `1` → «(1 punto)», `2.5` → «(2,5 puntos)».
- [ ] **Paso 2.** Correr y ver que fallan: `npx vitest run lib/registro-docente/documento-maqueta.test.ts`.
- [ ] **Paso 3.** Implementar.
- [ ] **Paso 4.** Correr. Esperado: PASS.
- [ ] **Paso 5.** Commit: `Registro docente: maquetado de los documentos para imprimir`.

### Tarea 8: PDF, ruta de descarga y logo de la escuela

**Archivos:**
- Crear: `apps/fotoffice/lib/registro-docente/documento-pdf.ts`
- Test: `apps/fotoffice/lib/registro-docente/documento-pdf.test.ts`
- Crear: `apps/fotoffice/app/(shell)/registro-docente/planificaciones/[pid]/documentos/[did]/pdf/route.ts`
- Modificar: la ficha de la escuela en `apps/fotoffice/app/(shell)/registro-docente/escuelas/[id]/` (carga de logo), `apps/fotoffice/lib/registro-docente/plan-almacen.ts` (clave y subida del logo)

**Consume:** `maquetarDocumento` y `sanearWinAnsi` (tarea 7), `documentoParaImprimir` (tarea 5).

**Interfaces que produce:**
- `export async function generarPdfDocumento(doc: DocumentoParaImprimir, op: OpcionesImpresion, logo: { bytes: Uint8Array; mime: "image/png" | "image/jpeg" } | null): Promise<Uint8Array>`. El `medir` usa `font.widthOfTextAtSize`. Si `logo` es `null`, se fuerza `encabezado.logo = false`.
- Ruta `GET …/documentos/[did]/pdf?version=A|B|C|D|todas&clave=1&curso=<cursoId>`:
  - requiere `requireRegistro("MANAGE")`;
  - `version=todas` (por defecto cuando `versiones > 1`) devuelve un solo PDF con las versiones una tras otra, cada una empezando en hoja nueva;
  - `curso`, si es de este espacio y sigue esta planificación, completa escuela, curso y logo. Si no, quedan renglones en blanco;
  - `docente` = nombre del usuario de la sesión;
  - nombre del archivo: `<tipo>-<titulo>-<version|clave>.pdf`, sin acentos ni espacios;
  - cualquier error de acceso → 404, como `contratos/[id]/pdf/route.ts`.
- Logo: clave `registro-docente/escuela/<escuelaId>/logo.<png|jpg>` en el bucket de la planificación. Solo PNG o JPEG, de hasta 1 MB. Se puede subir, cambiar y quitar desde la ficha de la escuela.

- [ ] **Paso 1.** Escribir los tests que fallan en `documento-pdf.test.ts`:
  - genera un PDF que `PDFDocument.load` abre, con la cantidad de hojas que dio `maquetarDocumento`;
  - con un enunciado que incluye «👋 ≈» no tira error;
  - con un logo PNG de 1×1 lo incrusta sin error.
- [ ] **Paso 2.** Correr y ver que fallan: `npx vitest run lib/registro-docente/documento-pdf.test.ts`.
- [ ] **Paso 3.** Implementar el generador, la ruta y la carga del logo. Antes de escribir la ruta, leer en `node_modules/next/dist/docs/` lo de route handlers y `params` como promesa.
- [ ] **Paso 4.** Correr los tests. Esperado: PASS.
- [ ] **Paso 5.** Commit: `Registro docente: PDF de los documentos con formato escolar y logo de la escuela`.

### Tarea 9: Pantallas del banco, de los documentos y de «Recursos»

**Archivos:**
- Crear:
  - `apps/fotoffice/app/(shell)/registro-docente/planificaciones/[pid]/recursos/page.tsx`
  - `apps/fotoffice/app/(shell)/registro-docente/planificaciones/[pid]/consignas/nueva/page.tsx`
  - `apps/fotoffice/app/(shell)/registro-docente/planificaciones/[pid]/consignas/[cid]/page.tsx`
  - `apps/fotoffice/app/(shell)/registro-docente/planificaciones/[pid]/documentos/[did]/page.tsx`
  - `apps/fotoffice/app/(shell)/registro-docente/planificaciones/banco-actions.ts`
  - `apps/fotoffice/app/(shell)/registro-docente/planificaciones/_componentes/editor-consigna.tsx`
  - `apps/fotoffice/app/(shell)/registro-docente/planificaciones/_componentes/editor-documento.tsx`
  - `apps/fotoffice/app/(shell)/registro-docente/planificaciones/_componentes/traer-consignas.tsx`
- Modificar: `apps/fotoffice/app/(shell)/registro-docente/planificaciones/[pid]/page.tsx` (enlaces «Recursos» y «Banco de consignas»)
- Test: `apps/fotoffice/lib/registro-docente/banco-pantalla.ts` + `banco-pantalla.test.ts` (textos y agrupados que muestran las pantallas, puros)

**Consume:** todo lo de las tareas 2, 3, 5 y 8.

**Pantallas:**

- **Recursos** (`/recursos`). Por unidad, en este orden:
  1. «Material de estudio»: los de la unidad y los de sus clases, con la clase entre paréntesis;
  2. «Actividades y consignas»: cantidad por tipo, más «Ver banco»;
  3. «Trabajos prácticos»;
  4. «Evaluaciones»: pruebas, recuperatorios e integradoras;
  5. «Guías y cuadernillos».

  Al final, «De toda la planificación», con los documentos sin unidad. Cada bloque tiene su botón para crear.

- **Banco.** Es una sección de `/recursos`, con filtros por unidad, clase, tipo, texto y «Ver archivadas». Cada fila muestra: tipo, comienzo del enunciado (80 caracteres), puntaje, «En N documentos», y las acciones editar, archivar o desarmar el archivo, y borrar.

- **Editor de consigna:**
  - elegir unidad, clase opcional y tipo;
  - enunciado y puntaje;
  - según el tipo:
    - opciones con «correcta» por radio controlado, y agregar, quitar o subir/bajar;
    - V/F, justificación y sus puntos;
    - respuesta esperada y renglones;
  - temas;
  - materiales: casillas con los materiales de la planificación agrupados por unidad y clase, cada uno con su «Dónde está la respuesta».

  Los errores de `validarConsigna` se muestran al lado del formulario.

- **Editor de documento:**
  - tipo (fijo después de crear), título e instrucciones;
  - versiones (1 a 4; oculto si el tipo no admite);
  - lista de ítems con subir/bajar y quitar, y puntaje propio opcional;
  - «Agregar consignas» abre el banco filtrado por la unidad del documento, con casillas;
  - «Nueva consigna» guarda en el banco y la agrega;
  - en guías y cuadernillos, «Agregar texto»;
  - abajo, el total de puntos y el «Material del documento» (unión sin repetir, con ubicaciones);
  - botones:
    - «Imprimir» (todas las versiones);
    - «Imprimir versión…»;
    - «Clave para la docente»;
    - en guías y cuadernillos, «Imprimir con respuestas»;
    - selector «Encabezado de»: «Sin curso» o los cursos que siguen la planificación;
    - «Mezclar de nuevo».

- **«Traer de otra planificación».** Lista las otras planificaciones del espacio y sus consignas con casillas. Las elegidas se copian a la unidad elegida.

**Acciones (`banco-actions.ts`):** cada una llama `requireRegistro("MANAGE")`, usa `mensajeDeErrorPlan` para `NO_EXISTE` y revalida la ruta. Antes de escribirlas, leer en `node_modules/next/dist/docs/` lo de server actions.

- [ ] **Paso 1.** Escribir los tests que fallan en `banco-pantalla.test.ts`:
  - `agruparRecursos(unidades, documentos, consignas, materiales)` devuelve, por unidad, los cinco bloques en el orden de arriba, y los documentos sin unidad aparte;
  - `textoUsos(0) === "Sin usar"`, `textoUsos(1) === "En 1 documento"`, `textoUsos(3) === "En 3 documentos"`;
  - `resumenEnunciado` corta en 80 caracteres sin partir una palabra y agrega «…».
- [ ] **Paso 2.** Correr y ver que fallan: `npx vitest run lib/registro-docente/banco-pantalla.test.ts`.
- [ ] **Paso 3.** Implementar `banco-pantalla.ts`, las acciones y las pantallas.
- [ ] **Paso 4.** Correr todo el módulo: `npx vitest run lib/registro-docente`. Esperado: PASS. Después, si entra en memoria, `npx tsc --noEmit -p .` en `apps/fotoffice`.
- [ ] **Paso 5.** Commit: `Registro docente: pantallas del banco de consignas, los documentos y los recursos`.

### Tarea 10: Prueba de punta a punta en una rama temporal

**Archivos:** ninguno nuevo en el repositorio. Scripts de prueba en el scratchpad de la sesión.

- [ ] **Paso 1.** Crear una rama temporal de Neon en `divine-hall-10689679` (padre `br-old-rain-adwthzng`) y aplicar la migración de la tarea 1.
- [ ] **Paso 2.** Con un script que use las funciones de servidor reales contra esa rama, armar en un espacio de prueba:
  - una planificación de 2 unidades;
  - 6 consignas, 2 de cada tipo, una de ellas un V/F con justificación;
  - cuatro consignas que apuntan al mismo material de unidad;
  - una prueba con 2 versiones y una guía con un bloque de texto.
- [ ] **Paso 3.** Generar los PDF: versión A, versión B, todas, clave y guía. Guardarlos en el scratchpad y mirarlos (leer el PDF como imagen) para revisar:
  - el encabezado;
  - que la B tenga otro orden;
  - que la clave marque bien;
  - que ningún texto salga del margen.
- [ ] **Paso 4.** Copiar la planificación, publicarla en la biblioteca y copiar esa versión. Verificar con SQL que las consignas, los enlaces y los documentos de cada copia apuntan a sus propias filas.
- [ ] **Paso 5.** Borrar la rama temporal y confirmar con `list_branches` que ya no está.
- [ ] **Paso 6.** Anotar en el PR qué se probó y qué no (por ejemplo, la pantalla en el navegador con sesión real).
