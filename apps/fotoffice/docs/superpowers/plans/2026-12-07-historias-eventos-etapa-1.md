# Historias de eventos — Etapa 1 (collages) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** FOTOFFICE elige fotos de las galerías de entrega de DNX Estudio, arma collages llamativos y los publica solos como historias, alternando @dnxestudio y @dnxfotografia, con etiquetas a ambas cuentas y a los proveedores de la fiesta.

**Architecture:** Todo vive en `apps/fotoffice/lib/historias/` y corre en Vercel: un cron diario planifica la cola (reglas puras y testeadas), elige fotos con `sharp`, dibuja el collage con `@repo/social-pieces` y crea un `DnxSocialPublishRequest`; un cron en los horarios publica con `createInstagramPublishProvider` de `@repo/social-publisher`. Los archivos van al R2 privado de FOTOFFICE y Meta los baja con URL firmada. Los videos (job de Cloud Run, banco de música) son la **Etapa 2**, plan aparte; esta etapa deja la columna `formato` y la mezcla preparadas.

**Tech Stack:** Next.js (leer `node_modules/next/dist/docs/` antes de escribir rutas), Prisma (`@repo/db`), Postgres Neon, vitest 3, sharp, `@repo/social-pieces` / `@repo/design-studio`, `@repo/social-publisher`, Cloudflare R2 (S3).

**Spec:** `apps/fotoffice/docs/superpowers/specs/2026-12-07-historias-de-eventos-design.md`

## Global Constraints

- Todo texto de pantalla, commit y PR en español rioplatense claro; código e identificadores pueden ir en español como el resto de `apps/fotoffice`.
- Sólo workspace DNX Estudio: se enciende por la fila de `FotofficeHistoriasAjustes`; sin fila, el módulo no hace nada.
- Entran galerías `kind = 'ENTREGA'`, `status = 'PUBLICADA'`, `archivedAt IS NULL`, `historiasActivas = true` y **más de 50** fotos `status='LISTA'` y `mediaType='FOTO'`.
- Por defecto: 5 historias por día por cuenta, 3 por evento, separadas ≥ 2 días, horizonte de 7 días, horarios ART `10:00, 12:00, 14:00, 17:00, 19:00, 21:00`.
- Cada historia sale en **una** cuenta; las de un evento alternan cuentas.
- Etiquetas: siempre la **otra** cuenta DNX (la que publica no se etiqueta) + proveedores con Instagram; máximo 20; Meta rechaza → se saca sólo ésa (ya lo hace el proveedor de Instagram con `dropped`).
- Texto de la pieza: frase + nombre del evento; **nunca apellidos**.
- Zona segura 1080×1920: nada de texto ni logos en los 250 px de arriba ni de abajo.
- Interruptor `publicar` **apagado** por defecto; además se publica de verdad sólo si `DNX_SOCIAL_PUBLISHER_LIVE === "true"`.
- Migraciones: SQL a mano en `packages/db/prisma/migrations/<timestamp>_fotoffice_*`, aplicadas en el proyecto Neon `compramelafoto` (`divine-hall-10689679`), rama `development` (`br-old-rain-adwthzng`) y registradas en `_prisma_migrations` con el checksum del archivo. Nunca la rama `production`.
- FOTOFFICE no tiene staging: va directo a producción. No se usa música en tendencia ni temas comerciales.
- No importar código de `apps/compramelafoto`: se copia la forma.

## Review Focus

1. **Galería con menos de 3 tandas de fotos buenas** (p. ej. 55 fotos, la mitad oscuras): debe salir con menos historias, nunca repetir fotos ni romper el plan. → test en Task 5.
2. **Proveedor escrito como nombre o teléfono** («Salón Los Pinos», «341 555-1234», «instagram.com/x?igsh=…»): no se etiqueta lo que no es cuenta; la URL con parámetros sí da `x`. → tests en Task 3.
3. **Nombre de galería con apellido** («Fotos de Rosa María Gaibazzi», «Cumple 40 Años Juan Palma»): la pieza no muestra apellidos. → tests en Task 4.
4. **Cuenta desconectada o token vencido en el momento de publicar**: la historia queda `FALLIDA` con mensaje claro, sin bloquear las de la otra cuenta. → test en Task 9.
5. **URL firmada vencida antes de que Meta baje el archivo** (historia que se reintenta horas después): la URL se firma al publicar, no al preparar. → test en Task 9.

---

## Estructura de archivos

```
packages/db/prisma/schema.prisma                         (modelos nuevos)
packages/db/prisma/migrations/20270316090000_fotoffice_historias_eventos/migration.sql
apps/fotoffice/lib/historias/
  plan.ts / plan.test.ts                 reglas puras: qué entra, orden, cola, cuentas
  tipo-evento.ts / tipo-evento.test.ts   tipo y nombre para la pieza
  proveedores.ts / proveedores.test.ts   extraer @cuentas del cuestionario; etiquetas
  proveedores-servidor.ts                sincronizar galería ← cuestionario
  medir-foto.ts / medir-foto.test.ts     brillo, nitidez, hash con sharp
  elegir-fotos.ts / elegir-fotos.test.ts elegir fotos sin repetir
  frases.ts                              banco de frases por tipo
  collages/plantillas.ts / plantillas.test.ts   ≥20 DesignDocument DNX
  collages/logos.ts                      PNG base64 de los dos logos
  render.ts                              collage → JPEG
  almacen-historias.ts                   guardar/firmar en R2 privado
  cuentas.ts / cuentas.test.ts           conectar con token del sistema
  preparar.ts                            orquesta el cron diario
  publicar.ts / publicar.test.ts         publica las vencidas
  ajustes.ts                             leer/guardar ajustes
apps/fotoffice/app/api/cron/historias-preparar/route.ts (+ route.test.ts)
apps/fotoffice/app/api/cron/historias-publicar/route.ts (+ route.test.ts)
apps/fotoffice/app/(shell)/comunicacion/historias/page.tsx, actions.ts, cola.tsx
apps/fotoffice/components/galerias/historias-galeria.tsx   (caja en Configuración)
apps/fotoffice/lib/cuestionarios/de-fabrica.ts           (texto de la sección)
apps/fotoffice/vercel.json                               (2 crons)
```

