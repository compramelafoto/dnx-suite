# Estación de grabación ordenada · Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que la estación de grabación (`/digitalizacion/grabar`) muestre sólo trabajos de
digitalización en un desplegable, tenga las pestañas «VHS» y «DVD y CD», y ponga la vista previa
junto a «● Grabar». Además, sumar «Guardar en carpeta o pendrive» para los videos terminados.

**Architecture:**
- Una función pura arma la lista del desplegable; el servidor sólo junta los datos.
- La estación se parte en piezas de pantalla:
  - el selector de trabajo, que comparten VHS y DVD;
  - las pestañas, que mantienen montadas las dos;
  - el diseño en dos columnas de la pestaña VHS.
  La lógica de grabar no se toca.
- El guardado elige una carpeta con `showDirectoryPicker({ mode: "readwrite" })`. Escribe cada MP4
  en streaming desde su URL firmada de descarga, la misma de «Descargar video».

**Tech Stack:** Next.js (App Router, server actions), React client components, Prisma, Vitest,
clases `fo-*`.

**Spec:** `docs/superpowers/specs/2026-12-11-fotoffice-estacion-grabacion-ordenada-design.md`

## Global Constraints

- Todo texto de pantalla en español rioplatense: «Elegí», «Buscá».
- Chrome o Edge de escritorio: la estación ya lo exige (`navegadorCompatible`).
- No se cambian la grabación, la subida, la conversión ni la entrega.
- Guardar no cuenta como descarga del cliente: se usa `urlDeVideo(ctx, id, "descargar")`, que no
  cuenta descargas.
- Todo se filtra por `workspaceId`. El selector y el guardado piden `digitalizacion` MANAGE; ver
  videos sólo pide VIEW, pero guardar es tarea del negocio.

## Review Focus

- **Dos videos con el mismo nombre de archivo** (dos DVD del mismo pedido sin número de cassette):
  el segundo no pisa al primero; se guarda como «… (2).mp4».
- **Un video falla a mitad de camino** (se corta la red): los demás se guardan igual, el archivo
  roto se aborta y al final se dice cuál faltó.
- **Trabajo con la cantidad de cassettes desconocida** (creado a mano): aparece en el desplegable
  mientras no tenga grabaciones completas.
- **Trabajo que llega con `?proyecto=` y ya está completo:** aparece igual, primero y elegido.
- **Pestaña DVD mientras sube un DVD:** volver a la pestaña VHS no corta la subida; Grabar sigue
  bloqueado (`dvdSubiendo`).

---

### Task 1: Lista del desplegable (pura + servidor + action)

**Files:**
- Create: `apps/fotoffice/lib/digitalizacion/selector-trabajos.ts`
- Test: `apps/fotoffice/lib/digitalizacion/selector-trabajos.test.ts`
- Modify: `apps/fotoffice/lib/digitalizacion/servidor/grabaciones.ts` (reemplaza `buscarTrabajos`)
- Modify: `apps/fotoffice/app/(shell)/digitalizacion/actions.ts` (`buscarTrabajosAction` devuelve la nueva forma)

**Interfaces:**
- Produces:
  - `type OpcionTrabajo = { id: string; numero: string; nombre: string; avance: string | null; pendiente: boolean }`
  - `opcionesDeTrabajos(filas: FilaTrabajo[], o: { soloPendientes: boolean }): OpcionTrabajo[]`,
    donde `FilaTrabajo = { id; numero; nombre; textos: (string|null)[]; cuenta: CuentaTrabajo; grabaciones: number; abierto: boolean }`
  - `buscarTrabajosAction(q: string)`, que devuelve `{ ok: true, trabajos: OpcionTrabajo[] }`.
    Con `q` vacío trae los pendientes (hasta 50); con texto busca entre todos los de
    digitalización (hasta 30).

- [ ] **Step 1: Tests de `opcionesDeTrabajos`:**
  - descarta los que no son de digitalización (`esTrabajoDeDigitalizacion` falso: «Ampliación 30x40»);
  - con `soloPendientes`:
    - deja «0 de 2 grabados» y «1 de 2 grabados»;
    - saca «2 de 2» y los de recorrido cerrado (`abierto: false`);
    - con cantidad desconocida, deja al que tiene 0 grabados y saca al que tiene 1;
  - `avance`:
    - esperados 2, grabados 1 → `"1 de 2 grabados"`;
    - desconocido con 3 grabados → `"3 grabados"`;
    - desconocido con 0 → `null`;
  - sin `soloPendientes`, los completos vuelven con `pendiente: false`.
