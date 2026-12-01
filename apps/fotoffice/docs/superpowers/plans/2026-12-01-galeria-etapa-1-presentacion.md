# Galería · Etapa 1: Presentación — Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que la galería pública del cliente se vea como un producto de primera línea:
- 4 portadas, 3 grillas y secciones;
- foto de portada con punto de foco;
- tema claro u oscuro;
- presentación de diapositivas con música;
- todo elegible por galería, con valores predeterminados por estudio.

**Architecture:**
- Los datos nuevos van en columnas de `FotofficeGaleria` y `FotofficeGaleriaAjustes`, más una tabla de secciones.
- La lógica pura (validación, grilla justificada y foco) se aísla en `lib/galerias/` con tests.
- La página pública se sale del marco del sitio. Para eso se reescribe `/w/<slug>/galeria/<token>…` a una ruta interna `app/galeria-cliente/[workspaceSlug]/[token]/…`, con el mismo patrón que el formulario insertado, así que la dirección que ve el cliente no cambia.
- En el panel del estudio se suma una pestaña «Diseño».

**Tech Stack:** Next.js (versión del repo: leer `node_modules/next/dist/docs/` antes de tocar rutas, layouts o `proxy.ts`), Prisma, Postgres (Neon), R2 (S3), sharp, vitest 3 y Tailwind con las variables `--fo-*`.

**Spec:** `apps/fotoffice/docs/superpowers/specs/2026-12-01-galeria-de-pruebas-y-portal-del-cliente-design.md` (§6 y §7, Etapa 1)

## Global Constraints

- **Código:** se trabaja desde `origin/main`, en un worktree nuevo, nunca en el `main` local. Rama `feat/fotoffice-galeria-presentacion`.
- **Base de datos:** el SQL se aplica a mano en la base de FOTOFFICE (Neon `divine-hall-10689679`, rama `development` `br-old-rain-adwthzng`) **antes** de fusionar. Se registra con el checksum del archivo.
- **Textos:** todo texto visible va en español rioplatense y claro.
- **Botones:**
  - rectangulares (`border-radius: 0`), con borde de 1px;
  - texto en mayúsculas, de 10 a 11px, con `letter-spacing` de 0.18em;
  - dos variantes: «borde» (fondo transparente) y «lleno» (fondo `#1a1a1a`, texto blanco; en tema oscuro, invertido).
- **Colores:**
  - Prohibido el naranja, los botones-píldora y los colores de acento del sitio (`--wsite-primary`) dentro de la galería.
  - Paleta: `#1a1a1a`, `#ffffff`, grises (`#666`, `#888`, `#eee`) y el verde de «hecho», `#2e7d4f`.
- **Fuentes:**
  - Títulos: Cormorant Garamond, local, copiada de `apps/subilafoto/app/_fonts/`.
  - Textos: Geist, la que ya carga `app/layout.tsx`.
  - Nunca Google Fonts.
- **Sin dependencias nuevas.**
- **Enlaces:** los ya enviados (`/w/<slug>/galeria/<token>`, `/descargas`, `/imprimir`, dominio propio) siguen funcionando igual.
- **Valores de fábrica:**
  - Portada `TAPA` y grilla `JUSTIFICADA`.
  - Tipos de música: `audio/mpeg`, hasta 20 MB.
  - Presentación de diapositivas: 4 segundos por foto.
- **Verificación:** después de cada task, `pnpm --filter fotoffice test`. El typecheck lo corre el CI (en la Mac se queda sin memoria).

## Review Focus

1. **Galería sin portada elegida o con 0 fotos.** Debe mostrarse igual: la portada usa la primera foto LISTA; si no hay ninguna, va una portada sólo de texto. Test en la Task 9.
2. **Fotos sin medidas** (videos o filas viejas con `width`/`height` en null) en la grilla justificada: se reservan con proporción 3:2 y nunca rompen la fila. Test en la Task 3.
3. **Enlaces viejos, subrutas y dominio propio:** `/w/<slug>/galeria/<token>/descargas` e `/imprimir` deben abrir la misma pantalla que antes, sin el marco del sitio. Test en la Task 7.
4. **Tema oscuro (`NOCHE`):** la barra fija, el visor, los avisos y los botones deben quedar legibles. Ningún `bg-white` ni `text-neutral-900` fijo en `components/galeria-publica`. Test en la Task 8.
5. **Nombres largos y celular angosto (360px):** el título de la portada no se desborda (se parte en líneas y se achica con `clamp`) y `PARTIDA` pasa a foto arriba. Test en la Task 9.

---

### Task 1: Migración y schema de presentación

**Files:**
- Create: `packages/db/prisma/migrations/20270311090000_fotoffice_galeria_presentacion/migration.sql`
- Create: `packages/db/docs/MIGRACION-GALERIA-PRESENTACION.md`
- Modify: `packages/db/prisma/schema.prisma` (modelos `FotofficeGaleria`, `FotofficeGaleriaFoto`, `FotofficeGaleriaAjustes` y modelo nuevo)
- Modify: `apps/fotoffice/lib/circuitos/base-en-memoria.ts` (valores por omisión de las columnas nuevas)
- Test: `apps/fotoffice/lib/galerias/migracion-galerias-presentacion.test.ts`