---

### Task 1: Modelo de datos y migración

**Files:**
- Modify: `packages/db/prisma/schema.prisma` (junto a `FotofficeGaleria`, línea ~25598)
- Create: `packages/db/prisma/migrations/20270316090000_fotoffice_historias_eventos/migration.sql`

**Interfaces:**
- Produces (Prisma):
  - `FotofficeGaleria`: `historiasActivas Boolean @default(true)`, `tipoEvento String?` (CHECK `XV|BODA|CUMPLE|SESION|BAUTISMO|EMPRESA|OTRO`), `nombreHistoria String?` (1–60, CHECK).
  - `FotofficeGaleriaProveedor { id cuid, workspaceId, galeriaId, rubro String, nombre String?, instagram String?, origen String @default("MANUAL") /* CUESTIONARIO|MANUAL */, orden Int @default(0), createdAt, updatedAt }`, `onDelete: Cascade` desde galería y workspace, `@@index([galeriaId])`.
  - `FotofficeHistoriasAjustes { workspaceId String @id, publicar Boolean @default(false), porDiaPorCuenta Int @default(5), porEvento Int @default(3), horarios String[] @default(["10:00","12:00","14:00","17:00","19:00","21:00"]), cuentaEstudioId String?, cuentaFotografiaId String?, updatedAt }` (los ids apuntan a `DnxSocialAccount.id`, sin FK).
  - `FotofficeHistoria { id cuid, workspaceId, galeriaId, ordinal Int, formato String @default("COLLAGE") /* COLLAGE|VIDEO */, cuenta String /* ESTUDIO|FOTOGRAFIA */, scheduleAt DateTime, estado String @default("PREPARANDO") /* PREPARANDO|PROGRAMADA|PUBLICADA|SACADA|FALLIDA */, plantillaId String?, fotoIds String[], archivoKey String?, publishRequestId String? @unique, error String?, createdAt, updatedAt }`, `@@unique([galeriaId, ordinal])`, `@@index([workspaceId, estado, scheduleAt])`, `@@index([workspaceId, cuenta, scheduleAt])`.

- [ ] **Step 1:** Agregar los modelos y relaciones inversas (`Workspace`, `FotofficeGaleria`) al schema.
- [ ] **Step 2:** Escribir `migration.sql` con `CREATE TABLE`, `ALTER TABLE "FotofficeGaleria" ADD COLUMN …`, los CHECK de los textos cerrados y los índices.
- [ ] **Step 3:** Run `pnpm --filter @repo/db exec prisma validate` y `pnpm --filter @repo/db exec prisma generate` → sin errores.
- [ ] **Step 4:** Aplicar el SQL en la rama `development` (Neon `run_sql_transaction`, confirmando antes el endpoint `ep-dawn-dew-adyr8f1v`), registrar en `_prisma_migrations` con el sha256 del archivo y comprobar `select count(*) from "FotofficeHistoria"` = 0.
- [ ] **Step 5:** Commit `Historias de eventos: tablas y columnas nuevas`.

### Task 2: Plan de la cola (reglas puras)

**Files:** Create `apps/fotoffice/lib/historias/plan.ts`, `plan.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type Cuenta = "ESTUDIO" | "FOTOGRAFIA";
  export type AjustesHistorias = { porDiaPorCuenta: number; porEvento: number; horarios: string[] };
  export const AJUSTES_POR_DEFECTO: AjustesHistorias;           // 5, 3, los 6 horarios
  export const MIN_FOTOS = 51; export const SEPARACION_DIAS = 2; export const HORIZONTE_DIAS = 7;
  export type GaleriaCandidata = { id: string; kind: string; status: string; archivedAt: Date | null;
    historiasActivas: boolean; fotosListas: number; publishedAt: Date | null; eventDate: Date | null };
  export function galeriaEntra(g: GaleriaCandidata): boolean;
  export function ordenarGalerias(gs: GaleriaCandidata[], ahora: Date): GaleriaCandidata[];
  export type HistoriaExistente = { galeriaId: string; ordinal: number; cuenta: Cuenta; scheduleAt: Date; estado: string };
  export type NuevaHistoria = { galeriaId: string; ordinal: number; cuenta: Cuenta; scheduleAt: Date; formato: "COLLAGE" | "VIDEO" };
  export function cuentaDe(indiceGaleria: number, ordinal: number): Cuenta;
  export function planificar(input: { ahora: Date; ajustes: AjustesHistorias;
    galerias: GaleriaCandidata[]; existentes: HistoriaExistente[];
    formatoDe?: (ordinal: number) => "COLLAGE" | "VIDEO" }): NuevaHistoria[];
  export function instanteART(fecha: string /* YYYY-MM-DD */, hhmm: string): Date; // ART = UTC-3 fijo
  ```
- Reglas: «reciente» = `publishedAt` en los últimos 30 días **y** `eventDate` en los últimos 60; recientes primero, después por `eventDate` desc. `cuentaDe(i, n)` = ESTUDIO si `(i + n) % 2 === 1` con `n` desde 1 (galería 0 empieza en ESTUDIO, galería 1 en FOTOGRAFIA). Los lugares de un día son `horarios × cuenta`; cada cuenta usa a lo sumo `porDiaPorCuenta` y a lo sumo 1 por horario. Las existentes en estado `SACADA` o `FALLIDA` **no** liberan su ordinal (no se vuelve a planificar ese ordinal). Sólo se planifican lugares con instante > `ahora` y ≤ `ahora + 7 días`. Formato por defecto: `COLLAGE` (la Etapa 2 pasa `formatoDe`).

