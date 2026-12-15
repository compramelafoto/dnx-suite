# Conector ComprameLaFoto — Etapa 1 (inicio de sesión + lectura) — Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que un fotógrafo conecte su cuenta de ComprameLaFoto a Claude con OAuth y que Claude lea sus ventas, álbumes, pedidos sin pagar y oportunidades, sin ver nunca el correo ni el teléfono de un comprador.

**Architecture:** Hay un servidor MCP remoto sin estado en `apps/compramelafoto/app/api/mcp/route.ts` (Streamable HTTP, transporte web estándar del SDK) y un servidor de autorización OAuth 2.1 mínimo dentro de CLF, con PKCE S256 y registro dinámico de clientes. La lógica OAuth vive en `lib/mcp-oauth/` detrás de una interfaz `OAuthStore`, con una implementación Prisma y otra en memoria para las pruebas. Las herramientas viven en `lib/mcp-tools/`: funciones puras de forma y orden, probadas, más consultas Prisma finas.

**Tech Stack:** Next.js 16.2 (App Router), Prisma (`@repo/db`), `@modelcontextprotocol/sdk` 1.29 (`WebStandardStreamableHTTPServerTransport`), `@repo/auth` (`createOpaqueToken`, `hashOpaqueToken`), `zod` 4, pruebas `node:test` con `tsx`.

**Spec:** `docs/superpowers/specs/2026-12-15-clf-conector-claude-design.md`. Este plan cubre la **etapa 1** (§5.6). Las etapas 2 (borradores de recordatorio) y 3 (directorio) tendrán su propio plan.

## Global Constraints

