# Celular del equipo — Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que el fotógrafo vincule desde su PC el celular de alguien de su equipo, y que ese celular, sin iniciar sesión y desde una app instalable, escanee sobres, vea el pedido completo con fotos y marque «Listo para entregar».

**Architecture:** Actor nuevo `EQUIPO` en las reglas puras del QR (`lib/entrega-qr/reglas.ts`), alimentado por una cookie `equipo_cel` validada contra la tabla nueva `DispositivoDeEquipo` (patrón del token del laboratorio: token al azar, en base sólo el hash). Vinculación con código de un solo uso canjeado de forma atómica. App en `/equipo` (manifest con scope `/equipo`, lector `jsqr`), que muestra el sobre dentro de la app reutilizando `SobreQr` con los datos de `GET /api/e/[codigo]`.

**Tech Stack:** Next.js 16 (app router; `params` es Promise), Prisma, `node:test` vía tsx, `jsqr@1.4.0`, `qrcode` (ya en CLF) para el QR de la PC.

**Spec:** `apps/compramelafoto/docs/superpowers/specs/2026-12-17-celular-del-equipo-design.md`

## Global Constraints

- Todo texto visible en español rioplatense, corto, para alguien no técnico. Nunca mostrar correo, teléfono ni totales del cliente en pantallas nuevas.
- Orden de actores: ADMIN → FOTOGRAFO → EQUIPO → LAB → ESCUELA → CLIENTE → ANONIMO.
- `EQUIPO` sólo si `dispositivo.fotografoId === dueño del pedido`, `bajaAt` nulo y `venceAt > ahora`.
- `EQUIPO` ve lo mismo que FOTOGRAFO (fotos y diseños) y puede sólo `LISTO`, y sólo cuando FOTOGRAFO lo tendría.
- Código de vinculación: ≥128 bits al azar (`randomBytes(32).toString("base64url")`), vence a los 10 minutos, un solo uso.
- Vínculo: 180 días desde `vinculadoAt`. Máximo 10 celulares vigentes por fotógrafo. Nombre de 1 a 40 caracteres, recortado.
- Cookie `equipo_cel`: `HttpOnly`, `Secure` (en producción), `SameSite=Lax`, `Path=/`, `maxAge` 180 días.
- `ultimoUsoAt` se actualiza como mucho una vez por hora.
- Nota del historial con EQUIPO: `Listo para retirar (celular del equipo: <nombre>)`. `userId` nulo y `dispositivoId` guardado.
- En pedidos escolares, «Listo» del equipo no avisa a nadie (igual que hoy).
- Manifest: `name` «Sobres · CompraMeLaFoto», `short_name` «Sobres», `start_url` y `scope` `/equipo`, `display` `standalone`, íconos 192 y 512.
- `Permissions-Policy` con `camera=(self)` sólo en `/equipo/:path*`. El resto sigue en `camera=()`.
- Migración escrita a mano en `packages/db/prisma/migrations/`. No correr `prisma migrate` contra producción.
- Los agentes no corren el `next build` completo (lo corre el controlador al final).

## Review Focus

1. Celular dado de baja con la app abierta que escanea otro sobre → debe ver la vista mínima (ANONIMO), no la del equipo. Prueba en Task 4.
2. Celular de DNX Estudio que escanea un sobre de **otro** fotógrafo → ANONIMO. Prueba en Task 2.
3. El mismo código canjeado dos veces (dos celulares, o doble toque) → el segundo recibe «el código ya se usó o venció». Prueba en Task 3.
4. Celular vinculado y con sesión de cliente abierta a la vez (el sobre es suyo como cliente) → manda EQUIPO, porque está más arriba que CLIENTE, y el historial no lleva el `userId` del cliente. Prueba en Task 4.
5. QR que no es de un sobre ni de vinculación (otro sitio, texto) → «Este QR no es de un sobre», sin navegar. Prueba en Task 7.

---

### Task 1: Tablas nuevas

**Files:**
- Modify: `packages/db/prisma/schema.prisma` (modelo `EntregaEvento`, línea ~4777; modelo `User`)
- Create: `packages/db/prisma/migrations/20270331090000_clf_dispositivo_de_equipo/migration.sql`