- [ ] **Step 1: Tests** (`plan.test.ts`):
  - `galeriaEntra` false con 50 fotos, true con 51; false si `historiasActivas=false`, `kind='SELECCION'`, `status='BORRADOR'` o archivada.
  - `ordenarGalerias`: una publicada hace 5 días con evento de hace 10 va antes que una publicada hace 5 días con evento de 2019 (importada de Proof), y ésta antes que una de 2018.
  - `planificar` con 3 galerías, ahora `2026-12-08T09:00-03:00`, sin existentes: ninguna cuenta supera 5 por día; nunca dos de la misma cuenta en el mismo instante; las 3 de cada galería tienen cuentas `[E,F,E]` o `[F,E,F]` y días separados por ≥ 2; todos los `scheduleAt` dentro de 7 días y > ahora.
  - con existentes de la galería A ordinales 1 y 2 (uno `SACADA`): sólo planifica el ordinal 3 de A, ≥ 2 días después del 2.
  - `instanteART("2026-12-08","10:00").toISOString()` = `"2026-12-08T13:00:00.000Z"`.
- [ ] **Step 2:** Run `pnpm --filter fotoffice test -- lib/historias/plan.test.ts` → FAIL.
- [ ] **Step 3:** Implementar `plan.ts`.
- [ ] **Step 4:** Run otra vez → PASS.
- [ ] **Step 5:** Commit `Historias: reglas de la cola`.

### Task 3: Proveedores desde el cuestionario y etiquetas

**Files:** Create `lib/historias/proveedores.ts`, `proveedores.test.ts`, `proveedores-servidor.ts`; Modify `lib/cuestionarios/de-fabrica.ts`

**Interfaces:**
- Consumes: `RespuestaGuardada = { preguntaId, etiqueta, seccion, valor }` y `leerRespuestasGuardadas` de `lib/cuestionarios/tipos.ts`.
- Produces:
  ```ts
  export const RUBROS: readonly string[]; // los 12 ids sin prefijo: salon, ambientacion, dj, 360, catering, vestido, maquillaje, peluqueria, zapatos, planner, mesa_dulce, otros
  export function extraerInstagram(texto: string): string | null;         // sin @, minúsculas
  export function proveedoresDesdeRespuestas(r: RespuestaGuardada[]): { rubro: string; nombre: string | null; instagram: string | null }[];
  export const HANDLES_DNX: Record<Cuenta, string>; // { ESTUDIO: "dnxestudio", FOTOGRAFIA: "dnxfotografia" }
  export function etiquetasDeHistoria(cuenta: Cuenta, proveedores: { instagram: string | null }[]): string[];
  // proveedores-servidor.ts
  export async function sincronizarProveedoresDeGaleria(galeriaId: string): Promise<{ agregados: number }>;
  ```
- `sincronizarProveedoresDeGaleria`: galería → proyecto → `clientId` → `FotofficeCuestionarioEnvio` respondido más reciente; borra sólo las filas `origen='CUESTIONARIO'` y las vuelve a crear; nunca toca `MANUAL`; si existe una `MANUAL` del mismo rubro, no crea la del cuestionario.

- [ ] **Step 1: Tests:**
  - `extraerInstagram("@SalonLosPinos")` → `"salonlospinos"`; `"https://www.instagram.com/dj.fer/?igsh=abc"` → `"dj.fer"`; `"Los Pinos - @lospinos.eventos"` → `"lospinos.eventos"`; `"Salón Los Pinos"` → `null`; `"341 555-1234"` → `null`; `"mail@dominio.com"` → `null`.
  - `proveedoresDesdeRespuestas` ignora renglones vacíos y preguntas que no empiezan con `prov_`; para `"Salón Los Pinos"` devuelve `{ rubro:"salon", nombre:"Salón Los Pinos", instagram:null }`.
  - `etiquetasDeHistoria("ESTUDIO", [{instagram:"a"},{instagram:null},{instagram:"dnxestudio"},{instagram:"a"}])` → `["dnxfotografia","a"]` (sin la propia, sin repetidos, sin nulos); con 25 proveedores corta en 20.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implementar. **Step 4:** Run → PASS.
- [ ] **Step 5:** En `de-fabrica.ts` cambiar la `descripcion` de las dos secciones «Proveedores de la fiesta» a: `"Poné la cuenta de Instagram de cada proveedor (por ejemplo @salonlospinos). Si no tiene, el nombre."` (XV) y la misma en plural para bodas. Como los cuestionarios de fábrica ya pueden estar copiados en la base, actualizar también esas filas con SQL en `development` (`FotofficeCuestionario` del workspace DNX) y anotarlo en el PR.
- [ ] **Step 6:** Commit `Historias: proveedores de la fiesta y etiquetas`.

### Task 4: Tipo de evento, nombre para la pieza y frases

**Files:** Create `lib/historias/tipo-evento.ts`, `tipo-evento.test.ts`, `frases.ts`

**Interfaces:**
- Produces:
  ```ts
  export type TipoEvento = "XV" | "BODA" | "CUMPLE" | "SESION" | "BAUTISMO" | "EMPRESA" | "OTRO";
  export function adivinarTipoEvento(nombre: string): TipoEvento;
  export function nombreParaHistoria(nombreGaleria: string, tipo: TipoEvento): string | null;
  export function fraseDelDia(tipo: TipoEvento, semilla: number): string; // frases.ts, ≥ 8 por tipo
  ```
- Reglas: XV si `/\bxv\b|15|quince/i`; BODA si `/boda|casamiento|civil/i` o patrón «Nombre y Nombre»; CUMPLE `/cumple|\b\d{2} años\b/i`; SESION `/sesi[oó]n|book|newborn|embaraz/i`; BAUTISMO `/bautismo|comuni[oó]n/i`; el resto OTRO (EMPRESA sólo a mano). `nombreParaHistoria`: «Fotos de A B C» → `"A"`; «XV Jazmin» → `"XV de Jazmin"`; «Sofía y Franco» → igual; para el resto, sólo la primera palabra con mayúscula que no sea del tipo (p. ej. «Cumple 40 Años Juan Palma» → `"Juan"`); `null` si no encuentra nada (la pieza va sin nombre). El campo `FotofficeGaleria.nombreHistoria`, si está, gana siempre.