- [ ] **Step 2:** Correr `./node_modules/.bin/vitest run --config vitest.config.ts lib/digitalizacion/selector-trabajos.test.ts` → FALLA (no existe).
- [ ] **Step 3: Implementar `opcionesDeTrabajos`.** Pendiente = `abierto` y, además:
  - con la cantidad conocida, `grabados < esperados`;
  - con la cantidad desconocida, `grabados === 0`.
- [ ] **Step 4:** El test pasa.
- [ ] **Step 5: Servidor `buscarTrabajos(ctx, q)`:**
  - `findMany` de `fotofficeProyecto` del negocio, del más nuevo al más viejo; `take` 200 sin
    texto y 30 con texto;
  - `select`: `number` más `selectCuentaTrabajo`;
  - con texto, se filtra por `number` o `name` contains (sin distinguir mayúsculas);
  - los recorridos se leen con `fotofficeJourney.findMany({ subjectType: "PROYECTO", subjectId in ids, closedAt: null })`
    y de ahí sale `abierto`;
  - se arman las filas con `cuentasDeTrabajos` y se pasan a `opcionesDeTrabajos`;
  - `soloPendientes = !texto`, y el resultado se corta en 50.
  Typecheck del archivo.
- [ ] **Step 6:** Commit «Mostrar sólo trabajos de digitalización al grabar».

### Task 2: Selector de trabajo compartido y pestañas

**Files:**
- Create: `apps/fotoffice/components/digitalizacion/selector-trabajo.tsx`
- Create: `apps/fotoffice/components/digitalizacion/pestanas-grabar.tsx`
- Modify: `apps/fotoffice/components/digitalizacion/estacion.tsx` (`conPreseleccion` pasa a usar `OpcionTrabajo`)
- Modify: `apps/fotoffice/components/digitalizacion/dvd.tsx`
- Modify: `apps/fotoffice/app/(shell)/digitalizacion/grabar/page.tsx`

**Interfaces:**
- Consumes: `buscarTrabajosAction`, `OpcionTrabajo`.
- Produces:
  - `<SelectorTrabajo valor={string|null} alElegir={(id)=>void} preseleccion={Preseleccion|null} deshabilitado={boolean} />`:
    - un `<select>` con las opciones «numero · nombre · avance», más «Elegí el trabajo…»;
    - debajo, «¿No está? Buscalo» con un campo de búsqueda que cambia las opciones;
    - con la búsqueda vacía vuelven las pendientes;
    - la preselección siempre queda primera;
    - al cargar, si hay una sola opción pendiente y nada elegido, no la elige sola.
  - `<PestanasGrabar vhs={ReactNode} dvd={ReactNode} inicial="VHS"|"DVD" />`:
    - las dos pestañas quedan montadas y la oculta lleva `hidden`;
    - `inicial` es DVD cuando se continúa un DVD.

- [ ] **Step 1:** Crear `SelectorTrabajo` y usarlo en la estación (paso «Trabajo») y en `DigitalizarDvd`
  en lugar de las listas `<ul>`.
- [ ] **Step 2:** `page.tsx` arma `<PestanasGrabar>` con la estación (sin el prop `dvd`) y `<DigitalizarDvd>`.
  En la pestaña DVD:
  - el título es «Digitalizar DVD»;
  - la ayuda dice «Para DVD de video (carpeta VIDEO_TS). Los CD con fotos o archivos se copian
    directo al pendrive.».
- [ ] **Step 3:** Typecheck y lint de los archivos tocados.
- [ ] **Step 4:** Commit «Separar DVD y CD en su pestaña con el mismo selector de trabajo».

### Task 3: Diseño en dos columnas de la pestaña VHS

**Files:**
- Modify: `apps/fotoffice/components/digitalizacion/estacion.tsx` (sólo el JSX que devuelve)

- [ ] **Step 1: Reordenar el JSX:**
  - Avisos arriba.
  - `grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]`.
  - **Columna izquierda**, primera en pantalla ancha y segunda en angosta (`order-2 lg:order-1`):
    - la vista previa (16:9, ancho completo de la columna) y el medidor de audio;
    - una barra `fo-card` con «● Grabar» grande, o «⏹ Detener» con el tiempo grabado (`mm:ss`
      desde el `segundos` de la sesión) y «Abrir ventanita»;
    - la lista «Para poder grabar falta:» al lado del botón, y los estados de terminar y cerrar.
  - **Columna derecha** (`order-1 lg:order-2`):
    - la tarjeta «1. Trabajo»: título, sin pedido, selector y cassette n.º;
    - la tarjeta «2. Equipo»: un `<details>` abierto cuando `!stream || !listaOk` o falta
      calibrar, y si no cerrado, con el resumen «✓ Listo · <etiqueta de la capturadora>»;
    - adentro de Equipo: la lista de chequeo, los selects, estirada, calibrar, calidad,
      `PanelMonitoreo` y `PanelApagado`.
