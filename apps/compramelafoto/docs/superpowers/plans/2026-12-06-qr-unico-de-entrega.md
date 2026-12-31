# QR único de entrega — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Una sola página de QR (`/e/[codigo]`) y una sola etiqueta para todos los sobres de CLF (escolar, canje, pedido común), donde lo que se ve y se puede hacer depende de quién tiene la sesión.

**Architecture:** Un resolvedor (`lib/entrega-qr/resolver.ts`) convierte cualquiera de los tres códigos existentes en un `PedidoDelSobre`. Un módulo puro (`lib/entrega-qr/reglas.ts`) decide actor, vista y acciones. La página, la API (`/api/e/[codigo]`) y la ruta de fotos usan sólo esos dos. Las rutas viejas redirigen. Un generador único de etiquetas (`lib/entrega-qr/etiquetas.ts`) reemplaza a los tres actuales. Tabla nueva `EntregaEvento` para historial y «En poder de la escuela».

**Tech Stack:** Next.js (app router de este repo: leer `node_modules/next/dist/docs/` ante dudas), Prisma (`packages/db`), pdf-lib + qrcode, pruebas con `node:test` vía `tsx --test`.

**Spec:** `apps/compramelafoto/docs/superpowers/specs/2026-12-06-qr-unico-de-entrega-design.md`

**Rama / worktree:** `feat/clf-qr-unico-de-entrega` en `.claude/worktrees/qr-unico`. Todas las rutas de este plan son relativas a `apps/compramelafoto/` salvo que digan otra cosa.

## Global Constraints

- Textos de pantalla en español; hora en ART (`America/Argentina/Buenos_Aires`).
- Sin sesión: sólo estado, nombre del fotógrafo y nombre abreviado («Juan P.»); nunca fotos, curso, escuela, número de pedido. Botón «Iniciar sesión» que vuelve al QR (`/login?next=/e/<codigo>`; verificar el parámetro real que usa `app/login`).
- Nunca correo, teléfono ni total en etiquetas ni vistas (salvo que el actor sea el fotógrafo/admin y ya lo vea hoy en su panel: tampoco se agrega acá).
- Fotos siempre con marca de agua.
- Nada se marca al abrir un enlace sin sesión. Lo único que se marca al abrir es «En poder de la escuela», y sólo con sesión de admin de la escuela, en el `GET` de la API.
- Nombre de la acción del fotógrafo: «Listo para entregar». En pedidos comunes con retiro en el laboratorio el estado para el cliente sigue siendo «Listo para retirar».
- «Listo para entregar» del laboratorio en un sobre escolar **no le avisa a la familia**.
- La familia nunca descarga el librito ni nada armado con plantilla; sí los ítems `DIGITAL` de su `Order`.
- Los QR ya impresos (`/escolar/entrega/<x>`, `/pedido/entrega/<x>`) siguen abriendo (redirección 308).
- Migración de base: SQL a mano, se aplica y se registra con checksum (ver memoria `project_fotoffice_migraciones_a_mano_y_resolve` / reglas CLF). Probar SQL con parámetros.
- Antes de fusionar: `next build` real de CLF (el CI no compila) y recorrido en navegador local por cada actor.

## Review Focus

1. **Correo con mayúsculas o sin verificar**: `Juan@X.com` con sesión de `juan@x.com` verificado es el cliente; con correo sin verificar es «sin sesión». → prueba en Task 2.
2. **Admin de la escuela de OTRA escuela, o con `SchoolOrganizer` `DISABLED`**: es «sin sesión», no ve nada ni registra evento. → prueba en Task 2.
3. **Escanear dos veces «En poder de la escuela»**: el evento se registra una sola vez y no vuelve a mover el pedido. → prueba en Task 4 (`registrarEnEscuela` idempotente).
4. **Pedido escolar con diseño sin aprobar escaneado por la escuela**: se registra el evento, el pedido NO se mueve. → prueba en Task 2 (`efectoDeAbrir`).
5. **Código adulterado / de otro tipo / pedido sin lote vivo**: la página dice «Este código no es válido.» y la ruta de fotos da 404 sin filtrar si existe. → prueba en Task 3.

---

### Task 1: Traer el PR 1213 a la rama