- [ ] **Step 1: Tests** con los nombres reales: «Fotos de Rosa María Gaibazzi» → `"Rosa"`; «Cumple 40 Años Juan Palma» → tipo CUMPLE, nombre `"Juan"`; «XV Jazmin» → XV, `"XV de Jazmin"`; «Sofía y Franco» → BODA, `"Sofía y Franco"`; «Sesión Guillermina» → SESION, `"Guillermina"`; «Cata de Vinos - Segreto» → OTRO; ningún resultado contiene la segunda palabra de un «Fotos de Nombre Apellido».
- [ ] **Step 2:** FAIL. **Step 3:** Implementar (frases en español, cortas, sin signos de pregunta raros). **Step 4:** PASS.
- [ ] **Step 5:** Commit `Historias: tipo de evento y nombre para la pieza`.

### Task 5: Medir y elegir fotos

**Files:** Create `lib/historias/medir-foto.ts`, `medir-foto.test.ts`, `elegir-fotos.ts`, `elegir-fotos.test.ts`

**Interfaces:**
- Consumes: `leerObjeto(clave)` de `lib/galerias/almacen.ts` (se lee la `thumbKey` de 480 px para medir y la `viewKey` de 2048 px para dibujar).
- Produces:
  ```ts
  export type Medida = { brillo: number /*0-255*/; nitidez: number; hash: bigint /*dHash 64 bits*/; ancho: number; alto: number };
  export async function medirFoto(bytes: Buffer): Promise<Medida>;
  export function muestrear<T>(fotosEnOrden: T[], n: number): T[];   // repartidas a lo largo
  export type Candidata = { id: string; medida: Medida };
  export function elegirFotos(cands: Candidata[], usadas: Set<string>, cantidad: number,
    opciones?: { preferir?: "VERTICAL" | "MEZCLA" }): string[];
  ```
- Reglas: descartar `brillo < 40` o `> 225`, `nitidez` bajo el percentil 25 de la galería, casi duplicadas (distancia de Hamming del dHash ≤ 6 contra una ya elegida) y las `usadas`; repartir lo elegido a lo largo del orden (no todas del principio). Nitidez = varianza del laplaciano sobre gris 3×3 (`sharp().greyscale().convolve(...)` + `stats()`).
- [ ] **Step 1: Tests:** imagen negra (sharp `create`) → `brillo < 10`; imagen con tablero de ajedrez tiene más `nitidez` que la misma desenfocada (`blur(8)`); dos copias de la misma imagen → hash igual. `elegirFotos` nunca devuelve ids de `usadas`, ni dos casi iguales, y si sólo quedan 2 buenas y piden 4, devuelve 2 (no rellena con malas). `muestrear([0..99], 10)` → 10 valores crecientes que cubren desde < 10 hasta > 89.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** PASS.
- [ ] **Step 5:** Commit `Historias: medir y elegir las mejores fotos`.

### Task 6: Plantillas de collage DNX

**Files:** Create `lib/historias/collages/plantillas.ts`, `plantillas.test.ts`, `collages/logos.ts`

**Interfaces:**
- Consumes: `DesignDocument`, `VariableContract` de `@repo/design-studio` (mismo formato que `apps/compramelafoto/lib/social/album-story-collages.ts`, que sirve de ejemplo de estructura; no se importa).
- Produces:
  ```ts
  export const STORY_W = 1080, STORY_H = 1920, SEGURA = 250;
  export type PlantillaHistoria = { id: string; nombre: string; fotos: 1|2|3|4|5;
    aspectos: ("VERTICAL"|"HORIZONTAL")[]; tipos: TipoEvento[] | "TODOS"; document: DesignDocument; contract: VariableContract };
  export const PLANTILLAS: PlantillaHistoria[];   // ≥ 20
  export function elegirPlantilla(input: { tipo: TipoEvento; aspectos: ("VERTICAL"|"HORIZONTAL")[];
    ultimasDeLaCuenta: string[] /* ids, más reciente primero */; semilla: number }): PlantillaHistoria;
  export const LOGO_REF: Record<Cuenta, string>; export function leerRecursoHistoria(ref: string): Uint8Array | null;
  ```
- Variables del contrato: `foto1..foto5`, `nombre`, `frase`, `logo`. Estilo: **llamativo** (fondos de color/degradados, marcos, polaroid, fotos inclinadas, tira de película, letras grandes, bandas), nada sobrio tipo CLF, nada de naranja ni píldoras. Logos: tomar `apps/compramelafoto/public/dnx/logo-dnx.png` como base y pedir/armar las versiones «DNX Estudio» y «DNX Fotografía» (si no existen, usar el mismo logo con el nombre de la cuenta en texto) en base64 dentro de `logos.ts`.
- [ ] **Step 1: Tests:** hay ≥ 20 plantillas con ids únicos; ningún bloque de texto o logo cae en `y < 250` ni en `y + alto > 1670`; `elegirPlantilla` nunca devuelve el id de `ultimasDeLaCuenta[0]` ni de `[1]`; con `aspectos` de 3 verticales devuelve una de 3 fotos que admite verticales.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** PASS.
- [ ] **Step 5:** Generar una hoja de muestra local (script en scratchpad que dibuja las 20 con fotos de prueba y arma un PNG mosaico) y **mostrársela a Daniel antes de seguir**; ajustar lo que pida.
- [ ] **Step 6:** Commit `Historias: plantillas de collage DNX`.

### Task 7: Dibujo y almacenamiento

**Files:** Create `lib/historias/render.ts`, `lib/historias/almacen-historias.ts`

**Interfaces:**
- Consumes: Task 5 (`leerObjeto` de vistas), Task 6, `renderSocialPiece` de `@repo/social-pieces`, `clienteR2Privado()` / `bucketR2Privado()` de `lib/ficha/adjuntos-r2.ts`.
- Produces:
  ```ts
  export async function dibujarCollage(input: { plantilla: PlantillaHistoria; fotos: Buffer[]; nombre: string | null; frase: string; cuenta: Cuenta }): Promise<Buffer>; // JPEG 1080×1920, calidad 88
  export function claveHistoria(workspaceId: string, historiaId: string, ext: "jpg" | "mp4"): string; // historias/{ws}/{id}.{ext}
  export async function guardarHistoria(clave: string, cuerpo: Buffer, tipo: string): Promise<void>;
  export async function urlFirmadaHistoria(clave: string, segundos?: number /* 3600 */): Promise<string>;
  ```