**Interfaces:**
- Produces:
  - En `FotofficeGaleria`:
    - `coverStyle String @default("TAPA")`;
    - `gridStyle String @default("JUSTIFICADA")`;
    - `coverFocusX Float?` y `coverFocusY Float?`;
    - `coverUploadKey String?` (vista JPEG de una portada subida aparte);
    - `musicKey String?`;
    - `secciones FotofficeGaleriaSeccion[]`.
  - En `FotofficeGaleriaFoto`: `seccionId String?`, con relación `seccion`.
  - En `FotofficeGaleriaAjustes`: `defaultCoverStyle String @default("TAPA")` y `defaultGridStyle String @default("JUSTIFICADA")`.
  - Modelo nuevo `FotofficeGaleriaSeccion { id String @id @default(cuid()), workspaceId, galeriaId, name String, text String?, order Int @default(0), createdAt, updatedAt }`:
    - relaciones a `Workspace` y `FotofficeGaleria` con `onDelete: Cascade`;
    - `fotos FotofficeGaleriaFoto[]`;
    - índice `@@index([galeriaId, order])`.

- [ ] **Step 1: Write the failing test** `migracion-galerias-presentacion.test.ts`. Seguir el formato de `migracion-galerias-album.test.ts` (helpers `RAIZ`, `modelo(nombre)`).
  - Espera exactamente un `CREATE TABLE "FotofficeGaleriaSeccion"`.
  - Que sólo se toquen tablas `FotofficeGaleria*`.
  - Que no haya `DELETE FROM|UPDATE "|INSERT INTO|DROP TABLE|DROP COLUMN`.
  - Los textos exactos de las restricciones:
    - `ADD CONSTRAINT "FotofficeGaleria_coverStyle" CHECK ("coverStyle" IN ('TAPA', 'PARTIDA', 'MARCO', 'NOCHE'))`;
    - `ADD CONSTRAINT "FotofficeGaleria_gridStyle" CHECK ("gridStyle" IN ('CUADRADA', 'JUSTIFICADA', 'RELATO'))`;
    - `ADD CONSTRAINT "FotofficeGaleria_coverFocus" CHECK (("coverFocusX" IS NULL AND "coverFocusY" IS NULL) OR ("coverFocusX" >= 0 AND "coverFocusX" <= 1 AND "coverFocusY" >= 0 AND "coverFocusY" <= 1))`;
    - los mismos CHECK de estilo para `FotofficeGaleriaAjustes_defaultCoverStyle` y `FotofficeGaleriaAjustes_defaultGridStyle`;
    - `CHECK (char_length(btrim("name")) >= 1 AND char_length("name") <= 60)` en la sección;
    - `CHECK ("text" IS NULL OR char_length("text") <= 400)` en la sección.
  - La FK `FotofficeGaleriaFoto_seccionId_fkey` con `ON DELETE SET NULL`.
  - Que `schema.prisma` contenga los campos de **Produces**.
- [ ] **Step 2:** `cd apps/fotoffice && pnpm test -- lib/galerias/migracion-galerias-presentacion.test.ts`. Expected: FAIL (no existe el archivo).
- [ ] **Step 3:** Escribir `migration.sql`, con la cabecera de comentarios igual a las de la etapa 7: «No borra ni actualiza filas», «NO SE APLICA A NINGUNA BASE desde el código…». Actualizar `schema.prisma` y los valores por omisión en `base-en-memoria.ts` para `fotofficeGaleria`, `fotofficeGaleriaFoto` y `fotofficeGaleriaAjustes`.
- [ ] **Step 4:** Correr el test. Expected: PASS. Después `pnpm --filter @repo/db exec prisma validate` → «The schema … is valid».
- [ ] **Step 5:** Escribir `MIGRACION-GALERIA-PRESENTACION.md` con la estructura de `MIGRACION-ETAPA-7-GALERIA-C.md`: tabla con checksum de `shasum -a 256`, Aplicar, Comprobar (las 3 columnas nuevas de la galería, las 2 de ajustes, la tabla vacía y `SELECT count(*) FROM "FotofficeGaleria" WHERE "coverStyle" <> 'TAPA'` = 0), Funcionamiento, Prueba en producción y Deshacer.
- [ ] **Step 6: Commit**

```bash
git add packages/db apps/fotoffice/lib/galerias/migracion-galerias-presentacion.test.ts apps/fotoffice/lib/circuitos/base-en-memoria.ts
git commit -m "Galería: columnas y tabla de secciones para la presentación (SQL sin aplicar)"
```

### Task 2: Reglas puras de presentación

**Files:**
- Create: `apps/fotoffice/lib/galerias/presentacion.ts`
- Test: `apps/fotoffice/lib/galerias/presentacion.test.ts`