- Nombre visible siempre «ComprameLaFoto»; `CLF` solo en el código.
- Todo texto visible en español, con montos en pesos y formato `$84.000` (usar `formatConversionArs` de `lib/conversion-analytics`). Fechas en `America/Argentina/Buenos_Aires`.
- `Order.totalCents` son **pesos enteros**. Nunca dividir por 100.
- El comprador se muestra como nombre de pila o como «Pedido #<id>». **Ninguna respuesta de herramienta incluye `buyerEmail`, `buyerPhone`, el apellido ni las URL de fotos.**
- Si `user.allowUnpaidOrderClientData !== true`, en los pedidos no PAID el comprador es siempre «Pedido #<id>».
- La regla de acceso a álbumes es `resolvePhotographerAlbumIds(prisma, userId)`: dueño, o el álbum tiene fotos del usuario, y `deletedAt: null`.
- Solo autorizan los roles `PHOTOGRAPHER` y `LAB_PHOTOGRAPHER`, sin espacios de trabajo.
- Las listas devuelven como máximo 10 elementos, con `cursor` para seguir.
- Encendido con `CLF_MCP_ENABLED === "1"`. Si está apagado, `/api/mcp`, `/conectar/claude` y los endpoints OAuth responden 404.
- Los tokens se guardan solo como `hashOpaqueToken(raw)`. Duración: código de autorización 10 min, de un solo uso; token de acceso 1 h; token de actualización 30 días, que rota en cada uso.
- Las migraciones son **solo aditivas** en `packages/db/prisma/schema.prisma`, que comparten otras apps. Se aplican a mano a la base de producción de CLF y se marcan con `prisma migrate resolve --applied`.
- Etapa 1 sin límite de uso propio (decisión del plan): se mide en la prueba con 2 o 3 fotógrafos.
- No correr `next build` ni el typecheck completo del monorepo: muere por memoria y devuelve éxito igual. La verificación son las pruebas de `test:mcp` y `eslint` sobre los archivos tocados.
- Antes de escribir rutas o páginas, leer la guía correspondiente en `node_modules/next/dist/docs/` (Next 16 cambió APIs).
- Commits en español, terminados en `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Token de otro fotógrafo:** un token válido nunca devuelve álbumes ni pedidos fuera de `resolvePhotographerAlbumIds`. Se prueba en la Tarea 6 (`detalle_album` de un álbum ajeno → error «no encontrado», no «prohibido»).
2. **Comprador sin nombre o con nombre raro** (`buyerName` null o vacío, solo espacios, un correo pegado en el campo del nombre): se muestra «Pedido #<id>», nunca algo con `@`. Se prueba en la Tarea 5.
3. **Reuso de un código de autorización o un PKCE incorrecto:** la segunda vez da `invalid_grant`, y un `code_verifier` que no coincide da `invalid_grant`. Se prueba en la Tarea 2.
4. **`redirect_uri` distinta de la registrada:** se rechaza sin redirigir (no hay redirección abierta). Se prueba en la Tarea 2.
5. **Fotógrafo sin álbumes ni ventas:** todas las herramientas responden con un texto amable («Todavía no tenés ventas en este período»), no con un error. Se prueba en la Tarea 6.

---

### Task 1: Tablas OAuth y origen del alta

**Files:**
- Modify: `packages/db/prisma/schema.prisma` (agregar modelos y la columna en `User`)
- Create: `packages/db/prisma/migrations/20261215120000_clf_mcp_connector/migration.sql`

**Interfaces:**
- Produces:
  - `McpOAuthClient { id String @id (client_id, cuid), name String, redirectUris String[], createdAt }`
  - `McpOAuthCode { id, codeHash String @unique, clientId, userId Int, redirectUri, codeChallenge, scope String, expiresAt, usedAt DateTime? }`
  - `McpOAuthToken { id, clientId, userId Int, accessHash String @unique, accessExpiresAt, refreshHash String @unique, refreshExpiresAt, revokedAt DateTime?, lastUsedAt DateTime?, createdAt }`, con índice en `userId`
  - `User.signupSource String?`

- [ ] **Step 1:** Agregar los tres modelos (con las relaciones a `User` en `onDelete: Cascade`) y `signupSource` en `User`.
- [ ] **Step 2:** Escribir `migration.sql` a mano, solo con `CREATE TABLE`, `CREATE INDEX` y `ALTER TABLE "User" ADD COLUMN "signupSource" TEXT`.
- [ ] **Step 3:** Correr `pnpm --filter @repo/db exec prisma validate` y `pnpm --filter @repo/db exec prisma generate`. Debe decir que el esquema es válido.
- [ ] **Step 4:** Aplicar el SQL en la base de producción de CLF y marcarlo con `prisma migrate resolve --applied 20261215120000_clf_mcp_connector`. Verificar con `SELECT to_regclass('"McpOAuthToken"')`, que no debe dar nulo.
- [ ] **Step 5:** Commit: `Agregar tablas OAuth del conector ComprameLaFoto`.

### Task 2: Núcleo OAuth (PKCE, clientes, códigos y tokens)

**Files:**
- Create: `apps/compramelafoto/lib/mcp-oauth/types.ts`, `pkce.ts`, `store.ts` (interfaz + `createPrismaOAuthStore(prisma)`), `memory-store.ts` (solo pruebas), `service.ts`
- Test: `apps/compramelafoto/lib/mcp-oauth/service.test.ts`
- Modify: `apps/compramelafoto/package.json`: agregar el script `"test:mcp": "../../packages/payments/node_modules/.bin/tsx --tsconfig ./tsconfig.json --test lib/mcp-oauth/*.test.ts lib/mcp-tools/*.test.ts app/api/mcp/*.test.ts"`

**Interfaces:**
- Produces:
  - `verifyPkceS256(verifier: string, challenge: string): boolean`
  - `isAllowedRedirectUri(uri: string): boolean`: acepta solo `https:`, sin fragmento; también `http://localhost` y `http://127.0.0.1`.
  - `interface OAuthStore`, con los métodos CRUD de las tres tablas de la Tarea 1.
  - `createOAuthService(store: OAuthStore, now: () => Date)`, que devuelve:
    - `registerClient({ client_name, redirect_uris }): Promise<{ client_id, client_name, redirect_uris }>`
    - `issueCode({ clientId, userId, redirectUri, codeChallenge, scope }): Promise<string>`
    - `exchangeCode({ code, clientId, redirectUri, codeVerifier }): Promise<TokenResponse | OAuthError>`
    - `refresh({ refreshToken, clientId }): Promise<TokenResponse | OAuthError>`
    - `resolveAccessToken(raw: string): Promise<{ userId: number; tokenId: string } | null>`
    - `revoke(tokenId: string, userId: number): Promise<void>`
  - `TokenResponse = { access_token, token_type: "Bearer", expires_in: 3600, refresh_token, scope }`
  - `OAuthError = { error: "invalid_grant" | "invalid_client" | "invalid_request"; error_description: string }`