- Recorte de cada foto al hueco con `sharp.resize({ fit: "cover", position: sharp.strategy.attention })` (sin servicios de caras en esta etapa).
- No se toca la regex de `lib/galerias/claves.ts`: las claves de historias viven en su propio prefijo y helper.
- [ ] **Step 1:** Test de `claveHistoria` (formato exacto) y test de `dibujarCollage` con 3 imágenes generadas → devuelve JPEG de 1080×1920 (`sharp(bytes).metadata()`).
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** PASS.
- [ ] **Step 5:** Commit `Historias: dibujar el collage y guardarlo`.

### Task 8: Conexión de las dos cuentas

**Files:** Create `lib/historias/cuentas.ts`, `cuentas.test.ts`, `lib/historias/ajustes.ts`

**Interfaces:**
- Consumes: `createMetaGraphClient`, `encryptSecret`, `tryLoadSocialMasterKeyFromEnv` de `@repo/social-publisher`.
- Produces:
  ```ts
  export function elegirCuentas(paginas: { id?: string; name?: string; instagram_business_account?: { id?: string; username?: string } | null }[]):
    { ESTUDIO: { igUserId: string; username: string } | null; FOTOGRAFIA: { igUserId: string; username: string } | null };
  export async function conectarCuentasDnx(workspaceId: string, ownerUserId: number): Promise<{ ESTUDIO: "OK" | "FALTA"; FOTOGRAFIA: "OK" | "FALTA" }>;
  export async function verificarCuentasDnx(workspaceId: string): Promise<void>; // marca status según /me
  // ajustes.ts
  export async function leerAjustes(workspaceId: string): Promise<(AjustesHistorias & { publicar: boolean; cuentaEstudioId: string | null; cuentaFotografiaId: string | null }) | null>;
  export async function guardarAjustes(workspaceId: string, cambios: Partial<…>): Promise<void>;
  ```
- Token: `FOTOFFICE_INSTAGRAM_SYSTEM_TOKEN` (usuario del sistema de Meta con las páginas «DNX Estudio» 340720999117999 y «DNX Fotografía» 1536487129734892). Se guarda cifrado en `DnxSocialAccount` (upsert por `platform+externalAccountId`), con `scopes` incluyendo `"SYSTEM_USER_TOKEN"` y un `DnxSocialAccountGrant { application: "FOTOFFICE_HISTORIAS", canPublish: true }`; los ids se escriben en `FotofficeHistoriasAjustes`.
- [ ] **Step 1: Tests** de `elegirCuentas`: reconoce `dnxestudio` y `dnxfotografia` sin importar mayúsculas; si falta una devuelve `null` en esa; ignora otras páginas (p. ej. `compramelafoto`).
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** PASS.
- [ ] **Step 5:** Commit `Historias: conectar @dnxestudio y @dnxfotografia`.

### Task 9: Publicar las historias vencidas

**Files:** Create `lib/historias/publicar.ts`, `publicar.test.ts`

**Interfaces:**
- Consumes: `createInstagramPublishProvider`, `decryptSecret`, `fetchPublishingLimit`, `hasQuotaFor`, `ProviderPublishInput` de `@repo/social-publisher`; Task 7 `urlFirmadaHistoria`; Task 8.
- Produces:
  ```ts
  export const APLICACION = "FOTOFFICE_HISTORIAS";
  export async function publicarVencidas(ahora?: Date, limite?: number /* 20 */): Promise<{ publicadas: number; fallidas: number; salteadas: number }>;
  export async function publicarUna(historiaId: string, opciones?: { forzar?: boolean }): Promise<"PUBLICADA" | "FALLIDA" | "SALTEADA">;
  ```
- Reglas: vencidas = `FotofficeHistoria.estado='PROGRAMADA'` con `scheduleAt <= ahora` (y su `DnxSocialPublishRequest` en `SCHEDULED`/`FAILED` con `nextRetryAt` vencido). Si `ajustes.publicar` es false o `DNX_SOCIAL_PUBLISHER_LIVE !== "true"` → `dryRun: true` y la historia queda `PROGRAMADA` (salteada), salvo `forzar`. La URL firmada se pide **en este momento** y se pasa como `assets[0].publicUrl`. `format: "STORY"`, `userTags` = `metadata.userTags`. Éxito → request `PUBLISHED` con `externalMediaId`, `permalink`, `publishedAt`, `dnxSocialPublishAttempt`, historia `PUBLICADA`. Error → `attemptCount+1`, `nextRetryAt` = próximo horario; a la 3.ª falla historia `FALLIDA` con `error` legible («La cuenta @dnxfotografia está desconectada», etc.). Un error de una cuenta no frena las de la otra.
- [ ] **Step 1: Tests** (proveedor y prisma simulados con `vi.mock`): con `publicar=false` no llama al proveedor; con cuenta `status != ACTIVE` la historia de esa cuenta falla con mensaje que nombra la cuenta y la de la otra cuenta se publica; la URL firmada se pide dentro de `publicarUna` (espía en `urlFirmadaHistoria` llamado después de leer la historia); a la 3.ª falla queda `FALLIDA`.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** PASS.
- [ ] **Step 5:** Commit `Historias: publicar en Instagram`.

### Task 10: Preparación diaria y crons

**Files:** Create `lib/historias/preparar.ts`, `app/api/cron/historias-preparar/route.ts` (+ `route.test.ts`), `app/api/cron/historias-publicar/route.ts` (+ `route.test.ts`); Modify `apps/fotoffice/vercel.json`