**Interfaces:**
- Produces:
  - `ESTILOS_PORTADA = ["TAPA","PARTIDA","MARCO","NOCHE"] as const` y `type EstiloPortada`.
  - `ESTILOS_GRILLA = ["CUADRADA","JUSTIFICADA","RELATO"] as const` y `type EstiloGrilla`.
  - `ETIQUETA_PORTADA: Record<EstiloPortada,string>` = `{TAPA:"Tapa de revista", PARTIDA:"Partida", MARCO:"Marco", NOCHE:"Noche"}`.
  - `ETIQUETA_GRILLA` = `{CUADRADA:"Cuadrada", JUSTIFICADA:"Justificada", RELATO:"Relato"}`.
  - `estiloPortadaDe(v: unknown): EstiloPortada` (lo desconocido se lee como `"TAPA"`).
  - `estiloGrillaDe(v: unknown): EstiloGrilla` (lo desconocido, `"JUSTIFICADA"`).
  - `temaDePortada(e: EstiloPortada): "claro" | "oscuro"` (sólo `NOCHE` es oscuro).
  - `type DatosPresentacion = { coverStyle: EstiloPortada; gridStyle: EstiloGrilla; foco: { x: number; y: number } | null }`.
  - `validarPresentacion(datos: unknown): { ok: true; valor: DatosPresentacion } | { ok: false; error: string }`.
  - `posicionDeFoco(foco: { x: number; y: number } | null): string`: devuelve el valor CSS `object-position`, `"50% 50%"` si es null y con dos decimales en porcentaje.
  - `MAX_NOMBRE_SECCION = 60` y `MAX_TEXTO_SECCION = 400`.

- [ ] **Step 1: Write the failing test**

```ts
expect(estiloPortadaDe("NOCHE")).toBe("NOCHE");
expect(estiloPortadaDe("otra")).toBe("TAPA");
expect(temaDePortada("NOCHE")).toBe("oscuro");
expect(temaDePortada("MARCO")).toBe("claro");
expect(posicionDeFoco(null)).toBe("50% 50%");
expect(posicionDeFoco({ x: 0.465, y: 0.38 })).toBe("46.5% 38%");
expect(validarPresentacion({ coverStyle: "MARCO", gridStyle: "RELATO", foco: null }))
  .toEqual({ ok: true, valor: { coverStyle: "MARCO", gridStyle: "RELATO", foco: null } });
expect(validarPresentacion({ coverStyle: "X", gridStyle: "RELATO", foco: null }).ok).toBe(false);
expect(validarPresentacion({ coverStyle: "TAPA", gridStyle: "CUADRADA", foco: { x: 1.2, y: 0 } }).ok).toBe(false);
expect(validarPresentacion({ coverStyle: "TAPA", gridStyle: "CUADRADA", foco: { x: 0, y: 1 } }).ok).toBe(true);
```

- [ ] **Step 2:** `pnpm test -- lib/galerias/presentacion.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implementar en `presentacion.ts`, como módulo puro sin base de datos. Mensajes de error: «Elegí una portada válida.», «Elegí una grilla válida.» y «El punto de foco no es válido.».
- [ ] **Step 4:** Correr. Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Galería: reglas de portada, grilla y punto de foco"`

### Task 3: Grilla justificada (cálculo puro)

**Files:**
- Create: `apps/fotoffice/lib/galerias/grilla-justificada.ts`
- Test: `apps/fotoffice/lib/galerias/grilla-justificada.test.ts`

**Interfaces:**
- Produces:
  - `type CeldaJustificada = { id: string; ancho: number; alto: number }`.
  - `filasJustificadas(fotos: readonly { id: string; width: number | null; height: number | null }[], anchoContenedor: number, altoObjetivo: number, separacion: number): CeldaJustificada[][]`.
  - `PROPORCION_DE_RESERVA = 1.5`.

Algoritmo:
1. Ir sumando fotos a la fila mientras `Σ(altoObjetivo·proporción) + separación·(n−1) < anchoContenedor`.
2. Al pasarse, escalar la fila para que ocupe exactamente el ancho.
3. La última fila no se estira y queda con `altoObjetivo`.
4. Para la proporción, usar `width/height`. Si es null, cero o no finita, usar `PROPORCION_DE_RESERVA`.

- [ ] **Step 1: Write the failing test**
  - Tres fotos 3:2 con contenedor 1000, alto 200 y separación 6 dan una sola fila sin estirar, con alto 200.
  - Cinco fotos 3:2 con contenedor 1000 dan una primera fila cuya `Σ ancho + 6·(n−1)` vale 1000 ± 1.
  - Una foto con `width: null` se trata como 1,5.
  - Para todas las filas menos la última, `round(Σanchos + separación·(n−1)) === anchoContenedor`.
  - Con `fotos = []` devuelve `[]`.
- [ ] **Step 2:** Correr. Expected: FAIL.
- [ ] **Step 3:** Implementar el algoritmo de arriba.
- [ ] **Step 4:** Correr. Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Galería: cálculo de la grilla justificada"`

### Task 4: Guardar la presentación y los valores predeterminados

**Files:**
- Create: `apps/fotoffice/lib/galerias/presentacion-servidor.ts`
- Modify: `apps/fotoffice/lib/galerias/ajustes.ts` (`AjustesGaleria` suma `defaultCoverStyle` y `defaultGridStyle`; `AJUSTES_GALERIA_DE_FABRICA` suma `"TAPA"` y `"JUSTIFICADA"`; los valida `guardarAjustesGaleria`)
- Modify: `apps/fotoffice/lib/galerias/galerias.ts` (`crearGaleria` copia los dos valores de los ajustes; `FichaGaleria` suma `coverStyle`, `gridStyle`, `coverFocusX`, `coverFocusY`, `coverUploadKey` y `musicKey`)
- Modify: `apps/fotoffice/app/actions/galerias.ts`
- Test: `apps/fotoffice/lib/galerias/presentacion-servidor.test.ts` y `apps/fotoffice/lib/galerias/ajustes.test.ts`