- [ ] **Step 1:** Agregar el modelo `DispositivoDeEquipo` con los campos de la tabla del spec (`id` autoincrement, `fotografoId Int` con relación a `User` `onDelete: Cascade`, `nombre String`, `codigoHash String? @unique`, `codigoVenceAt DateTime?`, `tokenHash String? @unique`, `vinculadoAt DateTime?`, `venceAt DateTime?`, `ultimoUsoAt DateTime?`, `bajaAt DateTime?`, `createdAt DateTime @default(now())`, `@@index([fotografoId])`). Del lado de `User`, la relación inversa `dispositivosDeEquipo DispositivoDeEquipo[]`.
- [ ] **Step 2:** En `EntregaEvento` agregar `dispositivoId Int?` (sin relación, para no tocar borrados).
- [ ] **Step 3:** Escribir el SQL a mano: `CREATE TABLE "DispositivoDeEquipo"`, los dos índices únicos, el índice por `fotografoId`, la FK a `"User"("id") ON DELETE CASCADE`, y `ALTER TABLE "EntregaEvento" ADD COLUMN "dispositivoId" INTEGER`.
- [ ] **Step 4:** `cd packages/db && npx prisma validate && npx prisma generate`. Expected: «The schema … is valid» y cliente generado.
- [ ] **Step 5:** Commit `Celular del equipo: tablas DispositivoDeEquipo y dispositivoId en el historial`.

### Task 2: Reglas puras del actor EQUIPO y del vínculo

**Files:**
- Modify: `apps/compramelafoto/lib/entrega-qr/reglas.ts`
- Modify: `apps/compramelafoto/lib/entrega-qr/reglas.test.ts`
- Create: `apps/compramelafoto/lib/equipo/reglas.ts`, `apps/compramelafoto/lib/equipo/reglas.test.ts`
- Modify: `apps/compramelafoto/package.json` (sumar `lib/equipo/*.test.ts` a `test:entrega-qr`)

**Interfaces:**
- Produces: `Actor` incluye `"EQUIPO"`; `DatosParaActor.equipo: { fotografoId: number } | null`; `veDisenos("EQUIPO") === true`.
- Produces (`lib/equipo/reglas.ts`): `DURACION_VINCULO_DIAS = 180`, `VIDA_CODIGO_MIN = 10`, `MAX_CELULARES = 10`, `COOKIE_EQUIPO = "equipo_cel"`; `nombreDelCelular(crudo: unknown): string | null` (recorta; null si vacío o >40); `vinculoVigente(d: { bajaAt: Date | null; venceAt: Date | null; tokenHash: string | null }, ahora: Date): boolean`; `tocaActualizarUso(ultimoUsoAt: Date | null, ahora: Date): boolean` (más de 1 h); `notaDelEquipo(nombre: string): string`; `tipoDeQrEscaneado(texto: string): { tipo: "VINCULO"; codigo: string } | { tipo: "SOBRE"; codigo: string } | { tipo: "OTRO" }`, que reconoce `/equipo/vincular/<código>` y `/q/<código>` (y las rutas viejas `/escolar/entrega/<t>` y `/pedido/entrega/<c>`) con dominio `compramelafoto.com`, `www.` o el mismo origen.

- [ ] **Step 1: Tests que fallan** en `reglas.test.ts` (QR):
  - `EQUIPO del dueño` → `actorDelQr({... sesion: null, duenoId: 7, equipo: { fotografoId: 7 } ...}) === "EQUIPO"`.
  - `EQUIPO de otro fotógrafo` → `equipo: { fotografoId: 8 }`, `duenoId: 7`, sin sesión → `"ANONIMO"`.
  - `sesión del dueño gana` → sesión id 7 + equipo 7 → `"FOTOGRAFO"`.
  - `EQUIPO gana a CLIENTE` → sesión del comprador + equipo del dueño → `"EQUIPO"`.
  - `acciones EQUIPO común` → `accionesPermitidas("EQUIPO", { tipo: "COMUN", statusComun: "READY", ... })` deep-equals `["LISTO"]`; con `"READY_TO_PICKUP"` → `[]`.
  - `acciones EQUIPO escolar` → `pasoEscolar: "PARA_IMPRIMIR"` → `["LISTO"]`; `"PARA_ENTREGAR"` → `[]`.
  - `veDisenos("EQUIPO") === true`, `veFotos("EQUIPO") === true`.