**Files:** los 20 del PR 1213 (`git show --stat bbd07774`). Conflictos esperados: `app/api/fotografo/escolar/lotes/zip/route.ts`, `app/lab/lote/[token]/PuertaDelLote.tsx`, `lib/design-v2/copias-en-produccion.ts`.

- [ ] **Step 1:** `git fetch origin feat/clf-etiquetas-al-laboratorio && git cherry-pick bbd07774`
- [ ] **Step 2:** Resolver los tres conflictos conservando lo de main y sumando lo del PR (SOBRES.pdf, `000 - ETIQUETAS.pdf`, botón del lab, «Compró: <nombre>»).
- [ ] **Step 3:** Correr `npm run test:lotes-impresion` y las pruebas que suma el PR: `../../packages/payments/node_modules/.bin/tsx --tsconfig ./tsconfig.json --test lib/design-v2/etiquetas-con-qr.test.ts lib/print-batches/entrega-del-pedido.test.ts`. Esperado: todo PASS.
- [ ] **Step 4:** `git cherry-pick --continue` (mensaje original). No cerrar el PR 1213 todavía: se cierra en la Task 10.

### Task 2: Reglas puras (actor, vista, acciones, efecto de abrir)

**Files:**
- Create: `lib/entrega-qr/reglas.ts`, `lib/entrega-qr/reglas.test.ts`
- Modify: `package.json` (script nuevo `test:entrega-qr` con todos los `lib/entrega-qr/*.test.ts`)

**Interfaces — Produces:**
```ts
export type TipoDePedido = "COMUN" | "ESCOLAR_TIENDA" | "ESCOLAR_CANJE";
export type Actor = "ADMIN" | "FOTOGRAFO" | "LAB" | "ESCUELA" | "CLIENTE" | "ANONIMO";
/** Paso unificado. Común: mapea PrintOrder.status; escolar: UbicacionEnEmbudo. */
export type Paso = "PREPARACION" | "PARA_IMPRIMIR" | "EN_LABORATORIO" | "PARA_ENTREGAR" | "ENTREGADO" | "CANCELADO";
export type Accion = "LISTO" | "ENTREGADO" | "RECIBIDO";

export type DatosParaActor = {
  sesion: { id: number; role: string; email: string | null; emailVerificado: boolean; labId?: number | null } | null;
  duenoId: number;
  comprador: { userId: number | null; email: string | null };
  /** schoolId del álbum; null en comunes. */
  schoolId: number | null;
  /** schoolIds donde la sesión es SchoolOrganizer ACTIVE. */
  escuelasDeLaSesion: number[];
  lab: { labId: number | null; cookieValida: boolean };
};
export function actorDelQr(d: DatosParaActor): Actor;

export type Reglas = { tipo: TipoDePedido; paso: Paso; pasoEscolar: string | null; retiraCliente: boolean; statusComun: string | null };
export function accionesPermitidas(actor: Actor, r: Reglas): Accion[];
export function veFotos(actor: Actor): boolean;          // false sólo para ANONIMO
export function veDisenos(actor: Actor): boolean;        // ADMIN y FOTOGRAFO
export function nombreAbreviado(nombre: string): string; // "Juan Pérez" -> "Juan P."; "—" si vacío
/** Qué hace abrir el QR (GET con sesión). */
export function efectoDeAbrir(actor: Actor, r: Reglas): { registrarEnEscuela: boolean; moverAParaEntregar: boolean };
```