- [ ] **Step 1: Escribir las pruebas que fallan** (`service.test.ts`, con el store en memoria y un reloj fijo):
  - `verifyPkceS256` con el par de ejemplo de la RFC 7636 (`dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk` → `E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM`) es `true`; con otro verificador es `false`.
  - Un `registerClient` con `redirect_uris: ["javascript:alert(1)"]` falla con `invalid_request`.
  - `exchangeCode` correcto devuelve `expires_in === 3600`; el mismo código otra vez devuelve `error === "invalid_grant"`.
  - `exchangeCode` con un `redirectUri` distinto del emitido devuelve `invalid_grant`; con el verificador equivocado, también.
  - Un código pasados 10 min y 1 s devuelve `invalid_grant`.
  - `refresh` rota el token: el de actualización viejo da `invalid_grant` y el de acceso viejo resuelve a `null`.
  - `resolveAccessToken` después de `revoke` da `null`, y pasados 3601 s también da `null`.
  - El store nunca guarda el token en crudo: ningún valor guardado es igual a `access_token`.
- [ ] **Step 2:** Correr `pnpm --filter compramelafoto test:mcp`. Debe FALLAR porque los módulos no existen.
- [ ] **Step 3:** Implementar los archivos. Los tokens y códigos crudos salen de `createOpaqueToken()` y se guardan con `hashOpaqueToken` (`@repo/auth`).
- [ ] **Step 4:** Correr `test:mcp`. Debe PASAR.
- [ ] **Step 5:** Commit: `Agregar núcleo OAuth del conector con pruebas`.

### Task 3: Endpoints OAuth y metadatos

**Files:**
- Create:
  - `apps/compramelafoto/app/.well-known/oauth-authorization-server/route.ts`
  - `apps/compramelafoto/app/.well-known/oauth-protected-resource/route.ts`
  - `apps/compramelafoto/app/api/mcp/oauth/register/route.ts`
  - `apps/compramelafoto/app/api/mcp/oauth/token/route.ts`
  - `apps/compramelafoto/lib/mcp-oauth/config.ts`
- Test: `apps/compramelafoto/lib/mcp-oauth/config.test.ts`

**Interfaces:**
- Consumes: `createOAuthService`, `createPrismaOAuthStore` (Tarea 2).
- Produces:
  - `mcpIssuer(): string`: `APP_URL` sin barra final.
  - `isMcpEnabled(): boolean`
  - `authorizationServerMetadata()`, con `issuer`, `authorization_endpoint = ${issuer}/conectar/claude`, `token_endpoint = ${issuer}/api/mcp/oauth/token`, `registration_endpoint = ${issuer}/api/mcp/oauth/register`, `response_types_supported: ["code"]`, `grant_types_supported: ["authorization_code","refresh_token"]`, `code_challenge_methods_supported: ["S256"]`, `token_endpoint_auth_methods_supported: ["none"]`, `scopes_supported: ["clf.read"]`
  - `protectedResourceMetadata()`, con `{ resource: ${issuer}/api/mcp, authorization_servers: [issuer], scopes_supported: ["clf.read"] }`