- [ ] **Step 2: Tests que fallan** en `lib/equipo/reglas.test.ts`: `nombreDelCelular("  Sabina ") === "Sabina"`, `"" → null`, 41 caracteres → null; `vinculoVigente` falso con `bajaAt`, con `venceAt` pasado y con `tokenHash` nulo; `tocaActualizarUso(null, ahora) === true`, a los 59 min `false`, a los 61 `true`; `notaDelEquipo("Sabina") === "Listo para retirar (celular del equipo: Sabina)"`; `tipoDeQrEscaneado("https://www.compramelafoto.com/q/abc")` → SOBRE `abc`; `.../equipo/vincular/XYZ` → VINCULO `XYZ`; `"https://otro.com/q/abc"` → OTRO; `"hola"` → OTRO.
- [ ] **Step 3:** Correr `pnpm test:entrega-qr` → FAIL.
- [ ] **Step 4:** Implementar. En `actorDelQr`, `EQUIPO` va después de FOTOGRAFO y antes de LAB. En `accionesComun` y `accionesEscolar`, `EQUIPO` devuelve la intersección de lo de FOTOGRAFO con `["LISTO"]`.
- [ ] **Step 5:** `pnpm test:entrega-qr` → PASS (todas, incluidas las 186 que ya había).
- [ ] **Step 6:** Commit.

### Task 3: Servicio de vínculos (base)

**Files:**
- Create: `apps/compramelafoto/lib/equipo/servicio.ts` (`import "server-only"`)
- Create: `apps/compramelafoto/lib/equipo/servicio-nucleo.ts` + `servicio-nucleo.test.ts` (lógica con dependencias inyectadas, mismo patrón que `lib/entrega-qr/servicio-nucleo.ts`)

**Interfaces:**
- Consumes: `hashDeToken`, `nuevoTokenDeLote` de `lib/print-batches/codigos.ts`; constantes de Task 2.
- Produces:
  - `crearCodigo(fotografoId: number, nombreCrudo: unknown): Promise<{ ok: true; id: number; codigo: string; venceAt: Date } | { ok: false; error: string }>`. Error «Poné un nombre (hasta 40 letras).» o «Ya tenés 10 celulares vinculados: dá de baja alguno.».
  - `canjearCodigo(codigo: string, ahora?: Date): Promise<{ ok: true; token: string; dispositivo: { id: number; nombre: string; fotografo: string; venceAt: Date } } | { ok: false; error: "El código ya se usó o venció." }>`. Atómico: `updateMany` con `codigoHash = hash`, `codigoVenceAt > ahora` y `tokenHash: null`; si `count === 0`, error.
  - `dispositivoDelToken(token: string | undefined, ahora?: Date): Promise<{ id: number; fotografoId: number; nombre: string } | null>`. Valida el formato (`tokenConFormatoValido`) y `vinculoVigente`, y actualiza `ultimoUsoAt` si `tocaActualizarUso`.
  - `celularesDe(fotografoId: number): Promise<Array<{ id: number; nombre: string; estado: "ESPERANDO" | "VINCULADO" | "VENCIDO" | "BAJA"; vinculadoAt: Date | null; venceAt: Date | null; ultimoUsoAt: Date | null }>>`. ESPERANDO = código sin usar y sin vencer; los códigos vencidos sin usar no se listan.
  - `darDeBaja(fotografoId: number, id: number): Promise<boolean>` (sólo si es suyo).
  - `estadoDelCodigo(fotografoId: number, id: number): Promise<"ESPERANDO" | "VINCULADO" | "VENCIDO" | null>`.

- [ ] **Step 1: Tests que fallan** (núcleo con base falsa en memoria):
  - `canjear dos veces`: el primero ok y el segundo `{ ok: false, error: "El código ya se usó o venció." }`.
  - `canjear vencido`: con `ahora` = creación + 11 min → error.
  - `límite`: con 10 vigentes, `crearCodigo` → error de 10. Con 9 vigentes + 1 dado de baja → ok.
  - `token de baja`: `dispositivoDelToken` → null después de `darDeBaja`.
  - `baja ajena`: `darDeBaja(otroFotografo, id) === false`.
  - `venceAt` = `vinculadoAt + 180 días` exactos.