Reglas (copiadas del spec):
- Orden de actor: ADMIN (`role` ADMIN o SUPER_ADMIN) → FOTOGRAFO (`sesion.id === duenoId`) → LAB (`lab.labId != null && sesion.labId === lab.labId`, o `lab.cookieValida`) → ESCUELA (`schoolId != null && escuelasDeLaSesion.includes(schoolId)`) → CLIENTE (`sesion.id === comprador.userId`, o `emailVerificado && email` igual a `comprador.email` sin distinguir mayúsculas y sin espacios) → ANONIMO.
- Común: FOTOGRAFO/ADMIN y LAB idénticos a `accionesPermitidas` actual de `lib/print-batches/entrega-del-pedido.ts` (LISTO+ENTREGADO desde CREATED/IN_PRODUCTION/READY/SHIPPED; sólo ENTREGADO desde READY_TO_PICKUP; LAB sólo ENTREGADO y sólo si `retiraCliente`). CLIENTE: `RECIBIDO` sólo en READY_TO_PICKUP. ESCUELA no aplica (→ []). ANONIMO: [].
- Escolar (`pasoEscolar` es el `UbicacionEnEmbudo`): FOTOGRAFO/ADMIN: `LISTO` en PARA_IMPRIMIR o EN_IMPRENTA; `ENTREGADO` en EN_IMPRENTA o PARA_ENTREGAR. LAB: `LISTO` en PARA_IMPRIMIR o EN_IMPRENTA. ESCUELA: `ENTREGADO` en PARA_ENTREGAR. CLIENTE: `RECIBIDO` en PARA_ENTREGAR. ANONIMO: [].
- `efectoDeAbrir`: sólo ESCUELA en escolar. `registrarEnEscuela: true` salvo ENTREGADO/CANCELADO. `moverAParaEntregar: true` sólo si `pasoEscolar` es PARA_IMPRIMIR o EN_IMPRENTA.

- [ ] **Step 1: Pruebas que fallan** en `reglas.test.ts` (estilo `node:test` + `assert/strict` como `lib/print-batches/entrega-del-pedido.test.ts`):
  - `actorDelQr`: dueño gana a cliente aunque sea el mismo correo; ADMIN gana a todos; `SchoolOrganizer` de otra escuela → ANONIMO; correo `" Juan@X.com "` vs `juan@x.com` verificado → CLIENTE; mismo correo sin verificar → ANONIMO; sin sesión con cookie de lab válida → LAB; sin sesión → ANONIMO.
  - `accionesPermitidas` común: tabla completa actor × 8 estados × retiraCliente, con el mismo esperado que hoy para FOTOGRAFO/LAB (copiar la función `esperado` de `entrega-del-pedido.test.ts`) y ADMIN = FOTOGRAFO.
  - `accionesPermitidas` escolar: FOTOGRAFO en PARA_IMPRIMIR → `["LISTO"]` (no ENTREGADO); en PARA_ENTREGAR → `["ENTREGADO"]`; ESCUELA en EN_IMPRENTA → `[]`; ANONIMO en cualquier paso → `[]`.
  - `efectoDeAbrir`: ESCUELA + REVISAR_DISENO → `{registrarEnEscuela: true, moverAParaEntregar: false}`; ESCUELA + EN_IMPRENTA → `{true, true}`; ESCUELA + ENTREGADO → `{false, false}`; FOTOGRAFO → `{false, false}`.
  - `nombreAbreviado`: primer nombre + inicial de la última palabra. `"María José Gómez"` → `"María G."`; `"Juan"` → `"Juan"`; `""` → `"—"`.
- [ ] **Step 2:** `npm run test:entrega-qr` → FAIL (módulo no existe).
- [ ] **Step 3:** Implementar `lib/entrega-qr/reglas.ts` (sin Prisma ni `server-only`).
- [ ] **Step 4:** `npm run test:entrega-qr` → PASS.
- [ ] **Step 5:** Commit «QR de entrega: reglas de quién ve y quién puede hacer qué».

### Task 3: Resolvedor de códigos

**Files:**
- Create: `lib/entrega-qr/resolver.ts` (`import "server-only"`), `lib/entrega-qr/contenido.ts` + `lib/entrega-qr/contenido.test.ts` (puro)

**Interfaces — Consumes:** Task 2 (`TipoDePedido`, `Paso`, `Reglas`). Existentes: `leerCodigoDeEntregaDePedido` (`lib/print-batches/codigos.ts`), `leerCodigoDeCanje`, `secretoDeEntrega` (`lib/school-fulfillment/codigo-de-canje.ts`), `cargarEntregaPorQr` (`lib/school-fulfillment/entrega-por-qr.ts`), `cargarSobre` (`lib/print-batches/sobre-del-pedido.ts`).