**Interfaces:**
- Consumes: `validarPresentacion` (Task 2) y el `ctx` de `contextoDeGalerias("configurar")`.
- Produces:
  - `guardarPresentacionGaleria(ctx, galeriaId: unknown, datos: unknown): Promise<ResultadoSimpleGaleria>`: exige `puedeGestionarGalerias`, filtra por `workspaceId`, hace `updateMany` dentro de `$transaction` y registra el evento `"GALERIA_DISENO_EDITADO"`.
  - `guardarPresentacionGaleriaAction(galeriaId: string, datos: unknown)`, siguiendo el patrón de `guardarVentaGaleriaAction`.

- [ ] **Step 1: Write the failing tests** con `crearBaseEnMemoria`, como en `ajustes.test.ts`:
  - Guardar `{coverStyle:"NOCHE", gridStyle:"CUADRADA", foco:{x:0.2,y:0.8}}` deja esas columnas (`coverFocusX` 0.2 y `coverFocusY` 0.8) y un evento `GALERIA_DISENO_EDITADO`.
  - Con una galería de otro workspace devuelve `{ok:false}` y no cambia nada.
  - `crearGaleria` con ajustes `defaultCoverStyle:"MARCO"` crea la galería con `coverStyle "MARCO"`.
  - `guardarAjustesGaleria` con `defaultGridStyle:"X"` devuelve error.
- [ ] **Step 2:** Correr ambos. Expected: FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** Correr. Expected: PASS. Correr también `pnpm --filter fotoffice test` completo y verificar que nada más se rompió.
- [ ] **Step 5: Commit** `git commit -m "Galería: guardar portada, grilla y foco por galería y por estudio"`

### Task 5: Secciones

**Files:**
- Create: `apps/fotoffice/lib/galerias/secciones.ts`
- Modify: `apps/fotoffice/app/actions/galerias.ts`
- Test: `apps/fotoffice/lib/galerias/secciones.test.ts`

**Interfaces:**
- Produces (todas exigen `puedeGestionarGalerias` y filtran por `workspaceId`; las que escriben registran un evento `GALERIA_SECCIONES_EDITADAS`):
  - `type SeccionGaleria = { id: string; nombre: string; texto: string | null; orden: number }`.
  - `listarSecciones(ctx, galeriaId: string): Promise<SeccionGaleria[]>`.
  - `crearSeccion(ctx, galeriaId: unknown, datos: unknown): Promise<{ ok: true; seccion: SeccionGaleria } | { ok: false; error: string }>`.
  - `editarSeccion(ctx, seccionId: unknown, datos: unknown)`.
  - `borrarSeccion(ctx, seccionId: unknown)`: las fotos quedan sin sección.
  - `ordenarSecciones(ctx, galeriaId: unknown, ids: unknown)`.
  - `asignarFotosASeccion(ctx, galeriaId: unknown, fotoIds: unknown, seccionId: unknown | null)`.
  - Las acciones correspondientes `*Action`.

- [ ] **Step 1: Write the failing test**
  - Crear «Ceremonia» y «Fiesta» devuelve `orden` 0 y 1.
  - Un nombre vacío o de 61 caracteres da el error «El nombre de la sección tiene que tener entre 1 y 60 letras.».
  - `asignarFotosASeccion` con una foto de otra galería devuelve `{ok:false}`.
  - Borrar una sección deja sus fotos con `seccionId: null`.
  - `ordenarSecciones` con ids que no son exactamente los de la galería devuelve `{ok:false}`.
- [ ] **Step 2:** Correr. Expected: FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** Correr. Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Galería: secciones dentro de la galería"`

### Task 6: Portada subida aparte y música

**Files:**
- Modify: `apps/fotoffice/lib/galerias/claves.ts`:
  - nuevas claves `galerias/<ws>/<gal>/portada/<id>.jpg` y `galerias/<ws>/<gal>/musica/<id>.mp3`;
  - `analizarClave` devuelve `tipo: "portada" | "musica"`;
  - `esClaveDeGaleria` las acepta.
- Modify: `apps/fotoffice/lib/galerias/almacen.ts` (`urlDeLecturaFoto` acepta `portada`; nueva `urlDeLecturaMusica(clave): Promise<string>`, 1 h, inline, `audio/mpeg`)
- Modify: `apps/fotoffice/lib/galerias/constantes.ts`: `TIPOS_MUSICA_PERMITIDOS = ["audio/mpeg"]` y `MAX_BYTES_MUSICA = 20 * 1024 * 1024`.
- Create: `apps/fotoffice/lib/galerias/portada-y-musica.ts`
- Create: `apps/fotoffice/app/api/galerias/[id]/portada/confirmar/route.ts` (`runtime nodejs`, `maxDuration 60`)
- Test: `apps/fotoffice/lib/galerias/claves.test.ts` y `apps/fotoffice/lib/galerias/portada-y-musica.test.ts`