- [ ] **Step 2:** Correr → FAIL. **Step 3:** Implementar. **Step 4:** Correr → PASS. **Step 5:** Commit.

### Task 4: El QR reconoce al equipo

**Files:**
- Modify: `apps/compramelafoto/lib/entrega-qr/vista-nucleo.ts` (+ test), `vista.ts`, `servicio-nucleo.ts` (+ test), `servicio.ts`
- Modify: `apps/compramelafoto/app/api/e/[codigo]/route.ts`

**Interfaces:**
- Consumes: `dispositivoDelToken`, `COOKIE_EQUIPO`, `notaDelEquipo`.
- Produces: `DepsDeVista.equipoDeLaCookie(): Promise<{ id: number; fotografoId: number; nombre: string } | null>`; `ContextoDelSobre.dispositivo: { id: number; nombre: string } | null` (sólo cuando `actor === "EQUIPO"`); `userIdParaElHistorial` devuelve `null` para `EQUIPO`; `ejecutarAccion(p, actor, accion, userId, dispositivo?: { id: number; nombre: string } | null)`; `crearEvento` recibe `dispositivoId: number | null`.

- [ ] **Step 1: Tests que fallan:**
  - `vista-nucleo.test`: con `equipoDeLaCookie` del dueño y sin sesión → `actor === "EQUIPO"` y `dispositivo.nombre === "Sabina"`. Con el dispositivo de otro fotógrafo → `ANONIMO` y `dispositivo === null`. Con `equipoDeLaCookie` en null (dado de baja) → `ANONIMO`.
  - `userIdParaElHistorial("EQUIPO", p, sesionDeCliente) === null`.
  - `servicio-nucleo.test`: LISTO común con dispositivo → `listoComun` recibe `nota === "Listo para retirar (celular del equipo: Sabina)"` y `userId` undefined; `crearEvento` recibe `dispositivoId: 3`, `userId: null`. LISTO escolar con dispositivo → evento con `nota` igual y `dispositivoId: 3`.
- [ ] **Step 2:** Correr → FAIL. **Step 3:** Implementar (en `vista.ts`, la dependencia lee la cookie `COOKIE_EQUIPO` de `cookies()` y llama a `dispositivoDelToken`; en la ruta POST, pasar `c.dispositivo`). **Step 4:** `pnpm test:entrega-qr` → PASS. **Step 5:** Commit.

### Task 5: Caras de los libritos por el QR

**Files:**
- Create: `apps/compramelafoto/app/api/e/[codigo]/diseno/[id]/miniaturas/route.ts`
- Modify: `apps/compramelafoto/app/q/[codigo]/SobreQr.tsx:69` (la URL de las miniaturas)
- Reutilizar la lógica de `app/api/fotografo/disenos/[id]/miniaturas/route.ts`: si hace falta, extraer la parte que arma las miniaturas a `lib/design-v2/miniaturas-del-diseno.ts`, sin cambiar lo que devuelve la ruta vieja.

**Interfaces:**
- Produces: `GET /api/e/:codigo/diseno/:id/miniaturas` → mismo JSON que la ruta del fotógrafo. 404 si `!veDisenos(actor)` o si `id` no está en `p.disenos`. Cabecera `Cache-Control: private, no-store`.

- [ ] **Step 1:** Test puro de la puerta: `puedeVerDiseno(actor, disenosDelPedido, id)` en `lib/entrega-qr/reglas.ts` (true para FOTOGRAFO/EQUIPO/ADMIN con id incluido; false con id ajeno o actor LAB). Correr → FAIL.
- [ ] **Step 2:** Implementar la función, la ruta y el cambio en `SobreQr` (`/api/e/${codigo}/diseno/${id}/miniaturas`). `SobreQr` ya tiene el código del sobre en la vista: usarlo.
- [ ] **Step 3:** `pnpm test:entrega-qr` → PASS. Commit.

### Task 6: APIs de vinculación