**Produces:**
```ts
export type PedidoDelSobre = {
  tipo: TipoDePedido;
  codigo: string;
  reglas: Reglas;
  textoDelEstado: string;
  fotografo: string;           // nombre visible
  duenoId: number;
  albumId: number;
  album: string | null;
  schoolId: number | null;
  escuela: string | null;
  curso: string | null;
  alumno: string | null;       // escolar
  cliente: string;             // nombre completo del comprador
  comprador: { userId: number | null; email: string | null };
  pedido: number | null;       // número visible
  contenido: string;           // "2× 13x18 · 1× 15x21 · 3 digitales"
  fotos: Array<{ photoId: number; tipos: string[] }>;
  disenos: number[];
  dondeRetirar: { nombre: string; direccion: string | null; horario: string | null } | null;
  /** Para digitales: el Order que tiene ítems DIGITAL, o null. */
  orderConDigitales: { orderId: number; albumId: number } | null;
  interno: { printOrderId: number | null; itemTiendaId: number | null; orderCanjeId: number | null;
             batchId: number | null; labId: number | null; tokenHash: string | null };
};
export type ResultadoDelCodigo = PedidoDelSobre | { sinSecreto: true } | null;
export async function resolverCodigo(codigo: string): Promise<ResultadoDelCodigo>;
```
`contenido.ts` produce `textoDeContenido(items: Array<{ tipo: "DIGITAL" | "IMPRESA"; medida: string | null; cantidad: number }>): string` (impresas agrupadas por medida ordenadas como `textoDeContenido` de `lib/print-batches/impresos.ts`, al final «N digitales»/«1 digital»; librito de tienda → «1 librito»).

Orden de prueba de códigos (spec): firmado común → firmado canje → `fulfillmentQrToken`. Escolar: lote/lab vía `PrintBatchEntry` con `designProjectId in disenos` o `schoolCopiesJobId` del pedido, `quitadoAt null`, lote no ANULADO. Comprador: común → `Order` de `PrintBatchEntry.albumOrderId` (`buyerUserId`, `buyerEmail`), si falta `PrintOrder.clientId`/`customerEmail`; canje → `Order` del canje y, si no tiene, el del pack (`redemptionOrderId`); tienda → `PreCompraOrder`. Mapeo de `Paso`: común CREATED→PREPARACION, IN_PRODUCTION/READY/SHIPPED→EN_LABORATORIO, READY_TO_PICKUP→PARA_ENTREGAR, DELIVERED/RETIRED→ENTREGADO, CANCELED→CANCELADO; escolar POR_CANJEAR/REVISAR_DISENO/CAMBIOS_PEDIDOS→PREPARACION, PARA_IMPRIMIR→PARA_IMPRIMIR, EN_IMPRENTA→EN_LABORATORIO, PARA_ENTREGAR/ENTREGADO/CANCELADO iguales.

- [ ] **Step 1:** Pruebas de `textoDeContenido`: `[{IMPRESA,"13x18",2},{IMPRESA,"15x21",1},{DIGITAL,null,3}]` → `"2× 13x18 · 1× 15x21 · 3 digitales"`; un digital → `"1 digital"`; vacío → `""`.
- [ ] **Step 2:** `npm run test:entrega-qr` → FAIL.
- [ ] **Step 3:** Implementar `contenido.ts` y `resolver.ts` reutilizando las consultas de `cargarSobre` y `cargarEntregaPorQr` (extraer lo necesario; no duplicar consultas).
- [ ] **Step 4:** `npm run test:entrega-qr` → PASS. Typecheck: `npx tsc --noEmit -p .` (ver memoria: si muere por memoria, revisar el código de salida real).
- [ ] **Step 5:** Commit «QR de entrega: un solo resolvedor para los tres códigos».

### Task 4: Tabla `EntregaEvento` y servicio de acciones

**Files:**
- Modify: `../../packages/db/prisma/schema.prisma`
- Create: `../../packages/db/prisma/migrations/20270316090000_clf_entrega_evento/migration.sql`
- Create: `lib/entrega-qr/servicio.ts` (`server-only`)

**Schema:**
```prisma
model EntregaEvento {
  id         Int      @id @default(autoincrement())
  tipoPedido String   // "COMUN" | "ESCOLAR_TIENDA" | "ESCOLAR_CANJE"
  pedidoId   Int      // printOrderId | itemTiendaId | orderCanjeId
  evento     String   // "EN_ESCUELA" | "LISTO" | "ENTREGADO" | "RECIBIDO"
  userId     Int?
  nota       String?
  createdAt  DateTime @default(now())
  @@index([tipoPedido, pedidoId])
}
```
Sin relación a `User` (no tocar el modelo `User`).