**Interfaces:**
- Consumes: `generarVariantes` (`lib/galerias/procesar.ts`) y `urlDeSubidaFoto` (como modelo de PUT firmado).
- Produces:
  - `pedirSubidaPortada(ctx, galeriaId: unknown, archivo: { tipo: string; tamano: number }): Promise<{ ok: true; clave: string; url: string } | { ok: false; error: string }>`: sube a una clave temporal `…/portada/<id>-original`, sólo JPEG o PNG, hasta 50 MB.
  - `confirmarPortada(ctx, galeriaId: unknown, clave: unknown): Promise<ResultadoSimpleGaleria>`:
    - genera la vista con `generarVariantes`;
    - la guarda en `…/portada/<id>.jpg`;
    - borra la temporal;
    - pone `coverUploadKey` y deja `coverFotoId` en null;
    - borra la portada subida anterior, si había.
  - `quitarPortadaSubida(ctx, galeriaId: unknown)`.
  - `pedirSubidaMusica(ctx, galeriaId: unknown, archivo: { tipo: string; tamano: number })`.
  - `confirmarMusica(ctx, galeriaId: unknown, clave: unknown)`.
  - `quitarMusica(ctx, galeriaId: unknown)`.
  - `establecerPortada` (existente) también limpia `coverUploadKey`, para que haya una sola portada a la vez.

- [ ] **Step 1: Write the failing tests**
  - `analizarClave("galerias/ws1/g1/portada/abc.jpg")?.tipo === "portada"`.
  - `analizarClave("galerias/ws1/g1/musica/abc.mp3")?.tipo === "musica"`.
  - `analizarClave("galerias/ws1/g1/portada/abc-original")?.tipo === "portada-original"`: la temporal de subida, que nunca se sirve al cliente.
  - `analizarClave("galerias/ws1/g1/musica/../x")` es null.
  - `pedirSubidaMusica` con `audio/wav` da el error «La música tiene que ser un MP3.».
  - Con 21 MB da «La música puede pesar hasta 20 MB.».
  - `establecerPortada` con una foto deja `coverUploadKey` en null.
- [ ] **Step 2:** Correr. Expected: FAIL.
- [ ] **Step 3:** Implementar. Las acciones del navegador siguen el flujo del uploader actual: PUT por XHR y después POST a confirmar.
- [ ] **Step 4:** Correr. Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Galería: portada subida aparte y música de la presentación"`

### Task 7: La galería pública sale del marco del sitio

**Files:**
- Move: `apps/fotoffice/app/w/[workspaceSlug]/galeria/[token]/**` → `apps/fotoffice/app/galeria-cliente/[workspaceSlug]/[token]/**` (incluye `page.tsx`, `acciones.ts`, `visitante.ts`, `not-found.tsx`, `descargas/**` e `imprimir/**`)
- Create: `apps/fotoffice/app/galeria-cliente/[workspaceSlug]/layout.tsx`: carga las fuentes locales (Task 8) y no usa `PublicSiteShell`.
- Create: `apps/fotoffice/lib/galerias/ruta-interna.ts`
- Modify: `apps/fotoffice/proxy.ts` (al lado de `rutaInternaInsertada`)
- Modify: `apps/fotoffice/lib/website/domain/routing.ts` (`decideCustomDomainRoute`)
- Modify: `apps/fotoffice/next.config.ts` (los encabezados `noReferrer` y `sinMarco` también para `/galeria-cliente/:path*`)
- Modify: los imports `@/app/w/[workspaceSlug]/galeria/[token]/acciones` en `components/galeria-publica/*` y los tests `pagina-publica.test.ts`, `acciones-publicas.test.ts`, `album-fuente.test.ts` y `componentes-cliente.test.ts`, que pasan a la ruta nueva.
- Test: `apps/fotoffice/lib/galerias/ruta-interna.test.ts` y `apps/fotoffice/lib/website/domain/routing.test.ts`

**Interfaces:**
- Produces: `rutaInternaGaleria(pathname: string): string | null`, que convierte `/w/<slug>/galeria/<token>[/<resto>]` en `/galeria-cliente/<slug>/<token>[/<resto>]`.
  - Valida `<slug>` y `<token>` con las mismas expresiones que `rutaInternaInsertada`.
  - Cualquier otra ruta devuelve null.

- [ ] **Step 1: Write the failing tests**
  - `rutaInternaGaleria("/w/dnx/galeria/AbC123")` → `"/galeria-cliente/dnx/AbC123"`.
  - `rutaInternaGaleria("/w/dnx/galeria/AbC123/descargas")` → `"/galeria-cliente/dnx/AbC123/descargas"`.
  - `rutaInternaGaleria("/w/dnx/galeria/AbC123/imprimir")` → `"/galeria-cliente/dnx/AbC123/imprimir"`.
  - `rutaInternaGaleria("/w/dnx/blog")` → `null`.
  - `rutaInternaGaleria("/w/dnx/galeria/../x")` → `null`.
  - En `routing.test.ts`: con dominio propio, `/galeria/AbC123` reescribe a `/galeria-cliente/<slug>/AbC123`.
- [ ] **Step 2:** Correr. Expected: FAIL.
- [ ] **Step 3:** Leer en `node_modules/next/dist/docs/` la guía de `proxy` y rewrites de esta versión. Mover los archivos con `git mv`, crear el layout, la función y el rewrite, y ajustar imports y tests.
- [ ] **Step 4:** `pnpm --filter fotoffice test`. Expected: PASS, incluidos `pagina-publica.test.ts` y `acciones-publicas.test.ts` con las rutas nuevas.
- [ ] **Step 5:** `pnpm --filter fotoffice dev` y abrir `http://localhost:<puerto>/w/<slug>/galeria/<token-inexistente>`. Expected: la página `not-found` de la galería, **sin** el encabezado ni el pie del sitio.
- [ ] **Step 6: Commit** `git commit -m "Galería: la página del cliente se muestra sin el marco del sitio"`

### Task 8: Tema, tipografía y botones de la galería