**Files:**
- Create: `apps/compramelafoto/app/api/equipo/vincular/route.ts` (POST)
- Create: `apps/compramelafoto/app/api/equipo/yo/route.ts` (GET)
- Create: `apps/compramelafoto/app/api/fotografo/equipo/route.ts` (GET lista, POST crea código)
- Create: `apps/compramelafoto/app/api/fotografo/equipo/[id]/route.ts` (GET estado del código, DELETE baja)

**Interfaces:**
- `POST /api/equipo/vincular` body `{ codigo: string }` → 200 `{ nombre, fotografo, venceAt }` y fija la cookie (Global Constraints); 400 `{ error }`.
- `GET /api/equipo/yo` → `{ vinculado: true, nombre, fotografo, venceAt }` o `{ vinculado: false }`. Siempre `Cache-Control: private, no-store`.
- `POST /api/fotografo/equipo` body `{ nombre }` → `{ id, url, qrDataUrl, venceAt }`. `url` = `${origen}/equipo/vincular/${codigo}`; `qrDataUrl` con `qrcode.toDataURL`. Exige sesión de fotógrafo (`requireAuth` con `Role.PHOTOGRAPHER`, mismo patrón que `app/api/fotografo/school-orders/route.ts`).
- `GET /api/fotografo/equipo/[id]` → `{ estado }`. `DELETE` → 204 o 404.

- [ ] **Step 1:** Implementar las cuatro rutas usando sólo las funciones de Task 3 (sin lógica propia, salvo leer y validar el body).
- [ ] **Step 2:** Typecheck por archivo con un tsconfig temporal (ver nota del controlador). Expected: sin errores en estos archivos.
- [ ] **Step 3:** Commit.

### Task 7: La app «Sobres» en el celular

**Files:**
- Modify: `apps/compramelafoto/package.json` (dependencia `"jsqr": "1.4.0"`, misma versión que `apps/subilafoto`); actualizar `pnpm-lock.yaml` con `pnpm install --filter compramelafoto`, y comprobar con `git diff pnpm-lock.yaml` que sólo cambian entradas de `compramelafoto` y de `jsqr`.
- Modify: `apps/compramelafoto/next.config.ts` (regla para `/equipo/:path*` con `Permissions-Policy: camera=(self), microphone=(), geolocation=(self)`, puesta **después** de la general, y verificar con `curl -I` que gana).
- Create: `apps/compramelafoto/public/equipo/manifest.webmanifest`, `public/equipo/icono-192.png`, `public/equipo/icono-512.png` (hechos con el logo de CLF que ya está en `public/`).
- Create: `apps/compramelafoto/app/equipo/layout.tsx` (metadata: `manifest: "/equipo/manifest.webmanifest"`, `appleWebApp: { capable: true, title: "Sobres" }`, `robots` noindex).
- Create: `apps/compramelafoto/app/equipo/page.tsx` + `AppSobres.tsx` (cliente).
- Create: `apps/compramelafoto/components/equipo/LectorQr.tsx` (cámara trasera `getUserMedia({ video: { facingMode: "environment" } })` + `jsqr` sobre un canvas, cada ~200 ms; para al leer; `onLeido(texto)`).
- Create: `apps/compramelafoto/app/equipo/vincular/[codigo]/page.tsx`.

**Comportamiento (exacto):**
- Sin vínculo (`GET /api/equipo/yo` → false): título «Este celular no está vinculado», texto «Pedile a quien tiene la sesión en la PC que abra Configuración → Celulares del equipo → Vincular un celular.», botón «Escanear código de vinculación». En iPhone, si no está instalada, el texto agrega «Primero instalala: el vínculo se guarda en la app.».
- Al leer: `tipoDeQrEscaneado`. Con VINCULO → `POST /api/equipo/vincular` → «Listo, <nombre>. Ya podés escanear sobres de <fotógrafo>.». Con SOBRE → `GET /api/e/<codigo>` y mostrar `<SobreQr vistaInicial={vista} />` dentro de la app, con botón fijo abajo «Escanear otro». Con OTRO → «Este QR no es de un sobre.» y sigue la cámara.
- **Aviso de instalación (pedido por Daniel, 17/12):** siempre que la app se abra fuera de la app instalada (no `standalone`), vinculada o no, arriba de todo aparece un recuadro «Instalá Sobres en tu teléfono»:
  - Android/Chrome: escuchar `beforeinstallprompt`, guardar el evento y mostrar el botón «Instalar en el teléfono», que llama a `prompt()`. Si el evento no llega (otro navegador), mostrar «Menú ⋮ → Instalar app».
  - iPhone: no hay instalación por botón. Texto «Tocá el botón Compartir (el cuadrado con la flecha para arriba) y después “Agregar a inicio”.», con el ícono de compartir dibujado en SVG.
  - Se oculta al instalarse (evento `appinstalled`) y en modo `standalone`. Botón «Ahora no», que lo esconde por 7 días (`localStorage`).