**Interfaces — Produces:**
```ts
export async function registrarEnEscuela(p: PedidoDelSobre, userId: number, mover: boolean): Promise<{ registrado: boolean }>;
export async function ejecutarAccion(p: PedidoDelSobre, actor: Actor, accion: Accion, userId: number | null): Promise<{ ok: true } | { ok: false; error: string }>;
export async function enEscuelaDe(tipo: TipoDePedido, ids: number[]): Promise<Map<number, { nombre: string; at: Date }>>;
```
- `registrarEnEscuela`: si ya hay `EN_ESCUELA` para ese pedido → `{registrado:false}` sin mover nada. Si no, crea el evento y, si `mover`, pasa a «Para entregar» (tienda: ítem `AT_SCHOOL` + `printedAt` de diseños; canje: `printedAt` del diseño o upsert de `SchoolCopiesPrintJob`), en una transacción. No envía correos.
- `ejecutarAccion`: vuelve a chequear `accionesPermitidas`; común → `marcarListoParaRetirar` / `marcarEntregado` de `lib/print-batches/servicio.ts` con la nota de `notaDelHistorial`; escolar → lógica de `marcarEntregaPorQr`. `LISTO` hecho por LAB en escolar no dispara ningún aviso. Siempre agrega un `EntregaEvento`.

- [ ] **Step 1:** Escribir schema + `migration.sql` (CREATE TABLE + índice). Probar el SQL en una rama Neon de prueba nueva con `run_sql`; aplicarlo a producción (`br-autumn-rain-ad18wq7y` de CLF; confirmar en memoria `project_dnx_mapa_bases_neon`) y registrar en `_prisma_migrations` con checksum.
- [ ] **Step 2:** `npx prisma generate` en `packages/db`.
- [ ] **Step 3:** Implementar `servicio.ts`.
- [ ] **Step 4:** Prueba manual contra la rama Neon de prueba con un script en el scratchpad: dos llamadas seguidas a `registrarEnEscuela` → la segunda `{registrado:false}` y un solo evento (Review Focus 3).
- [ ] **Step 5:** Commit «QR de entrega: historial de eventos y «En poder de la escuela»».

### Task 5: API única y ruta de fotos

**Files:**
- Create: `app/api/e/[codigo]/route.ts`, `app/api/e/[codigo]/foto/[photoId]/route.ts`, `lib/entrega-qr/vista.ts` (`server-only`)
- Modify (delegar): `app/api/escolar/entrega/[codigo]/route.ts`, `app/api/pedido/entrega/[codigo]/route.ts` → reexportan el `POST` de la nueva. Borrar `app/api/escolar/entrega/[codigo]/foto/[photoId]/route.ts` y `app/api/pedido/entrega/[codigo]/foto/[photoId]/route.ts` (las páginas nuevas ya no las usan).

**Interfaces — Produces:**
```ts
// vista.ts
export type VistaDelSobre = { actor: Actor; acciones: Accion[]; codigo: string; textoDelEstado: string; fotografo: string;
  nombre: string; // abreviado si ANONIMO
  detalle: null | { tipo: TipoDePedido; alumno: string | null; cliente: string; curso: string | null; escuela: string | null;
    album: string | null; pedido: number | null; contenido: string; fotos: Array<{ photoId: number; tipos: string[] }>;
    disenos: number[]; dondeRetirar: PedidoDelSobre["dondeRetirar"]; enEscuela: { nombre: string; at: string } | null;
    descargas: null | { url: string } | { vencidas: true } };
};
export async function vistaDelSobre(codigo: string, ctx: { abrir: boolean }): Promise<VistaDelSobre | "INVALIDO" | "SIN_SECRETO">;
```
- `vistaDelSobre` arma `DatosParaActor` (sesión con `getAuthUser`, `SchoolOrganizer` ACTIVE del usuario, cookie `lab_lote_<batchId>` como hoy en `actorParaElSobre`), llama a `actorDelQr`; si `ctx.abrir` aplica `efectoDeAbrir` vía `registrarEnEscuela`; `detalle` es null para ANONIMO. Descargas: sólo CLIENTE (y ADMIN/FOTOGRAFO no) con `orderConDigitales`: buscar `OrderDownloadToken` CLIENT_DIGITAL vigente o crearlo como `lib/digital-delivery.ts` (`resolveDownloadLinkDays`); si el álbum fue limpiado o el token venció y no se puede renovar → `{ vencidas: true }`. URL `/descargas/<token>`.
- `GET /api/e/[codigo]` → `vistaDelSobre(codigo, { abrir: true })` (cabeceras `no-store`, `noindex`, `no-referrer` como la API actual). `POST { accion }` → rate limit `entrega-qr:<ip>` 30/min, `ejecutarAccion`, responde la vista nueva.
- Fotos: 404 si `!veFotos(actor)` o la foto no está en `fotos`; si no, la lógica actual de `app/api/escolar/entrega/[codigo]/foto/[photoId]/route.ts`.