- [ ] **Step 1: Pruebas que fallan:** con `APP_URL="https://www.compramelafoto.com/"`, `authorizationServerMetadata().token_endpoint === "https://www.compramelafoto.com/api/mcp/oauth/token"` y `code_challenge_methods_supported` deepEqual `["S256"]`. `isMcpEnabled()` es `false` sin la variable y `true` con `"1"`.
- [ ] **Step 2:** Correr `test:mcp`. Debe FALLAR.
- [ ] **Step 3:** Implementar `config.ts` y las rutas:
  - Las rutas devuelven 404 si `!isMcpEnabled()`.
  - `token` acepta `application/x-www-form-urlencoded`, responde con `Cache-Control: no-store` y da 400 con el `OAuthError` correspondiente.
  - `register` responde 201.
  - CORS abierto (`*`) en los metadatos y en `register` y `token`, porque Claude los llama desde su servidor y sus clientes.
- [ ] **Step 4:** Correr `test:mcp`. Debe PASAR. Además, con `CLF_MCP_ENABLED=1 pnpm --filter compramelafoto dev`, `curl -s localhost:3000/.well-known/oauth-authorization-server` debe devolver el JSON.
- [ ] **Step 5:** Commit: `Publicar metadatos y endpoints OAuth del conector`.

### Task 4: Pantalla de autorización «Conectar con Claude» y alta con origen

**Files:**
- Create:
  - `apps/compramelafoto/app/conectar/claude/page.tsx`
  - `apps/compramelafoto/app/conectar/claude/actions.ts` (acción de servidor Permitir/Cancelar)
  - `apps/compramelafoto/lib/mcp-oauth/authorize.ts`
- Modify: `apps/compramelafoto/app/fotografo/registro/page.tsx` y `apps/compramelafoto/app/api/auth/register-photographer/route.ts`, para aceptar `redirect` (misma validación que `app/fotografo/login/page.tsx`: empieza con `/` y no con `//`) y `origen`.
- Test: `apps/compramelafoto/lib/mcp-oauth/authorize.test.ts`

**Interfaces:**
- Consumes: `getAuthUser()` (`lib/auth.ts`), `createOAuthService` (Tarea 2).
- Produces:
  - `decideAuthorize(params: URLSearchParams, user: AuthUser | null, client: { redirectUris: string[] } | null): AuthorizeDecision`
  - `AuthorizeDecision`, que puede ser:
    - `{ kind: "invalid", message }`: no redirige.
    - `{ kind: "login", loginUrl }`
    - `{ kind: "wrong_role" }`
    - `{ kind: "consent", clientName, redirectUri, state, codeChallenge, scope }`
  - `signupSourceFromOrigen(origen: string | null): "claude_connector" | null`

- [ ] **Step 1: Pruebas que fallan:**
  - `client_id` desconocido da `invalid`.
  - Un `redirect_uri` que no está registrado da `invalid` (Review Focus 4).
  - `code_challenge_method` distinto de `S256` da `invalid`.
  - Sin usuario da `login`. Su `loginUrl` empieza con `/login?redirect=%2Fconectar%2Fclaude%3F` y conserva todos los parámetros.
  - Un usuario `CUSTOMER` da `wrong_role`. `PHOTOGRAPHER` y `LAB_PHOTOGRAPHER` dan `consent`.
  - `signupSourceFromOrigen("claude")` da `"claude_connector"`; cualquier otro valor, `null`.
- [ ] **Step 2:** Correr `test:mcp`. Debe FALLAR.
- [ ] **Step 3:** Implementar:
  - La página muestra «Claude quiere ver tus ventas, álbumes y pedidos de ComprameLaFoto. No podrá ver el correo ni el teléfono de tus clientes.» con los botones [Permitir] y [Cancelar].
  - En el caso `login`, la página muestra además «¿No tenés cuenta? Creala gratis», que lleva a `/fotografo/registro?origen=claude&redirect=<misma URL>`.
  - Con `wrong_role`: «Este conector es para fotógrafos. Iniciá sesión con tu cuenta de fotógrafo.»
  - Permitir emite el código y redirige a `redirect_uri?code=…&state=…`. Cancelar redirige con `error=access_denied&state=…`.
  - El alta guarda `signupSource` con `signupSourceFromOrigen` y, al terminar, respeta `redirect`.