**Interfaces:**
- Consumes: Tasks 2–9.
- Produces:
  ```ts
  export async function prepararHistorias(ahora?: Date, opciones?: { limiteDibujos?: number /* 30 */ }): Promise<{ planificadas: number; dibujadas: number; errores: number }>;
  export async function prepararUna(historiaId: string): Promise<void>; // elige fotos, dibuja, guarda, crea el DnxSocialPublishRequest y pasa a PROGRAMADA
  ```
- `prepararHistorias`: para cada workspace con ajustes → `verificarCuentasDnx` → completa `tipoEvento` vacíos con `adivinarTipoEvento` → `sincronizarProveedoresDeGaleria` de las galerías que van a planificarse → `planificar` → crea `FotofficeHistoria` `PREPARANDO` → `prepararUna` para las de las próximas 48 h (hasta `limiteDibujos`, por el tiempo de la función). El request: `application: APLICACION`, `entityType: "FOTOFFICE_HISTORIA"`, `entityId: historia.id`, `idempotencyKey: "fotoffice:historia:{id}"`, `status: "SCHEDULED"`, `approvalRequired: false`, `caption: ""`, `assets: [{ assetId: "{id}-0", kind: "IMAGE", publicUrl: "", mimeType: "image/jpeg", sortOrder: 0 }]` (la URL real se pone al publicar), `metadata: { format: "STORY", userTags, plantillaId }`, `scheduleAt`.
- Rutas: mismo patrón que `app/api/cron/galerias/route.ts` (`isAuthorizedCronRequest` con `CRON_SECRET`/`FOTOFFICE_CRON_SECRET`, `GET` llama a `POST`, `maxDuration = 300`, `sanitizeError`).
- `vercel.json`: `historias-preparar` `"30 10 * * *"` (07:30 ART); `historias-publicar` `"0 13,15,17,20,22,0 * * *"` (los 6 horarios ART en UTC).
- [ ] **Step 1: Tests:** rutas devuelven 401 sin secreto y 200 con `Bearer`; un test lee `vercel.json` y comprueba que las horas del cron de publicar, pasadas a ART, son exactamente `AJUSTES_POR_DEFECTO.horarios`.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** PASS + `pnpm --filter fotoffice typecheck` limpio.
- [ ] **Step 5:** Commit `Historias: preparación diaria y crons`.

### Task 11: Panel «Comunicación → Historias» y caja en la galería

**Files:** Create `app/(shell)/comunicacion/historias/page.tsx`, `actions.ts`, `cola.tsx`, `components/galerias/historias-galeria.tsx`; Modify `components/galerias/configuracion-galeria` (agregar la caja) y el menú de Comunicación.

**Interfaces:**
- Consumes: `requireCommunicationsViewer` / `requireCommunicationsManager` (`lib/placas/access.ts`), `requireGalerias` / `puedeGestionarGalerias`, Tasks 3, 8, 9, 10.
- Acciones del servidor: `conectarCuentas()`, `cambiarPublicar(encendido: boolean)`, `guardarAjustesHistorias(form)`, `sacarHistoria(id)` (estado `SACADA`, request `CANCELLED`), `rehacerHistoria(id)` (nuevas fotos/plantilla, misma hora), `publicarYa(id)` (`publicarUna(id, { forzar: true })` sin cambiar `scheduleAt` si falla), `guardarHistoriasGaleria(galeriaId, { historiasActivas, tipoEvento, nombreHistoria })`, `guardarProveedores(galeriaId, filas)` (todas pasan a `MANUAL`), `releerCuestionario(galeriaId)`.
- Pantalla: estado de las dos cuentas con botón «Conectar»; interruptor «Publicar» (texto: «Apagado: se preparan las historias pero no salen»); cola de 7 días en dos columnas (una por cuenta) con miniatura (URL firmada), evento, hora, etiquetas y botones SACAR / REHACER / PUBLICAR YA; historial con enlace; ajustes. Estilo de Daniel: botones rectangulares de borde fino, mayúsculas espaciadas, blanco y negro, tilde verde; nada de píldoras ni naranja.
- Caja en la galería: interruptor «Usar en historias», tipo de evento (lista), «Nombre en la historia» (vacío = automático, se muestra el automático como ayuda), tabla de proveedores (rubro, nombre, @cuenta) con «Releer del cuestionario».
- [ ] **Step 1:** Implementar las acciones con permisos (MANAGE para cambiar, VIEW para ver).
- [ ] **Step 2:** Implementar las pantallas.
- [ ] **Step 3:** `pnpm --filter fotoffice typecheck` y `pnpm --filter fotoffice test` → limpios.
- [ ] **Step 4:** Verificar en el navegador con el servidor local (`preview_start`) contra la base: abrir la galería «XV Jazmin», cargar un proveedor, ver la cola.
- [ ] **Step 5:** Commit `Historias: panel y caja en la galería`.

### Task 12: Puesta en marcha con el interruptor apagado

- [ ] **Step 1:** Daniel (en Meta Business Suite, con Claude acompañando): confirmar en qué negocio están las páginas «DNX Estudio» y «DNX Fotografía», asignarlas con Instagram a un usuario del sistema junto con una app con permiso de publicación (probar primero con «CLF Publicador»), generar el token sin vencimiento. Daniel aprueba lo que pida permisos o aceptar términos.
- [ ] **Step 2:** Cargar en Vercel `fotoffice-dnxsuite`: `FOTOFFICE_INSTAGRAM_SYSTEM_TOKEN`, `DNX_SOCIAL_VAULT_MASTER_KEY` (el mismo de CLF), `DNX_SOCIAL_PUBLISHER_LIVE=true`. Crear la fila de `FotofficeHistoriasAjustes` para DNX Estudio con `publicar=false`.
- [ ] **Step 3:** PR, CI verde, fusionar; desplegar sólo FOTOFFICE. Correr el cron de preparar a mano y revisar la cola de una semana en producción.
- [ ] **Step 4:** Daniel revisa la cola; con su visto bueno, «Publicar» en encendido. Verificar la primera historia real en cada cuenta (etiquetas y vista).

---

## Cambios del 08/12 (Daniel vio la hoja de collages) — se ejecutan ANTES de las Tasks 10 y 11