- [ ] **Step 1:** Implementar `vista.ts` y las dos rutas.
- [ ] **Step 2:** Local (`preview_start` de CLF contra rama Neon de prueba): `curl` sin cookies a `/api/e/<codigo-válido>` → `detalle: null`; `/api/e/basura` → 404 «Este código no es válido.»; `/api/e/<válido>/foto/<id>` sin sesión → 404 (Review Focus 5).
- [ ] **Step 3:** Commit «QR de entrega: API única y fotos sólo con sesión».

### Task 6: Página `/e/[codigo]` y redirecciones

**Files:**
- Create: `app/e/[codigo]/page.tsx`, `app/e/[codigo]/SobreQr.tsx` (cliente; partir de `app/pedido/entrega/[codigo]/EntregaDelSobre.tsx`)
- Modify: `app/escolar/entrega/[token]/page.tsx`, `app/pedido/entrega/[codigo]/page.tsx` → `permanentRedirect(`/e/${encodeURIComponent(codigo)}`)`. Borrar `EntregaQr.tsx` y `EntregaDelSobre.tsx` cuando ya nada los importe.

La página llama `vistaDelSobre(codigo, { abrir: false })` para render y el cliente dispara un `GET /api/e/[codigo]` al montar (ahí se aplica el efecto de abrir; nunca en el render del servidor). Metadata `robots: noindex`, `referrer: no-referrer`.

Contenido por actor (spec): ANONIMO → estado, fotógrafo, nombre abreviado, botón «Iniciar sesión». CLIENTE → todo + fotos + «Descargar mis fotos digitales» o el texto «Las descargas de este pedido ya no están disponibles. Consultá al fotógrafo» + «Confirmar que lo recibí». ESCUELA → todo + fotos + franja «En poder de la escuela · <nombre> · <dd/mm hh:mm>» + «Entregado». LAB → como hoy + contenido + fotos (y en común el aviso «PAGADO — no cobrar al cliente; lo factura el fotógrafo.»). FOTOGRAFO/ADMIN → todo + diseños + acciones. Textos de botones: «Listo para entregar», «Entregado», «Confirmar que lo recibí».

- [ ] **Step 1:** Implementar.
- [ ] **Step 2:** Navegador local, un sobre escolar y uno común, con: sin sesión, cliente, admin de escuela, fotógrafo, admin, enlace del lab. Capturas de cada uno. `/escolar/entrega/<token-viejo>` termina en `/e/<token-viejo>`.
- [ ] **Step 3:** Commit «QR de entrega: una sola página que cambia según quién escanea».

### Task 7: Etiqueta única

**Files:**
- Create: `lib/entrega-qr/etiquetas.ts`, `lib/entrega-qr/etiquetas.test.ts`
- Modify: `lib/school-fulfillment/entrega-url.ts` (agregar `urlDelSobre(baseUrl, codigo) => ${base}/e/${encodeURIComponent(codigo)}`; `urlDeEntregaEscolar` pasa a llamarla), `lib/print-batches/impresos-del-lote.ts:56` (usar `urlDelSobre`), `lib/print-batches/impresos.ts` (`pdfDeSobres` delega en el generador único), `lib/design-v2/produccion.ts` (`etiquetas` delega), lo que el PR 1213 dejó en `lib/design-v2/etiquetas-del-lote.ts`.
- Delete: `app/api/fotografo/escuelas/pedidos/[orderId]/labels/route.ts` → reemplazar por una ruta que arma las etiquetas del pedido con el generador único (mismo path, para no tocar el botón de `app/fotografo/escuelas/pedidos/page.tsx:1576`).