**Files:**
- Create: `apps/fotoffice/app/_fonts/cormorant-garamond-400.woff2`, `-500.woff2` y `-600.woff2`, copiados de `apps/subilafoto/app/_fonts/` (si falta el 500, usar 400 y 600).
- Create: `apps/fotoffice/components/galeria-publica/tema.ts`
- Modify: `apps/fotoffice/app/globals.css` (bloque `.fo-gal`)
- Modify: `apps/fotoffice/components/galeria-publica/*.tsx`: quitar los colores fijos y el `--fo-accent` que sale de `--wsite-primary`.
- Test: `apps/fotoffice/components/galeria-publica/tema.test.ts`

**Interfaces:**
- Produces:
  - `clasesTema(tema: "claro" | "oscuro"): string`: devuelve `"fo-gal fo-gal-claro"` o `"fo-gal fo-gal-oscuro"`.
  - Clases CSS:
    - variables: `--gal-bg`, `--gal-text`, `--gal-muted`, `--gal-line` y `--gal-hecho: #2e7d4f`;
    - `.fo-gal-btn` (borde), `.fo-gal-btn-lleno`, `.fo-gal-cap` (mayúsculas espaciadas) y `.fo-gal-titulo` (Cormorant, variable `--font-cormorant`).
  - En el layout de la Task 7 se carga `localFont` como `--font-cormorant`.

- [ ] **Step 1: Write the failing test** `tema.test.ts`. Lee con `readFileSync` todos los `components/galeria-publica/*.tsx` y verifica:
  - que no contienen `bg-white`, `text-neutral-9`, `bg-neutral-2`, `rounded-full` en botones (regex `fo-btn[^"]*rounded-full`), `--wsite-primary` ni los nombres de color `orange` o `amber`;
  - que `clasesTema("oscuro")` incluye `fo-gal-oscuro`;
  - que `globals.css` contiene `--gal-hecho: #2e7d4f` y que `.fo-gal-btn` tiene `border-radius: 0`.
- [ ] **Step 2:** Correr. Expected: FAIL.
- [ ] **Step 3:** Implementar el tema y reemplazar los colores en los componentes: el tilde de elegida usa `--gal-hecho` y los botones usan `.fo-gal-btn`.
- [ ] **Step 4:** Correr. Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Galería: tema claro y oscuro, letra clásica y botones finos"`

### Task 9: Las cuatro portadas

**Files:**
- Create: `apps/fotoffice/components/galeria-publica/portada.tsx`
- Create: `apps/fotoffice/lib/galerias/portada-vista.ts`
- Modify: `apps/fotoffice/lib/galerias/publico-tipos.ts` y `publico.ts` (`armarVistaGaleria`)
- Modify: `galeria-cliente.tsx` y `galeria-entrega.tsx`: reemplazan el `<img max-h-[55vh]>` por `<Portada>`.
- Test: `apps/fotoffice/lib/galerias/portada-vista.test.ts`

**Interfaces:**
- Consumes: `estiloPortadaDe` y `posicionDeFoco` (Task 2), y `urlDeLecturaFoto` (que acepta `portada` desde la Task 6).
- Produces:
  - `VistaGaleria.presentacion: { portada: EstiloPortada; grilla: EstiloGrilla; tema: "claro" | "oscuro"; foco: string; musicaUrl: string | null; fecha: string | null; cantidadFotos: number; secciones: { id: string; nombre: string; texto: string | null }[] }`.
  - `FotoPublica.seccionId: string | null`.
  - `elegirFuentePortada(g: { coverUploadKey: string | null; coverFotoId: string | null }, fotosListas: { id: string; viewKey: string | null; tipo: "FOTO" | "VIDEO" }[]): { tipo: "subida"; clave: string } | { tipo: "foto"; clave: string } | { tipo: "texto" }`. Orden:
    1. `coverUploadKey`;
    2. la vista de `coverFotoId`;
    3. la primera FOTO LISTA con vista;
    4. sólo texto.
  - `Portada({ estilo, imagenUrl, foco, nombreEstudio, logoUrl, titulo, subtitulo, fecha, cantidadFotos, cantidadSecciones, onEntrar, onPresentacion })`.

Cómo es cada portada (copia y forma, de las maquetas aprobadas):

| Portada | Composición |
|---|---|
| `TAPA` | Imagen a `100svh` con degradado inferior `rgba(0,0,0,.6)`. Abajo y al centro, `.fo-gal-cap` con «{estudio} · {fecha}», el título `.fo-gal-titulo` con `clamp(2.25rem, 7vw, 4.5rem)` y el botón «VER GALERÍA» con borde blanco. |
| `PARTIDA` | Dos columnas (1.15fr y 1fr) desde 768px; en pantallas más angostas, la imagen arriba (60svh). Texto: tipo/cap, título en cursiva, una línea de 30px, «{n} fotos · {s} secciones» y el botón «ENTRAR». |
| `MARCO` | Fondo blanco, cap con el estudio, la imagen al 58% del ancho (proporción 4:3), el título y la fecha en cap. |
| `NOCHE` | Fondo `#0d0d0f` con la imagen al 55% de opacidad. Estudio arriba a la izquierda y título abajo a la izquierda. Acciones «▶ PRESENTACIÓN» y «VER FOTOS →». |

«Entrar» o «Ver galería» hace scroll suave a la grilla.