Spec: sección 11 del diseño. Orden de ejecución: 13 → 14 → 15 → 16 → 17 → 10 → 11 → 12. Las Tasks 10 y 11
de arriba se ejecutan con los agregados indicados en «Agregados a la Task 10/11».

### Task 13: Nombre del evento en lugar de frase

**Files:** Modify `lib/historias/tipo-evento.ts`, `tipo-evento.test.ts`; Delete `lib/historias/frases.ts` (y sus tests).

**Interfaces:**
- Produces:
  ```ts
  export function nombreDelEvento(nombreGaleria: string, tipo: TipoEvento): string | null;
  // XV → "XV Jazmin" / "XV Catu y Rochi"; BODA → "Boda de Sofía y Franco"; CUMPLE → "Cumple Juan";
  // BAUTISMO → "Bautismo Gianni" o "Comunión Eloy" (según la palabra de la galería); SESION → "Sesión Guillermina";
  // OTRO → el nombre de pila si lo hay ("Rosa"), si no null. Sin nombre → "XV", "Boda", etc. NO: null para no mostrar sólo la palabra.
  export function nombresDePila(nombreGaleria: string, tipo: TipoEvento): string | null; // "Jazmin", "Sofía y Franco" (lo que hoy devuelve nombreParaHistoria sin "XV de")
  ```
- Se mantiene toda la protección de apellidos actual (los 94 nombres reales siguen sin apellidos). `nombreParaHistoria` y `fraseDelDia` se eliminan; nadie más los usa todavía.
- [ ] **Step 1: Tests:** «XV Jazmin» → "XV Jazmin"; «Fiesta XV de Orne» → "XV Orne"; «Sofía y Franco» → "Boda de Sofía y Franco"; «Boda Agos & Yamil» → "Boda de Agos y Yamil"; «Cumple 40 Años Juan Palma» → "Cumple Juan"; «Comunión Eloy» → "Comunión Eloy"; «Fotos de Rosa María Gaibazzi» → "Rosa"; «Casamiento Pérez» → null; «Fiesta XV» → null. Recorrer `nombres.txt` del controlador (ruta en el brief) y que ninguno muestre apellido.
- [ ] **Step 2–4:** FAIL → implementar → PASS. **Step 5:** Commit `Historias: el nombre del evento reemplaza a las frases`.

### Task 14: Plantillas sobrias sin cortar cabezas

**Files:** Rewrite `lib/historias/collages/plantillas.ts`, `plantillas.test.ts`, `collages/recursos.ts`; Modify `lib/historias/render.ts` (recorte).

**Interfaces:** mismas exportaciones que la Task 6, con estos cambios:
- `PlantillaHistoria` agrega `uso: "EVENTO" | "DEDICATORIA"`; el contrato pierde `frase` y queda `foto1..foto4`, `nombre`, `logo` (DEDICATORIA: `foto1`, `titulo` («Felices 16»), `nombre`, `logo`).
- `fotos: 1|2|3|4`; cada hueco declara `aspecto: "VERTICAL" | "HORIZONTAL"` y su caja tiene proporción **2:3 o 3:2 exacta** (±1 %).
- `elegirPlantilla` sólo considera `uso: "EVENTO"`; nueva `elegirPlantillaDedicatoria(semilla)`.
- Render: con proporción igual no hay recorte; si la foto no es 2:3/3:2 exacta, `fit: "cover"` con `position: "north"` para verticales y `"centre"` para horizontales (nunca cortar arriba en una vertical).
- Estilo (spec 11.1): fondos lisos blanco/negro/gris oscuro/crema, una tipografía recta, sin cursivas doradas, sin círculos/óvalos, sin neón, sin degradados de color, sin la palabra «princesa» ni frases. ≥ 12 plantillas EVENTO y ≥ 3 DEDICATORIA.
- [ ] **Step 1: Tests:** ≥ 12 EVENTO y ≥ 3 DEDICATORIA; cada hueco con proporción 2:3 o 3:2 (±1 %); ningún nodo de texto contiene «princesa»; ninguna forma elíptica/círculo; zona segura igual que antes; `elegirPlantilla` sigue sin repetir las 2 últimas.
- [ ] **Step 2–4:** FAIL → implementar → PASS.
- [ ] **Step 5:** Hoja de muestra nueva (fuera del repo, como la Task 6), cada collage con fotos de **una sola carpeta** de muestra y su nombre real de ejemplo; el controlador se la muestra a Daniel.
- [ ] **Step 6:** Commit `Historias: plantillas sobrias sin cortar cabezas`.

### Task 15: Columnas para fechas, protagonistas y dedicatorias

**Files:** Modify `packages/db/prisma/schema.prisma`; Create `packages/db/prisma/migrations/20270318090000_fotoffice_historias_dedicatorias/migration.sql`.
- `FotofficeGaleria`: `fechaEvento DateTime? @db.Date`, `pasoMedianoche Boolean?`, `fechaFestejo DateTime? @db.Date`, `fechasRevisar Boolean @default(false)`, `fechasLeidasEn DateTime?`, `protagonistas String[] @default([])`.
- `FotofficeHistoria`: `motivo String @default("EVENTO")` (CHECK `EVENTO|ANIVERSARIO|CUMPLE`); el único pasa de `[galeriaId, ordinal]` a `[galeriaId, motivo, ordinal]` (en dedicatorias `ordinal` = año calendario).
- [ ] Steps: schema → SQL → `prisma validate/generate` → (controlador aplica en Neon) → Commit `Historias: fechas reales, protagonistas y dedicatorias (tablas)`.
- Ajuste en `plan.ts`: `planificar` sólo considera existentes con `motivo = "EVENTO"` para ordinales, pero **todas** (incluidas dedicatorias) para cupo y lugares ocupados; `HistoriaExistente` suma `motivo`.

### Task 16: Leer la fecha real de las fotos (EXIF)