- [ ] **Step 4:** Correr `test:mcp`. Debe PASAR. Además, a mano en `dev`: con sesión de fotógrafo, abrir `/conectar/claude?...` con parámetros válidos muestra el consentimiento.
- [ ] **Step 5:** Commit: `Agregar pantalla de autorización y alta con origen Claude`.

### Task 5: Forma de los datos (funciones puras de privacidad y formato)

**Files:**
- Create: `apps/compramelafoto/lib/mcp-tools/format.ts`
- Test: `apps/compramelafoto/lib/mcp-tools/format.test.ts`

**Interfaces:**
- Produces:
  - `buyerLabel(order: { id: number; buyerName: string | null; status: OrderStatus }, revealUnpaid: boolean): string`
  - `formatPesos(amount: number): string`: delega en `formatConversionArs`.
  - `formatFechaAR(d: Date): string`: por ejemplo «15/12 14:30».
  - `daysUntil(d: Date, now: Date): number`
  - `emptyText(kind: "ventas" | "albumes" | "pedidos" | "oportunidades"): string`

- [ ] **Step 1: Pruebas que fallan:**
  - `buyerLabel({id:7,buyerName:"Ana María Pérez",status:"PAID"}, false)` da `"Ana"`.
  - El mismo pedido en `PENDING` con `revealUnpaid=false` da `"Pedido #7"`; con `true` da `"Ana"`.
  - `buyerName` null, `"   "` o `"ana@gmail.com"` dan `"Pedido #7"` (Review Focus 2).
  - `formatPesos(84000)` da `"$84.000"`.
  - `formatFechaAR(new Date("2026-12-15T17:30:00Z"))` da `"15/12 14:30"`.
  - `emptyText("ventas")` da `"Todavía no tenés ventas en este período."`.
- [ ] **Step 2:** Correr `test:mcp`. Debe FALLAR.
- [ ] **Step 3:** Implementar. El nombre de pila es la primera palabra; se descarta si contiene `@` o dígitos.
- [ ] **Step 4:** Correr `test:mcp`. Debe PASAR.
- [ ] **Step 5:** Commit: `Agregar formato y protección de datos del conector`.

### Task 6: Herramientas de lectura

**Files:**
- Create:
  - `apps/compramelafoto/lib/mcp-tools/queries.ts` (Prisma; cada función recibe `prisma` y `albumIds`)
  - `apps/compramelafoto/lib/mcp-tools/opportunities.ts` (puro)
  - `apps/compramelafoto/lib/mcp-tools/register-tools.ts`
- Test: `apps/compramelafoto/lib/mcp-tools/opportunities.test.ts`, `apps/compramelafoto/lib/mcp-tools/tools.test.ts`

**Interfaces:**
- Consumes: Tarea 5; `resolvePhotographerAlbumIds` y `computePhotographerConversionAnalytics` (`lib/conversion-analytics/compute-metrics.ts`); `isOrderSuperseded` (`lib/order-superseded.ts`).
- Produces:
  - `registerClfTools(server: McpServer, ctx: { prisma; user: AuthUser; now: () => Date }): void`
  - `rankOpportunities(input: OpportunityInput[], now: Date): Opportunity[]`, con como máximo 5.
  - `Opportunity = { kind: "album_por_vencer" | "carritos_sin_pagar" | "interesados_sin_compra"; albumId; albumTitle; text: string; score: number }`

Herramientas: todas con `annotations: { readOnlyHint: true, openWorldHint: false }`, título y descripción en español, y entrada validada con zod.