- [ ] **Step 1: Write the failing test** para `elegirFuentePortada`:
  - Con `coverUploadKey` devuelve la subida aunque haya `coverFotoId`.
  - Sin ninguna de las dos, devuelve la primera FOTO con `viewKey` y saltea videos.
  - Con 0 fotos devuelve `{tipo:"texto"}`.
- [ ] **Step 2:** Correr. Expected: FAIL.
- [ ] **Step 3:** Implementar `portada-vista.ts`, extender `armarVistaGaleria` (la URL firmada de la portada y de la música, a 1 h) y crear `portada.tsx` con las cuatro variantes. El `object-position` sale de `posicionDeFoco`. El título usa `overflow-wrap:anywhere`.
- [ ] **Step 4:** Correr la suite completa. Expected: PASS.
- [ ] **Step 5:** `pnpm --filter fotoffice dev`, con una galería de prueba en la base local o con datos simulados, a 1280px y a 360px: las 4 portadas legibles y el título largo («Sofía Belén & Martín Alejandro · Casamiento en Estancia Santa Rosa») sin desbordarse.
- [ ] **Step 6: Commit** `git commit -m "Galería: cuatro estilos de portada con punto de foco"`

### Task 10: Las tres grillas y las pestañas de secciones

**Files:**
- Modify: `apps/fotoffice/components/galeria-publica/grilla.tsx`: nueva prop `estilo: EstiloGrilla`. `CUADRADA` mantiene el `grid` actual con `object-cover`. `JUSTIFICADA` usa `filasJustificadas` con un `ResizeObserver` sobre el contenedor, alto objetivo de 240px en la computadora (≥1024px) y 140px en el celular, y separación de 6.
- Create: `apps/fotoffice/components/galeria-publica/relato.tsx`. Cada sección arranca con un título `.fo-gal-titulo` de 28px y el texto en cursiva gris. Las fotos van en bloques que repiten este patrón: una grande de 2/3 con dos apiladas de 1/3, después una a todo el ancho. Arriba a la derecha, el botón «ELEGIR FOTOS» cambia la vista a `JUSTIFICADA` sin recargar.
- Create: `apps/fotoffice/components/galeria-publica/pestanas-secciones.tsx`: «TODAS · CEREMONIA · FIESTA…» en `.fo-gal-cap`; la activa en el color de texto, subrayada con 1px.
- Create: `apps/fotoffice/lib/galerias/filtro-secciones.ts`
- Modify: `galeria-cliente.tsx` y `galeria-entrega.tsx`. La entrega pasa a usar `Grilla`, conservando su `Celda` de video con ícono de play.
- Test: `apps/fotoffice/lib/galerias/filtro-secciones.test.ts`

**Interfaces:**
- Consumes: `filasJustificadas` (Task 3) y `VistaGaleria.presentacion` (Task 9).
- Produces:
  - `fotosDeSeccion(fotos: FotoPublica[], seccionId: string | null): FotoPublica[]`: con null devuelve todas, en el orden original.
  - `bloquesDeRelato(ids: string[]): ({ tipo: "trio"; ids: [string, string, string] } | { tipo: "ancha"; id: string } | { tipo: "resto"; ids: string[] })[]`.

- [ ] **Step 1: Write the failing test**
  - `fotosDeSeccion(f, null)` devuelve todas; con `"s1"` sólo las de esa sección.
  - `bloquesDeRelato(["a","b","c","d","e"])` → `[{tipo:"trio",ids:["a","b","c"]},{tipo:"ancha",id:"d"},{tipo:"resto",ids:["e"]}]`.
  - `bloquesDeRelato([])` → `[]`.
- [ ] **Step 2:** Correr. Expected: FAIL.
- [ ] **Step 3:** Implementar. Sin secciones, no se muestran pestañas. En `RELATO` las secciones son títulos y no pestañas.
- [ ] **Step 4:** Correr la suite. Expected: PASS.
- [ ] **Step 5:** Ver en `dev` las tres grillas a 1280px y 360px. La grilla justificada no deja huecos salvo en la última fila.
- [ ] **Step 6: Commit** `git commit -m "Galería: grillas cuadrada, justificada y relato, con secciones"`

### Task 11: Presentación de diapositivas con música

**Files:**
- Create: `apps/fotoffice/components/galeria-publica/presentacion.tsx`
- Create: `apps/fotoffice/lib/galerias/presentacion-diapositivas.ts`
- Modify: `galeria-cliente.tsx` y `galeria-entrega.tsx` (botón «▶ PRESENTACIÓN» en la barra superior; en `NOCHE`, también en la portada)
- Test: `apps/fotoffice/lib/galerias/presentacion-diapositivas.test.ts`

**Interfaces:**
- Consumes: `vistasAction` (máximo 12 por lote) y `VistaGaleria.presentacion.musicaUrl`.
- Produces:
  - `SEGUNDOS_POR_DIAPOSITIVA = 4`.
  - `siguienteIndice(actual: number, total: number): number`: vuelve a 0 al final.
  - `idsAPrecargar(actual: number, ids: string[], cuantas = 3): string[]`: las próximas, en forma circular, sin repetir y sin la actual.
  - `Presentacion({ fotos, slug, token, musicaUrl, onCerrar })`:
    - pantalla completa sobre negro, con transición de opacidad de 600ms;
    - pide las vistas por lote;
    - pausa con espacio o toque, cierra con Esc o ✕;
    - en el celular funciona igual;
    - la música arranca sólo con el toque de «▶ PRESENTACIÓN» (los navegadores bloquean la reproducción automática) y tiene un botón de silenciar;
    - los videos se saltean.