- Vinculado: encabezado «<nombre> · <fotógrafo>» y la cámara abierta con «Escaneá un sobre»
- Sin permiso de cámara: «Necesito la cámara para leer los sobres. Habilitala en los ajustes del navegador.».
- `/equipo/vincular/[codigo]`: si es la app instalada, o Android, hace el POST y redirige a `/equipo`. Si es iPhone fuera de la app: «Abrí la app Sobres y escaneá el código desde ahí.», **sin** gastar el código.

- [ ] **Step 1: Test que falla:** `tipoDeQrEscaneado` ya está probado en Task 2. Agregar `esIphoneFueraDeLaApp(ua: string, standalone: boolean): boolean` a `lib/equipo/reglas.ts` con tests (UA de iPhone + false → true; UA de Android + false → false; iPhone + true → false). Correr → FAIL; implementar; PASS.
- [ ] **Step 2:** Implementar la app, el manifest, los íconos y la cabecera.
- [ ] **Step 3:** Commit.

### Task 8: Celulares del equipo en el panel

**Files:**
- Create: `apps/compramelafoto/app/fotografo/configuracion/equipo/page.tsx` + `EquipoClient.tsx`
- Modify: `apps/compramelafoto/app/fotografo/configuracion/ConfiguracionClient.tsx` (enlace «Celulares del equipo», con el mismo estilo que los otros accesos de esa pantalla)

**Comportamiento:**
- Lista: nombre, «Vinculado el dd/mm» (hora de Argentina), «Último uso …», «Vence el dd/mm», estado y botón «Dar de baja» (pide confirmación: «¿Dar de baja el celular de <nombre>? Deja de ver los sobres al instante.»).
- «Vincular un celular»: campo «Nombre (por ejemplo, Sabina)» → muestra el QR grande y el texto «Escanealo desde la app Sobres en el celular. Vence en 10 minutos.». Consulta `GET /api/fotografo/equipo/[id]` cada 2 s. Con VINCULADO: «Listo: <nombre> vinculada.» y recarga la lista. Con VENCIDO: «El código venció. Generá otro.».
- Texto de ayuda arriba: «Con un celular vinculado, tu equipo escanea los sobres sin iniciar sesión: ve el pedido con sus fotos y puede marcarlo “Listo para entregar”. No ve nada más de tu cuenta.».

- [ ] **Step 1:** Implementar.
- [ ] **Step 2:** Typecheck por archivo. Commit.

### Task 9: Verificación final (controlador)

- [ ] `pnpm test:entrega-qr`, `pnpm test:embudo-escolar` y `pnpm test:lotes-impresion` → PASS.
- [ ] `pnpm build` en `apps/compramelafoto` → exit 0, con `/equipo`, `/api/equipo/vincular` y `/api/e/[codigo]/diseno/[id]/miniaturas` en la lista de rutas.
- [ ] Rama Neon de prueba (desde producción) con la migración aplicada y los correos apagados. En local, en el navegador:
  1. Vincular un celular (simulado con otra pestaña sin sesión) y ver «Listo» en la PC.
  2. Escanear un sobre común y uno escolar del dueño: se ven fotos y libritos, y «Listo para entregar».
  3. Marcar listo: el historial dice «celular del equipo».
  4. Sobre de otro fotógrafo → vista mínima.
  5. Dar de baja → vista mínima al instante.
  6. Mismo código dos veces → error.
- [ ] Borrar la rama Neon de prueba.