**Interfaces — Produces:**
```ts
export type EtiquetaDeSobre =
  | { tipo: "ESCOLAR"; alumno: string; cliente: string; curso: string | null; escuela: string | null; contenido: string; pedido: number | null; qrUrl: string | null }
  | { tipo: "COMUN"; fotografo: string; cliente: string; retiraCliente: boolean; laboratorio?: string; pedido: number; lote: string; album: string; contenido: string; qrUrl: string };
export function lineasDeLaEtiqueta(e: EtiquetaDeSobre): string[]; // primera = la grande
export async function pdfDeEtiquetas(e: EtiquetaDeSobre[]): Promise<Uint8Array>; // A4 3×8, geometriaDeEtiqueta
```
Escolar: `[alumno, "Compró: <cliente>", curso, escuela, contenido, "Pedido #N"]` sin vacíos. Común: `lineasDelSobre` actual.

- [ ] **Step 1:** Pruebas: `lineasDeLaEtiqueta` escolar con los datos del spec → `["Ana Pérez","Compró: Laura Gómez","5° A","Escuela 123","2× 13x18 · 1× 15x21 · 3 digitales","Pedido #45"]`; común igual a las pruebas actuales de `lineasDelSobre` (mover `impresos.test.ts` a esta función); `pdfDeEtiquetas` con 25 etiquetas → 2 páginas; ninguna línea contiene `@` ni dígitos de teléfono de los datos de entrada.
- [ ] **Step 2:** `npm run test:entrega-qr` → FAIL. **Step 3:** Implementar. **Step 4:** `npm run test:entrega-qr && npm run test:lotes-impresion` → PASS.
- [ ] **Step 5:** Generar un PDF de muestra local y mirarlo (captura).
- [ ] **Step 6:** Commit «Una sola etiqueta para todos los sobres».

### Task 8: «En poder de la escuela» en Pedidos escolares

**Files:** Modify la API que alimenta `app/fotografo/escuelas/pedidos/page.tsx` (buscar de dónde salen las filas del paso PARA_ENTREGAR) y la página.

**Consumes:** `enEscuelaDe` (Task 4).

- [ ] **Step 1:** Para las filas en «Para entregar» (y en pasos anteriores si tienen evento, con «revisar»), traer `enEscuelaDe` en una sola consulta por tipo.
- [ ] **Step 2:** Mostrar «En poder de la escuela · <nombre> · <dd/mm hh:mm ART>» bajo el alumno.
- [ ] **Step 3:** Navegador local: escanear como admin de escuela un pedido en «En el laboratorio» → aparece en «Para entregar» con la observación.
- [ ] **Step 4:** Commit «Pedidos escolares: se ve qué sobres ya están en la escuela».

### Task 9: Limpieza de reglas viejas

**Files:** `lib/print-batches/entrega-del-pedido.ts` (dejar sólo `textoDelEstadoDelPedido`, `ESTADOS_DEL_PEDIDO`, `codigoDeLaRuta`, `CODIGO_INVALIDO`, `NO_PODES`, `notaDelHistorial` si siguen usados), `lib/school-fulfillment/entrega-por-qr.ts` (quitar `accionesPosibles` si nadie la usa), sus pruebas, `lib/bot/guia/conocimiento.ts` (actualizar rutas citadas).

- [ ] **Step 1:** `grep` de cada símbolo; borrar lo que no se use; mover pruebas que cubren lo que quedó.
- [ ] **Step 2:** `npm run test:entrega-qr && npm run test:lotes-impresion` → PASS; `npx tsc --noEmit -p .` → 0 errores.
- [ ] **Step 3:** Commit «Sacar las reglas viejas del QR».

### Task 10: Verificación final y PR

- [ ] **Step 1:** `next build` real de CLF (`npm run build` en `apps/compramelafoto`), salida sin errores.
- [ ] **Step 2:** Recorrido completo en navegador local de la Task 6 de nuevo + descarga de digitales como cliente de un canje con ítems DIGITAL.
- [ ] **Step 3:** Push y PR en español contra `main`; en el cuerpo, que absorbe el PR 1213. Cerrar el PR 1213 con un comentario que apunte al nuevo.