- [ ] **Step 1: Write the failing test**
  - `siguienteIndice(4,5) === 0` y `siguienteIndice(1,5) === 2`.
  - `idsAPrecargar(4, ["a","b","c","d","e"])` → `["a","b","c"]`.
  - `idsAPrecargar(0, ["a"])` → `[]`.
- [ ] **Step 2:** Correr. Expected: FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** Correr. Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Galería: presentación de diapositivas con música"`

### Task 12: Pestaña «Diseño» en el panel y valores predeterminados en Configuración

**Files:**
- Create: `apps/fotoffice/components/galerias/pestana-diseno.tsx` ("use client")
- Modify: `apps/fotoffice/app/(shell)/galerias/[id]/page.tsx`: `PESTANAS` suma `diseno` («Diseño») después de `fotos`; no aparece en galerías de álbum.
- Modify: `apps/fotoffice/components/galerias/pestana-fotos.tsx`: el botón «Portada» sigue igual; suma la elección de sección por foto, en lote, con la selección múltiple existente o una casilla por tarjeta.
- Modify: `apps/fotoffice/app/workspace/configuracion/galeria/ajustes-form.tsx` y `page.tsx`: dos selectores, «Portada predeterminada» y «Grilla predeterminada».
- Test: `apps/fotoffice/components/galerias/pestana-diseno.test.ts` (prueba de fuente, como `componentes-cliente.test.ts`: no importa `server-only` ni `@repo/db`)

**Interfaces:**
- Consumes: `guardarPresentacionGaleriaAction` (Task 4), las acciones de secciones (Task 5), las de portada y música (Task 6), `ETIQUETA_PORTADA`, `ETIQUETA_GRILLA` y `posicionDeFoco` (Task 2).
- Produces: `PestanaDiseno({ galeriaId, inicial: { coverStyle, gridStyle, foco, portadaUrl, musicaNombre }, fotos: { id, thumbUrl }[], secciones: SeccionGaleria[], puedeGestionar })`.

Contenido de la pestaña, de arriba hacia abajo:
1. **Portada:** 4 tarjetas con miniatura y nombre; se elige una.
2. **Grilla:** 3 tarjetas.
3. **Foto de portada:**
   - botones «ELEGIR DE LA GALERÍA» (abre las miniaturas) y «SUBIR OTRA»;
   - sobre la imagen, un toque marca el punto de foco (círculo blanco con sombra);
   - al lado, dos vistas previas en vivo, computadora 16:10 y celular 9:19.5, que usan `posicionDeFoco`.
4. **Secciones:** lista con nombre y texto, para agregar, renombrar, borrar y ordenar con flechas ↑↓.
5. **Música:** «SUBIR MP3» y el nombre del archivo con «Quitar».
6. Botón «GUARDAR» lleno. La portada, la música y las secciones se guardan al instante; la portada, la grilla y el foco, con «GUARDAR».

- [ ] **Step 1: Write the failing test** de fuente: que `pestana-diseno.tsx` tiene "use client", no importa `server-only`, `@repo/db` ni `@aws-sdk`, y contiene los textos «Portada», «Grilla», «Foto de portada», «Secciones» y «Música».
- [ ] **Step 2:** Correr. Expected: FAIL.
- [ ] **Step 3:** Implementar con las clases `fo-card`, `fo-label` y `fo-btn` del panel (el panel del estudio conserva su estilo propio).
- [ ] **Step 4:** Correr la suite. Expected: PASS.
- [ ] **Step 5:** En `dev`, con sesión del estudio: crear una galería, subir 10 fotos, recorrer la pestaña Diseño y comprobar que cada cambio se ve en `/w/<slug>/galeria/<token>`.
- [ ] **Step 6: Commit** `git commit -m "Galería: pestaña Diseño y valores predeterminados de portada y grilla"`

### Task 13: Publicación y prueba real

**Files:** ninguno nuevo.

- [ ] **Step 1:** `pnpm --filter fotoffice test`. Expected: todo en PASS. Hacer push de la rama y abrir el PR: título «Galería: presentación (portadas, grillas, secciones, presentación)» y descripción en español con el enlace al diseño y a `MIGRACION-GALERIA-PRESENTACION.md`. Esperar a que el CI pase (typecheck incluido).
- [ ] **Step 2:** Con el PR verde, aplicar `migration.sql` en la rama `development`, registrarla con su checksum y correr las consultas de «Comprobar» del doc. Expected: los resultados que dice el doc.
- [ ] **Step 3:** Fusionar recién después del Step 2. Esperar la publicación en Vercel (sólo el proyecto `fotoffice-dnxsuite`).
- [ ] **Step 4:** En producción, con DNX Estudio: crear una galería real, subir fotos y elegir cada portada y cada grilla. Abrir el enlace del cliente en computadora y en celular. Expected:
  - sin el marco del sitio;
  - las 4 portadas, las 3 grillas y las secciones;
  - la presentación de diapositivas con música funcionando;
  - un enlace viejo de prueba con `/descargas` abre bien.
- [ ] **Step 5:** Mandarle a Daniel capturas de las 4 portadas en celular y en computadora, y el enlace de la galería de prueba.