- [ ] **Step 2:** Para mostrar el tiempo, guardar `segundos` también en un estado: hoy vive sólo
  en `sesion.current`. Se actualiza en `alMensaje`.
- [ ] **Step 3:** Typecheck, lint y una prueba visual en el navegador (pantalla ancha y angosta).
- [ ] **Step 4:** Commit «Poner la vista previa junto a Grabar y ordenar la estación».

### Task 4: Guardar en carpeta o pendrive

**Files:**
- Create: `apps/fotoffice/lib/digitalizacion/cliente/guardar-en-carpeta.ts`
- Test: `apps/fotoffice/lib/digitalizacion/cliente/guardar-en-carpeta.test.ts`
- Modify: `apps/fotoffice/lib/digitalizacion/cliente/apis-navegador.ts` (`elegirCarpetaParaGuardar()`)
- Modify: `apps/fotoffice/lib/digitalizacion/servidor/grabaciones.ts` (`videosParaGuardar`)
- Modify: `apps/fotoffice/app/(shell)/digitalizacion/actions.ts` (`videosParaGuardarAction`)
- Create: `apps/fotoffice/components/digitalizacion/guardar-en-carpeta.tsx`
- Modify: `apps/fotoffice/app/(shell)/digitalizacion/page.tsx`, `components/digitalizacion/desde-el-trabajo.tsx`, `components/digitalizacion/acciones-grabacion.tsx`

**Interfaces:**
- Produces:
  - `nombresSinRepetir(nombres: string[]): string[]`: «a.mp4», «a.mp4» → «a.mp4», «a (2).mp4».
  - `guardarVideosEnCarpeta(carpeta, videos: { id: string; nombre: string }[], urlDe: (id) => Promise<string>, alAvance: (a: { video: number; total: number; bytes: number; totalBytes: number | null }) => void): Promise<{ guardados: string[]; fallidos: { nombre: string; error: string }[] }>`
  - `videosParaGuardarAction(filtro: { pedidoId?: string; proyectoId?: string; grabacionId?: string })`,
    que devuelve `{ ok: true, videos: { id: string; nombre: string }[] }` con las grabaciones del
    negocio en estado COMPLETA, LISTA, `videoKey` y sin `videoBorradoAt`, ordenadas por cassette y
    fecha. El nombre sale de `nombreDeDescarga(ctx, g, "mp4")`.
  - `<GuardarEnCarpeta filtro={...} etiqueta="Guardar en carpeta o pendrive" />`

- [ ] **Step 1: Tests:**
  - `nombresSinRepetir`: los repetidos llevan (2) y (3), y los distintos quedan igual.
  - `guardarVideosEnCarpeta`, con una carpeta falsa que guarda lo escrito y un `fetch` falso:
    - escribe los dos videos con su nombre;
    - si el segundo responde 500, el primero queda guardado, el segundo aparece en `fallidos` y su
      escritor se aborta.
- [ ] **Step 2:** Correr los tests → FALLAN.
- [ ] **Step 3: Implementar.** Por cada video:
  - `carpeta.getFileHandle(nombre, { create: true })`, después `createWritable()` y
    `fetch(url).body.pipeTo(escritor)`;
  - el avance se cuenta con un `TransformStream` que suma bytes, sobre el total de
    `content-length`;
  - si algo falla, `abort()` y se sigue con el próximo.
- [ ] **Step 4:** Tests pasan.
- [ ] **Step 5: Servidor, action y componente.** El componente:
  - pide la carpeta primero, dentro del clic;
  - después pide los videos y, por cada uno, `urlDeVideoAction(id, "descargar")`;
  - muestra «Guardando 2 de 3 · 45 %» y al final «Listo: 3 videos guardados en <carpeta>.», o
    «Faltó: <nombre> (<error>)».
- [ ] **Step 6: Ubicación del botón:**
  - en «Entregas por pedido» (`filtro={{ pedidoId }}`) cuando `r.videos > 0`;
  - en `DigitalizacionDelTrabajo` (`proyectoId`) si hay algún video listo;
  - en `AccionesGrabacion` junto a «Descargar video» (`grabacionId`), sólo con `puedeGrabar`.
- [ ] **Step 7:** Typecheck, lint y commit «Guardar los videos terminados en una carpeta o pendrive».

### Task 5: Verificación

- [ ] Correr las pruebas de `lib/digitalizacion` y el typecheck de la app (ver memoria: el
  typecheck puede morir por memoria y devolver éxito, así que hay que revisar la salida).
- [ ] Probar en el navegador local la estación (las dos pestañas, ancha y angosta) y el botón
  Guardar con una carpeta de prueba.
- [ ] Revisión de toda la rama y PR.