**Files:** Create `lib/historias/fechas.ts`, `fechas.test.ts`, `lib/historias/fechas-servidor.ts`.
- Produces:
  ```ts
  export type Toma = { fecha: string /* YYYY-MM-DD */; hora: number /* 0-23 */ };
  export function tomaDesdeExif(texto: string | undefined): Toma | null; // "2025:03:08 23:41:02" → {fecha:"2025-03-08", hora:23}
  export function calcularFechas(tomas: Toma[], tipo: "XV" | "BODA", anioGaleria: number | null):
    { fechaEvento: string; pasoMedianoche: boolean; fechaFestejo: string; revisar: boolean } | null;
  export function esFiesta(nombreGaleria: string, tipo: TipoEvento): boolean; // XV/BODA sin sesión|pre|previa|book
  // fechas-servidor.ts
  export async function leerFechasDeGaleria(galeriaId: string): Promise<"OK" | "REVISAR" | "SIN_DATOS">;
  ```
- Reglas: `fechaEvento` = día más frecuente entre las tomas con hora ≥ 7; `pasoMedianoche` = hay tomas del día siguiente con hora < 7; `fechaFestejo` = BODA → `fechaEvento`; XV → `fechaEvento + 1` si `pasoMedianoche`, si no `fechaEvento`. `revisar` si las tomas abarcan más de 2 días o el año difiere del de `eventDate` del proyecto en más de 1. Leer el texto EXIF (`DateTimeOriginal`) **sin** convertir zona (exifr con `reviveValues: false`). Muestra: las 3 primeras y las 5 últimas fotos `LISTA`/`FOTO` por `order`; `GetObject` con `Range: "bytes=0-262143"` sobre `originalKey` en el R2 privado.
- [ ] **Step 1: Tests** de `tomaDesdeExif` y `calcularFechas`: XV con fotos 21–23 h del 08/03 y 00–02 h del 09/03 → festejo 09/03; XV de día (14–19 h) → mismo día; BODA que pasa medianoche → festejo = día de la boda; tomas en 4 días distintos → revisar.
- [ ] **Step 2–4:** FAIL → implementar → PASS. **Step 5:** Commit `Historias: fecha real del evento desde las fotos`.

### Task 17: Dedicatorias (aniversarios y cumpleaños)

**Files:** Create `lib/historias/dedicatorias.ts`, `dedicatorias.test.ts`.
- Produces:
  ```ts
  export type GaleriaFestejo = { id: string; tipo: "XV" | "BODA"; fechaEvento: string; fechaFestejo: string; nombres: string | null; revisar: boolean; historiasActivas: boolean };
  export function dedicatoriasEntre(gs: GaleriaFestejo[], desde: string, hasta: string /* YYYY-MM-DD ART */):
    { galeriaId: string; motivo: "ANIVERSARIO" | "CUMPLE"; anio: number; fecha: string; titulo: string; texto: string | null }[];
  export function tituloDedicatoria(tipo: "XV" | "BODA", aniosDesdeEvento: number): string;
  ```
- Reglas: una por galería por año, en el mes/día de `fechaFestejo` (29/02 → 28/02 en años no bisiestos), sólo años posteriores al del evento; XV: edad = 15 + años; «Felices N» si N ≤ 20, «Feliz cumple» si > 20; BODA: «Feliz aniversario». `texto` = `nombres` (de `nombresDePila`, Task 13). Excluye `revisar` y `historiasActivas=false`.
- Integración (va en la Task 10): `prepararHistorias` crea las dedicatorias de los próximos 7 días con `cuenta: "FOTOGRAFIA"`, `motivo`, `ordinal: anio`, `scheduleAt: instanteART(fecha, "00:00")`, etiquetas = `@dnxestudio` + `protagonistas`; una foto (la mejor vertical) y plantilla DEDICATORIA.
- [ ] **Step 1: Tests:** XV del 08/03/2025 que pasó medianoche → 09/03/2026 «Felices 16», 09/03/2031 «Felices 21»→ «Feliz cumple»; BODA 2023 → aniversario cada año; nada el mismo año del evento; 29/02.
- [ ] **Step 2–4:** FAIL → implementar → PASS. **Step 5:** Commit `Historias: aniversarios y cumpleaños`.

### Agregados a la Task 10 (preparación y crons)

- `prepararHistorias` además: (a) `leerFechasDeGaleria` para hasta 15 galerías de fiesta sin `fechasLeidasEn` por corrida; (b) sincroniza `protagonistas` desde el cuestionario (`instagram`, `novia_instagram`, `novio_instagram`) sin pisar los cargados a mano; (c) crea las dedicatorias (Task 17); (d) etiquetas de las historias comunes = otra cuenta DNX + protagonistas + proveedores (máx. 20); (e) pasa a `elegirFotos` las medidas de las fotos ya usadas de la galería (pendiente de la Task 5); (f) historias `PROGRAMADA` con `scheduleAt` vencido hace más de 12 h (interruptor apagado) se reprograman al próximo lugar libre en vez de salir todas juntas.
- `vercel.json`: el cron de publicar suma `0 3 * * *` (00:00 ART) para las dedicatorias; el test de horarios lo contempla.
- Texto de la pieza: `nombreHistoria` (si está) o `nombreDelEvento` (Task 13); sin frase.

### Agregados a la Task 11 (panel)

- Caja de la galería: campo «Protagonistas» (cuentas de Instagram), fecha del festejo (editable; muestra si salió de las fotos o se cargó a mano, y el aviso «revisar»).
- Panel: pestaña «Aniversarios y cumpleaños» con la lista de todas las galerías de fiesta: evento, fecha, cuántos años cumple/celebra la próxima vez, protagonistas, estado (OK / revisar / sin fecha), ordenada por la próxima fecha.

---

## Etapa 2 (plan aparte, después de que la 1 salga bien)

Videos: job de Cloud Run `dnx-historias` en `dnx-video-worker` (molde `apps/compramelafoto-workers/video`), banco de música y efectos en R2 privado con índice, recetas de video, rama `video_url` en `providers/instagram/instagram-publish.ts` (hoy STORY es sólo imagen), mezcla 2 collages + 1 video vía `formatoDe`, y tandas chicas de música nueva con ElevenLabs a pedido de Daniel.