| name | title | input | salida (texto breve) |
|---|---|---|---|
| `resumen_de_ventas` | Resumen de ventas | `dias: 1\|7\|30\|90` (por defecto 7) | Ventas en $ y cantidad de pedidos PAID del período, ticket promedio, y del análisis de conversión: intentos, compras, conversión %, abandonos reales y recuperado en $. |
| `oportunidades_de_venta` | Oportunidades para vender más | — | Hasta 5 líneas de `rankOpportunities`. |
| `listar_albumes` | Mis álbumes | `estado: "activos"\|"por_vencer"\|"vencidos"`, `cursor?` | Hasta 10: título, enlace `${APP_URL}/a/${publicSlug}`, días para vencer, pedidos iniciados, pedidos pagos y $ vendido. |
| `detalle_album` | Detalle de un álbum | `albumId` | Lo de arriba, más el precio digital, la cantidad de packs visibles, los interesados (`AlbumInterest`) que no compraron, y si salieron los avisos de vencimiento. |
| `pedidos_sin_pagar` | Pedidos sin pagar | `albumId?`, `cursor?` | Hasta 10 PENDING o FAILED no superados de los últimos 30 días: `#id`, `buyerLabel`, $, antigüedad y si ya recibió el recordatorio automático (`abandonedReminders` con `channel = EMAIL`). |
| `ventas_recientes` | Ventas recientes | `dias: 1\|7\|30` (por defecto 7), `cursor?` | Hasta 10 PAID: `#id`, `buyerLabel`, $, álbum y fecha. |

Algoritmo de `rankOpportunities` (decisión del plan):
- `album_por_vencer`: álbum con `expiresAt` dentro de los próximos 7 días, al menos 5 pedidos iniciados en 30 días y conversión menor al 30 %. `score = iniciados × (1 − conversión) × 3`.
- `carritos_sin_pagar`: álbum con al menos 3 pedidos sin pagar no superados en 7 días. `score = cantidad × 2`.
- `interesados_sin_compra`: álbum activo con al menos 5 `AlbumInterest` con `hasPurchased = false`. `score = cantidad`.
- Se ordena por `score` descendente y se devuelven los primeros 5. Si no hay ninguno, `emptyText("oportunidades")`.

- [ ] **Step 1: Pruebas que fallan** (`opportunities.test.ts`):
  - Un álbum que vence en 3 días, con 31 iniciados y 5 pagos, da `kind = "album_por_vencer"` con `text` que contiene `"vence en 3 días"` y `"31"`.
  - Uno que vence en 10 días no aparece.
  - Con 7 candidatos devuelve 5, ordenados por `score`.
  - Con una entrada vacía devuelve `[]`.
- [ ] **Step 2: Pruebas que fallan** (`tools.test.ts`): `registerClfTools` sobre un `McpServer` real con un `prisma` falso que devuelve listas vacías.
  - Se listan exactamente los 6 nombres de la tabla, todos con `readOnlyHint === true`.
  - `resumen_de_ventas` sin ventas responde `emptyText("ventas")` (Review Focus 5).
  - `detalle_album` con un `albumId` que no está en `resolvePhotographerAlbumIds` responde con `isError: true` y el texto «No encontré ese álbum entre los tuyos.» (Review Focus 1).
  - Ninguna salida de ninguna herramienta, con datos falsos que incluyen `buyerEmail: "x@y.com"` y `buyerPhone: "341555"`, contiene `"@"` ni `"341555"`.
- [ ] **Step 3:** Correr `test:mcp`. Debe FALLAR.
- [ ] **Step 4:** Implementar. Las consultas usan `select` explícito, **sin seleccionar nunca `buyerEmail` ni `buyerPhone`**. Los conteos por álbum salen de `prisma.order.groupBy({ by: ["albumId","status"] })`.
- [ ] **Step 5:** Correr `test:mcp`. Debe PASAR.
- [ ] **Step 6:** Commit: `Agregar herramientas de lectura del conector ComprameLaFoto`.

### Task 7: Endpoint `/api/mcp`

**Files:**
- Create: `apps/compramelafoto/app/api/mcp/route.ts`, `apps/compramelafoto/lib/mcp-tools/server.ts`
- Test: `apps/compramelafoto/app/api/mcp/route.test.ts`

**Interfaces:**
- Consumes: `resolveAccessToken` (Tarea 2), `protectedResourceMetadata`, `isMcpEnabled` y `mcpIssuer` (Tarea 3), `registerClfTools` (Tarea 6).
- Produces: `handleMcpRequest(req: Request, deps: { service; loadUser(userId): Promise<AuthUser | null> }): Promise<Response>`

- [ ] **Step 1: Pruebas que fallan:**
  - Con el conector apagado, la respuesta es 404.
  - Sin `Authorization` da 401, con el encabezado `WWW-Authenticate` que contiene `resource_metadata="https://…/.well-known/oauth-protected-resource"`.
  - Con un token inválido da 401.
  - Con un token válido de un usuario `CUSTOMER` da 403.
  - Con un token válido de un fotógrafo, un `initialize` JSON-RPC responde 200 con `serverInfo.name === "ComprameLaFoto"`.
- [ ] **Step 2:** Correr `test:mcp`. Debe FALLAR.
- [ ] **Step 3:** Implementar:
  - Un `McpServer({ name: "ComprameLaFoto", version: "1.0.0" })` nuevo por pedido, con `WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })`.
  - Exportar `POST`, y también `GET` y `DELETE`, que responden 405.
  - Actualizar `lastUsedAt` del token.
  - `export const maxDuration = 30`.
- [ ] **Step 4:** Correr `test:mcp`. Debe PASAR.
- [ ] **Step 5:** Prueba de punta a punta en `dev` con el inspector oficial: `npx @modelcontextprotocol/inspector`, con URL `http://localhost:3000/api/mcp`. Completar el flujo OAuth y llamar a `resumen_de_ventas` con una cuenta de fotógrafo de prueba de la base local. Debe responder en español con montos `$`.
- [ ] **Step 6:** Commit: `Agregar endpoint MCP del conector ComprameLaFoto`.

### Task 8: «Conexiones» en el panel del fotógrafo

**Files:**
- Create: `apps/compramelafoto/app/fotografo/configuracion/conexiones/page.tsx`, `apps/compramelafoto/app/fotografo/configuracion/conexiones/actions.ts`
- Modify: el menú de `app/fotografo/configuracion`, para agregar el enlace «Conexiones», solo si `isMcpEnabled()`.
- Test: agregar a `apps/compramelafoto/lib/mcp-oauth/service.test.ts`

**Interfaces:**
- Consumes: `OAuthStore`, `revoke` (Tarea 2).
- Produces: `listConnections(userId): Promise<Array<{ tokenId; clientName; createdAt; lastUsedAt }>>` en `service.ts`

- [ ] **Step 1: Prueba que falla:** `listConnections` no incluye tokens revocados ni de otro usuario. `revoke(tokenId, otroUserId)` no revoca nada.
- [ ] **Step 2:** Correr `test:mcp`. Debe FALLAR.
- [ ] **Step 3:** Implementar `listConnections`. La página lista «Claude · conectado el 15/12 · último uso hace 2 h» con [Desconectar]. Si no hay conexiones: «No tenés ninguna conexión. Podés conectar ComprameLaFoto desde Claude.».
- [ ] **Step 4:** Correr `test:mcp`. Debe PASAR. Además, `pnpm --filter compramelafoto exec eslint lib/mcp-oauth lib/mcp-tools app/api/mcp app/conectar app/fotografo/configuracion/conexiones` debe terminar sin errores.
- [ ] **Step 5:** Commit: `Agregar pantalla de conexiones del conector`.

### Task 9: Prueba real como conector personalizado

- [ ] **Step 1:** Desplegar solo CLF (no las otras apps) con `CLF_MCP_ENABLED=1` en producción.
- [ ] **Step 2:** En claude.ai, ir a Configuración → Conectores → Agregar conector personalizado, con la URL `https://www.compramelafoto.com/api/mcp`. Completar el flujo con la cuenta de Daniel y pedir «¿Cómo vienen mis ventas esta semana?». Debe usar `resumen_de_ventas` y responder con montos reales.
- [ ] **Step 3:** Revisar en la app de Claude Duet si deja agregar el conector personalizado y anotar el resultado en el diseño (§5.6). Si no lo permite, la prueba con Duet pasa a la etapa 3.
- [ ] **Step 4:** Invitar a 2 o 3 fotógrafos con Claude Pro y anotar las fallas y las preguntas que Claude no pudo responder, como insumo para la etapa 2.
