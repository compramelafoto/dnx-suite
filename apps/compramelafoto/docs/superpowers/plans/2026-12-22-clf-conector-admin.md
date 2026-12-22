# Conector de admin de ComprameLaFoto — Plan de implementación

> **Para quien lo ejecute:** SUB-SKILL OBLIGATORIA: superpowers:subagent-driven-development (recomendada) o superpowers:executing-plans, tarea por tarea. Los pasos usan casillas (`- [ ]`).

**Objetivo:** que Daniel, y nadie más, consulte desde Claude el estado de ComprameLaFoto y haga cinco cambios puntuales con confirmación.

**Arquitectura:** un servidor MCP aparte en `/api/mcp-admin`, con su propio servidor OAuth. Importa piezas de `lib/mcp-oauth` y `lib/mcp-tools` sin modificarlas. La consulta libre usa otra conexión, con un rol de Postgres que solo ve el esquema `clf_consulta`; el catálogo de vistas en TypeScript es la única fuente del SQL.

**Tecnología:** Next.js, `@modelcontextprotocol/sdk`, Prisma 6, PostgreSQL 17 (Neon), `node:test` con `tsx`.

**Diseño:** `apps/compramelafoto/docs/superpowers/specs/2026-12-16-clf-conector-admin-design.md`

Las rutas de este plan son relativas a `apps/compramelafoto/`, salvo que empiecen con `packages/` o `.github/`.

## Restricciones generales

- No modificar ningún archivo de `lib/mcp-oauth/`, `lib/mcp-tools/`, `app/api/mcp/`, `app/conectar/claude/` ni los `.well-known` que ya existen. `pnpm run test:mcp` tiene que seguir pasando.
- `CLF_ADMIN_MCP_ENABLED="1"` enciende el conector; sin eso, todas sus rutas dan 404.
- Acceso: rol `ADMIN` o `SUPER_ADMIN`, sin bloquear, **y** id en `CLF_ADMIN_MCP_USER_IDS` (ids separados por coma). Lista vacía = no entra nadie. Se comprueba en cada pedido.
- `CLF_ADMIN_MCP_RO_DATABASE_URL`: conexión de solo lectura. Nunca usar `DATABASE_URL` como reemplazo.
- Nunca salen: correo, teléfono, documento o apellido de compradores; correo, teléfono, documento o datos de cobro de fotógrafos; nada de alumnos ni selfies.
- `toPaidOrderRow` del informe diario usa **el correo** como nombre si falta el nombre. No usarlo acá.
- Los montos en ARS de CLF (`*Cents`, `PrintOrder.total`, `AlbumPack.price`, `OrganizerCommission.amount`) son **pesos enteros**: no se dividen por 100. Hay dos excepciones, en **centavos de verdad**: `PreCompraOrder.totalCents` (la vista `preventas` lo divide por 100) y `VideoAsset.priceCents` (la vista `videos` lo muestra como `precio_centavos`).
- Fechas: Prisma guarda UTC sin zona; se muestran en `America/Argentina/Buenos_Aires` con `formatFechaAR`.
- Textos en español rioplatense. «ComprameLaFoto», nunca «CLF», en lo que ve Daniel. «Dinero», nunca «plata».
- Sin migraciones de Prisma. Sin correos ni mensajes. Sin mover dinero.
- Pruebas: `node:test`, dependencias inyectadas, sin base de datos.

## Foco de revisión

1. Fotógrafo sin nombre, o con su correo cargado como nombre: se muestra `Fotógrafo #id`, nunca el correo (Tarea 3).
2. Caso de soporte con números de pedido y montos: `pedido 8916` y `$1.250.000` **no** se tapan como teléfono (Tarea 3).
3. Dos álbumes con títulos parecidos («alburemonia2026»): un cambio nunca elige solo; exige el número de álbum (Tarea 7).
4. Consulta terminada en `;`, con comentario final `--` o que devuelve `BigInt`/`Decimal`: funciona (Tarea 6).
5. El álbum cambió entre el resumen y el «sí»: el código deja de valer y no se cambia nada (Tarea 7).

## Archivos

| Archivo | Responsabilidad |
|---|---|
| `lib/mcp-admin/config.ts` | interruptor, lista de usuarios, metadatos OAuth |
| `lib/mcp-admin/oauth.ts` | tokens de admin (prefijo `clfa_`) |
| `lib/mcp-admin/authorize.ts` | decisión de la pantalla |
| `lib/mcp-admin/load-admin.ts` | control de acceso |
| `lib/mcp-admin/server.ts` | pedido HTTP → servidor MCP |
| `lib/mcp-admin/tapar.ts` | tapar datos personales |
| `lib/mcp-admin/soporte.ts` · `urgente.ts` · `ventas.ts` · `fichas.ts` | lecturas armadas |
| `lib/mcp-admin/vistas.ts` | catálogo de vistas y generador del SQL |
| `lib/mcp-admin/consulta.ts` | ejecutor de la consulta libre |
| `lib/mcp-admin/confirmacion.ts` · `cambios.ts` | dos pasos y los cinco cambios |
| `lib/mcp-admin/register-admin-tools.ts` | registro de todas las herramientas |
| `scripts/mcp-admin-vistas-sql.ts` · `scripts/mcp-admin-probar-rol.ts` | generar el SQL y probar el rol |

---

### Task 1: Conexión OAuth propia

**Archivos:** crear `lib/mcp-admin/{config,oauth,authorize}.ts` y sus `.test.ts`; `app/conectar/claude-admin/{page.tsx,actions.ts}`; `app/api/mcp-admin/oauth/{register,token}/route.ts`; `app/.well-known/oauth-authorization-server/api/mcp-admin/route.ts`; `app/.well-known/oauth-protected-resource/api/mcp-admin/route.ts`. Modificar `package.json`, `next.config.ts:287`, `.github/workflows/chequeos.yml:283`.

**Interfaces — produce:**
```ts
// config.ts
export const ADMIN_SCOPE = "clf.admin";
export function isAdminMcpEnabled(): boolean;
export function adminUserIds(): ReadonlySet<number>;      // ignora vacíos y no numéricos
export function puedeUsarAdmin(u: { id: number; role: unknown } | null): boolean;
export function adminIssuer(): string;                    // `${mcpIssuer()}/api/mcp-admin`
export function adminAuthorizationServerMetadata(): object;
export function adminProtectedResourceMetadata(): object;
// oauth.ts
export const ADMIN_TOKEN_PREFIX = "clfa_";
export function createAdminOAuthService(store: OAuthStore, now: () => Date): {
  registerClient; issueCode;                              // delegan en createOAuthService; issueCode fija ADMIN_SCOPE
  exchangeCode(i): Promise<TokenResponse | OAuthError>;
  refresh(i): Promise<TokenResponse | OAuthError>;
  resolveAccessToken(raw: string): Promise<{ userId: number; tokenId: string } | null>;
};
// authorize.ts
export const ADMIN_AUTHORIZE_PATH = "/conectar/claude-admin";
export function decideAdminAuthorize(params, user, client): AuthorizeDecision; // tipo de lib/mcp-oauth/authorize
```

- [ ] **Paso 1: pruebas que fallan.** Usar `createMemoryOAuthStore`.
  - `config`: `"1, x,,521"` → `{1, 521}`; vacío → conjunto vacío; `puedeUsarAdmin` es false para un `ADMIN` fuera de la lista y para un `PHOTOGRAPHER` dentro de ella.
  - metadatos: `issuer` = `https://clf.test/api/mcp-admin`; `authorization_endpoint` = `https://clf.test/conectar/claude-admin`; `authorization_servers` = `[issuer]`; `scopes_supported` = `["clf.admin"]`.
  - `oauth`: el par emitido empieza con `clfa_`; `refresh` devuelve otro par `clfa_` y el viejo deja de servir; PKCE incorrecto → `invalid_grant`; código usado dos veces → `invalid_grant`.
  - aislamiento: un código con alcance `clf.read` → `invalid_grant` en `exchangeCode`; un token de fotógrafo (`""` o `clfw_`) → `null` en `resolveAccessToken` y `invalid_grant` en `refresh`.
  - `authorize`: sin sesión → `login` con vuelta a `/conectar/claude-admin?...`; no habilitado → `wrong_role`; `redirect_uri` no registrada → `invalid`; alcance ausente o `clf.admin` → `consent`; otro alcance → `invalid`.
- [ ] **Paso 2:** agregar a `package.json` `"test:mcp-admin": "../../packages/payments/node_modules/.bin/tsx --tsconfig ./tsconfig.json --test lib/mcp-admin/*.test.ts app/api/mcp-admin/*.test.ts"`. Correr `pnpm run test:mcp-admin` → falla por módulos inexistentes.
- [ ] **Paso 3:** implementar. `exchangeCode` es propio: consume el código, exige `scope === ADMIN_SCOPE` y verifica vencimiento, cliente, `redirect_uri` y PKCE con `verifyPkceS256`. El hash es del token completo, con prefijo. Duraciones: las de `types.ts`.
- [ ] **Paso 4:** rutas y pantalla, con la misma forma que las del conector de fotógrafos. La pantalla dice: «Claude va a poder consultar el Panel de Admin de ComprameLaFoto y hacer cambios puntuales. Antes de cada cambio te muestra un resumen y espera que digas que sí.» Para `wrong_role`: «Esta cuenta no está habilitada para el conector de administración.» La acción del servidor vuelve a validar todo con la sesión. Sin enlace de registro.
- [ ] **Paso 5:** en `next.config.ts`, darle a `/conectar/claude-admin` los mismos encabezados que a `/conectar/claude`.
- [ ] **Paso 6:** en `chequeos.yml`, después de «Pruebas de DNX Bot en CompraMeLaFoto», agregar un paso que corra `test:mcp` y `test:mcp-admin`. Hoy `test:mcp` no lo corre nadie en GitHub.
- [ ] **Paso 7:** `pnpm run test:mcp-admin && pnpm run test:mcp` → todo pasa. Commit: `Conector de admin: conexión propia`.

### Task 2: Endpoint y control de acceso

**Archivos:** crear `lib/mcp-admin/{load-admin,server}.ts`, `lib/mcp-admin/register-admin-tools.ts` (vacío), `app/api/mcp-admin/{route.ts,route.test.ts}`.

**Interfaces — produce:**
```ts
export type AdminUser = { id: number; role: "ADMIN" | "SUPER_ADMIN"; email: string };
export async function loadAdmin(userId: number, findUser?): Promise<AdminUser | null>;
export type AdminToolsContext = { prisma: PrismaClient; admin: AdminUser; tokenId: string; now: () => Date; consultar: Consultar | null };
export function registerAdminTools(server: McpServer, ctx: AdminToolsContext): void;
export function handleAdminMcpRequest(req: Request, deps): Promise<Response>;
```
`Consultar` se define en la Tarea 6; hasta entonces, declarar `type Consultar = (sql: string) => Promise<unknown>` en `consulta.ts`.

- [ ] **Paso 1: pruebas que fallan** (modelo: `app/api/mcp/route.test.ts`): apagado → 404 en POST, GET y OPTIONS; sin token → 401 y `WWW-Authenticate` con `/.well-known/oauth-protected-resource/api/mcp-admin`; token de fotógrafo → 401; admin fuera de la lista → 403; admin bloqueado → 403; quitarlo de la lista **después** de conectarse → 403 en el pedido siguiente; habilitado → `initialize` responde 200 con nombre `ComprameLaFoto Admin`.
- [ ] **Paso 2:** correr → fallan. **Paso 3:** implementar; reutilizar `MCP_ENDPOINT_CORS` y `wrapRegister`. `maxDuration = 30`. **Paso 4:** correr → pasan. Commit: `Conector de admin: endpoint y acceso`.

### Task 3: Tapar datos personales

**Archivos:** crear `lib/mcp-admin/tapar.ts` y `tapar.test.ts`.

**Interfaces — produce:**
```ts
export function taparDatos(texto: string | null, nombreCompleto?: string | null): string;
export function nombreDePila(nombre: string | null): string | null;   // null si trae "@", dígitos o coma
export function nombreFotografo(u: { id: number; name: string | null; companyName: string | null }): string;
```

- [ ] **Paso 1: pruebas que fallan:**
```ts
eq(taparDatos("escribime a ana.p+1@gmail.com.ar"), "escribime a [correo]");
eq(taparDatos("mi cel es +54 9 341 555-1234 gracias"), "mi cel es [teléfono] gracias");
eq(taparDatos("341 5551234"), "[teléfono]");
eq(taparDatos("DNI 30.123.456"), "DNI [documento]");
eq(taparDatos("dni: 30123456"), "dni: [documento]");
eq(taparDatos("pedido 8916 por $1.250.000 del 14/12/2026 10:30"), "pedido 8916 por $1.250.000 del 14/12/2026 10:30");
eq(taparDatos("pagué $ 45000 álbum 1901"), "pagué $ 45000 álbum 1901");
eq(taparDatos("mirá https://www.compramelafoto.com/descargas/abc123"), "mirá [enlace a www.compramelafoto.com]");
eq(taparDatos("Soy Ana Pérez, PEREZ", "Ana Pérez"), "Soy Ana [apellido], [apellido]"); // ignora tildes y mayúsculas
eq(nombreDePila("Ana Pérez"), "Ana"); eq(nombreDePila("ana@x.com"), null); eq(nombreDePila("Pérez, Ana"), null);
eq(nombreFotografo({ id: 7, name: "ana@x.com", companyName: null }), "Fotógrafo #7");
eq(nombreFotografo({ id: 7, name: "Ana Pérez", companyName: "Luz Estudio" }), "Ana Pérez (Luz Estudio) #7");
```
- [ ] **Paso 2:** correr → fallan. **Paso 3:** implementar en este orden: enlaces, correos, documentos, teléfonos (8 a 15 dígitos con separadores, sin `$` delante y que no sean fecha), apellidos de 3 letras o más. **Paso 4:** correr → pasan. Commit: `Conector de admin: tapar datos personales`.

### Task 4: Soporte y «qué necesita atención»

**Archivos:** crear `lib/mcp-admin/{soporte,urgente}.ts` y pruebas; modificar `register-admin-tools.ts`.

**Consume:** `taparDatos`, `nombreDePila`, `estadoReloj`, `createPrismaIncidentsPort`, `MP_PAYMENT_ANOMALY_AUDIT_EVENT_TYPES`, `historiaDeCaso`.

**Interfaces — produce:**
```ts
export type Gravedad = "grave" | "atencion" | "normal";
export function gravedadDeCaso(c: { status; createdAt: Date; slaDesde: Date | null; pedidoPagado: boolean; categoria: string | null }, now: Date): { gravedad: Gravedad; motivo: string };
export function estadisticasSoporte(filas, now): { abiertos; resueltos; medianaPrimeraRespuestaHs; medianaResolucionHs; motivos: Array<{ motivo; cantidad }>; vencidos };
export function ordenarUrgencias(items: Urgencia[]): Urgencia[];
```

- [ ] **Paso 1: pruebas que fallan.** `gravedadDeCaso`: abierto con pedido pagado → grave, motivo «hay un pedido pagado»; `PROBABLE_ERROR_CODIGO` → grave; abierto hace 73 h → grave, «lleva más de 3 días sin respuesta»; 25 h → atención; 2 h → normal; `WAITING_CUSTOMER` de 10 días → normal; `slaDesde` reciente en un caso viejo → cuenta desde `slaDesde`. `estadisticasSoporte`: medianas con número par e impar de casos, sin casos → `null`, y los mensajes internos o de `SISTEMA` no cuentan como primera respuesta. `ordenarUrgencias`: grave antes que atención y, a igual gravedad, primero lo más viejo.
- [ ] **Paso 2:** correr → fallan. **Paso 3:** implementar y registrar:
  - `casos_de_soporte({ estado?: "sin_resolver" | "resueltos" | "todos", limite?: 1..50 = 20 })`: número, antigüedad, gravedad y motivo, nombre de pila, asunto y resumen tapados.
  - `ver_caso({ numero })`: todo texto pasa por `taparDatos` con el nombre del solicitante; adjuntos solo como cantidad.
  - `estadisticas_de_soporte({ dias?: 1..365 = 30 })`.
  - `que_necesita_atencion()`: casos graves y de atención; `unreconciledPaidOrders(24)`; anomalías de Mercado Pago de 7 días, **sin** `MP_RECONCILIATION_ALBUM_FAILED_RECOVERED` ni `MP_RECONCILIATION_ALBUM_PAID_CORRECTED`, que ya se arreglaron solas; alertas de fraude abiertas; correos `FAILED`; trabajos con `stuck > 0`. Las impresiones pagadas en `CREATED` de entre 7 y 60 días van como **un solo renglón informativo** con la cantidad: hay 209 históricas sin actualizar y listarlas taparía lo importante. Si una fuente falla, el listado sale igual y dice cuál no se pudo leer.
- [ ] **Paso 4:** prueba de fuga: un caso con correo, teléfono, DNI y apellido en asunto, descripción, mensaje, nota y diagnóstico; ninguna de las cuatro herramientas devuelve esos valores. **Paso 5:** correr → pasan. Commit: `Conector de admin: soporte y urgencias`.

### Task 5: Ventas del día y fichas

**Archivos:** crear `lib/mcp-admin/{ventas,fichas}.ts` y pruebas; modificar `register-admin-tools.ts`.

**Interfaces — produce:** `rangoDelDia(fecha: string | undefined, now: Date): { start: Date; end: Date }` (día de Buenos Aires, `end` excluido).

- [ ] **Paso 1: pruebas que fallan.** `rangoDelDia("2026-12-22")` → `03:00Z` del 22 a `03:00Z` del 23; a las `2026-12-22T01:00Z`, «hoy» es el 21; fecha imposible → error claro. Si el día consultado es hoy, la comparación con la semana anterior corta a **la misma hora**. Los pedidos `isTest` y los impagos no suman.
- [ ] **Paso 2:** correr → fallan. **Paso 3:** implementar y registrar:
  - `ventas_del_dia({ fecha?: "AAAA-MM-DD" })`: monto, cantidad, comparación, 5 fotógrafos y 5 álbumes principales. Muestra los pedidos de álbum (`Order`: digitales, impresiones y videos), los pedidos de impresión sueltos (`PrintOrder` pagados, sin las copias `ALBUM_ORDER:`) y el total: sin esas copias son ventas distintas.
  - `ver_pedido({ numero, tipo?: "digital" | "impresion" = "digital" })`: estado, monto, pago, entrega, álbum, fotógrafo y casos asociados. `select` explícito, sin `buyer*` ni `customer*`.
  - `buscar_album({ texto })`: título, código exacto o número; hasta 10. `ver_album({ numero })`: selfie, vencimiento, prueba, visibilidad, escolar, cantidad de fotos, fotógrafo y ventas.
  - `buscar_fotografo({ texto })`: por nombre, estudio o número, solo roles `PHOTOGRAPHER` y `LAB_PHOTOGRAPHER`; hasta 10. Un texto con `@` responde «No busco por correo». `ver_fotografo({ numero })`.
- [ ] **Paso 4:** prueba de fuga: con filas falsas que traen `buyerEmail`, `email`, `phone`, `cuit` y `cbu`, ninguna respuesta los contiene. **Paso 5:** correr → pasan. Commit: `Conector de admin: ventas y fichas`.

### Task 6: Consulta libre

**Archivos:** crear `lib/mcp-admin/{vistas,consulta}.ts` y pruebas; `scripts/mcp-admin-vistas-sql.ts`; `scripts/mcp-admin-probar-rol.ts`; modificar `register-admin-tools.ts`.

**Interfaces — produce:**
```ts
export type Columna = { nombre: string; expr: string; descripcion: string };
export type Vista = { nombre: string; descripcion: string; desde: string; columnas: Columna[] };
export const VISTAS: readonly Vista[];
export function generarSqlVistas(): string;
export type Consultar = (sql: string) => Promise<{ filas: Record<string, unknown>[]; truncado: boolean }>;
export function crearConsultar(url: string): Consultar;
export function normalizarFila(fila): Record<string, unknown>;  // BigInt y Decimal → number; Date → "AAAA-MM-DD HH:mm"
export function limpiarSql(sql: string): string;                // saca ";" final y espacios
```

Las columnas de dinero terminan en `_pesos`. Las de fecha terminan en `_ar` y usan `("col" AT TIME ZONE 'UTC') AT TIME ZONE 'America/Argentina/Buenos_Aires'`.

| Vista | Tabla | Columnas de origen |
|---|---|---|
| `usuarios` | `User` | id, role, createdAt, lastLoginAt, isBlocked, city, province, country, `mpConnectedAt IS NOT NULL`, `emailVerifiedAt IS NOT NULL`; name y companyName **solo** si el rol es de fotógrafo o laboratorio y no contienen `@` |
| `albumes` | `Album` | id, userId, title, publicSlug, createdAt, eventDate, expiresAt, deletedAt, type, mode, city, schoolId, eventId, isPublic, isHidden, isTest, hiddenPhotosEnabled, digitalPhotoPriceCents, cleanupStatus |
| `pedidos` | `Order` | id, albumId, status, totalCents, platformCommissionCents, extensionSurchargeCents, currency, origin, isTest, createdAt, digitalDeliveredAt |
| `pedido_items` | `OrderItem` | id, orderId, photoId, productType, size, quantity, priceCents, subtotalCents |
| `pedidos_impresion` | `PrintOrder` | id, photographerId, labId, status, paymentStatus, orderType, total, platformCommission, currency, createdAt, statusUpdatedAt |
| `preventas` | `PreCompraOrder` | id, albumId, status, totalCents, isTest, createdAt |
| `packs` | `AlbumPack` | id, albumId, name, price, packType, availabilityPhase, isActive, createdAt |
| `fotos_por_dia` | `Photo` agrupada | albumId, día de Buenos Aires, cantidad, analizadas, con error |
| `videos` | `VideoAsset` | id, albumId, priceCents, sellEnabled, processingStatus, durationSeconds, createdAt |
| `casos_soporte` | `SupportTicket` + `SupportDiagnosis` | id, status, createdAt, resolvedAt, orderId, printOrderId, requesterRole, categoria |
| `extensiones` | `AlbumExtension` | id, albumId, daysAdded, requestedByRole, createdAt |
| `comisiones_organizador` | `OrganizerCommission` | id, albumId, orderId, amount, percentage, status, createdAt, paidAt |
| `visitas` | `FunnelVisit` | id, event, albumId, orderId, createdAt |
| `correos` | `SentEmailLog` | id, templateKey, status, albumId, createdAt |
| `cola_correos` | `EmailQueue` | id, status, attempts, createdAt, scheduledFor, sentAt |
| `uso_bot` | `BotUsageDaily` | platform, day, userId, messages, inputTokens, outputTokens, costMicroUsd |
| `analisis_fotos` | `PhotoAnalysisJob` | id, photoId, status, attempts, createdAt, updatedAt |

- [ ] **Paso 1: pruebas que fallan.**
  - Ningún `expr` contiene `*`, `mail`, `phone`, `buyer`, `customer`, `student`, `selfie`, `password`, `token`, `cuit`, `cbu`, `payout`, `address`, `birth`, `subject`, `description`, `notes`, `metadata`, salvo una lista explícita de excepciones (`"emailVerifiedAt" IS NOT NULL`, `inputTokens`, `outputTokens`).
  - `generarSqlVistas()`: empieza con `BEGIN;` y termina con `COMMIT;`, crea `SCHEMA IF NOT EXISTS clf_consulta`, hace `DROP VIEW IF EXISTS` y `CREATE VIEW` de cada una, y termina dando al rol `clf_consulta_ro` `USAGE` sobre el esquema y `SELECT` sobre sus vistas. No contiene contraseñas ni `GRANT … ON SCHEMA public`.
  - `limpiarSql("select 1;  ")` → `"select 1"`. `normalizarFila({ a: 5n })` → `{ a: 5 }`.
  - Con un cliente falso: la envoltura es `` SELECT * FROM (\n${sql}\n) AS q LIMIT 201 `` (el salto de línea hace que un `--` final no rompa); 201 filas → 200 y `truncado: true`; antes de la consulta se ejecutan `SET TRANSACTION READ ONLY` y `SET LOCAL statement_timeout = '10s'` en la misma transacción.
  - Sin `CLF_ADMIN_MCP_RO_DATABASE_URL`, `consultar` responde «La consulta libre no está configurada» y las demás herramientas funcionan.
- [ ] **Paso 2:** correr → fallan. **Paso 3:** implementar. El cliente es un `PrismaClient` aparte con `datasourceUrl` y `connection_limit=1`, guardado a nivel de módulo; usa `$queryRawUnsafe`, que rechaza varias sentencias. Los errores de SQL **sí** se devuelven (primera línea, hasta 300 caracteres) para que Claude corrija la consulta. Se registra el SQL con `console.info("[mcp-admin] consulta", …)`, sin resultados. La respuesta se corta en 50.000 caracteres.
- [ ] **Paso 4:** registrar `que_datos_hay()` y `consultar({ sql, para_que })`. La descripción de `consultar` indica: excluir `es_prueba`, `estado = 'PAID'` para ventas, montos en pesos enteros y mirar antes `que_datos_hay`.
- [ ] **Paso 5:** `scripts/mcp-admin-vistas-sql.ts` imprime el SQL. `scripts/mcp-admin-probar-rol.ts` se conecta con `CLF_ADMIN_MCP_RO_DATABASE_URL` y sale con error si alguna de estas **no** falla: leer `public."User"`, `public."Order"` y `public."SupportTicket"`; `INSERT`, `UPDATE` y `DELETE` sobre una vista; `CREATE TABLE`; `CREATE TEMP TABLE`. Además lee una fila de cada vista.
- [ ] **Paso 6:** correr → pasan. Commit: `Conector de admin: consulta libre de solo lectura`.

### Task 7: Los cinco cambios

**Archivos:** crear `lib/mcp-admin/{confirmacion,cambios}.ts` y pruebas; modificar `register-admin-tools.ts`.

**Interfaces — produce:**
```ts
export type Etapa = 1 | 2;
export function crearCodigo(p: { herramienta: string; userId: number; tokenId: string; datos: unknown; antes: unknown; etapa: Etapa; venceEn: number }): string; // `${venceEn en base 36}.${etapa}.${12 hex}`
export function verificarCodigo(codigo: string, p: /* lo mismo sin etapa ni venceEn */, now: Date): { ok: true; etapa: Etapa } | { ok: false; motivo: "vencido" | "distinto" };
export type Cambio<I> = {
  nombre: string; accion: string; entidad: "Album" | "User"; esquema: z.ZodRawShape;
  leer(i: I): Promise<{ id: number; antes: Record<string, unknown>; dobleConfirmacion: boolean; resumen: string } | { error: string }>;
  aplicar(tx, i: I, antes): Promise<{ despues: Record<string, unknown> }>;
  luego?(i: I): Promise<string | null>;
  mensaje(i: I): string;
};
```
`tokenId` entra en el hash y nunca se le muestra a Claude, así que no puede inventar un código. `antes` también entra: si algo cambió en el medio, el código no coincide.

| Herramienta | Datos | `accion` | Efecto |
|---|---|---|---|
| `cambiar_seguridad_selfie` | `album`, `encender` | `MCP_ALBUM_SELFIE` | `hiddenPhotosEnabled` |
| `extender_vencimiento_album` | `album`, `dias` 1..365 | `MCP_ALBUM_VENCIMIENTO` | `expiresAt` = máximo entre hoy y el vencimiento actual, más `dias` |
| `marcar_album_de_prueba` | `album`, `de_prueba` | `MCP_ALBUM_PRUEBA` | `isTest` |
| `bloquear_usuario` | `usuario` | `MCP_BLOCK_USER` | `isBlocked`, `blockedAt`, `blockedReason` = `motivo` |
| `desbloquear_usuario` | `usuario` | `MCP_UNBLOCK_USER` | `isBlocked` false; los otros dos en `null` |

Todas piden además `motivo` (3 a 300 caracteres) y aceptan `confirmar` y `codigo`. `album` y `usuario` son **números**, nunca texto.

- [ ] **Paso 1: pruebas que fallan.**
  - `confirmacion`: a los 9 min vale y a los 11 → `vencido`; otro `tokenId`, otro usuario, otros datos u otro `antes` → `distinto`; basura → `distinto`; cambiar a mano la etapa o el vencimiento → `distinto`.
  - Flujo: sin `confirmar` no escribe nada; con el código escribe una vez y repetir el mismo código no vuelve a escribir.
  - Selfie: apagarla en un álbum con `schoolId` pide dos confirmaciones; en uno común, una; encenderla, siempre una. El resumen de apagar dice cuántas fotos quedan a la vista y si es escolar. Encender llama a `ensureAlbumPhotosQueuedForHiddenMode`; si eso falla, el cambio queda hecho y el mensaje lo avisa.
  - Vencimiento: los datos escritos son **exactamente** `{ expiresAt }`: ni `expirationExtensionDays` (activa el recargo), ni `isHidden`, ni `albumInterest`. Vencido hace 10 días + 30 → 30 días desde hoy. Si el álbum está oculto, el resumen lo dice. Con `deletedAt` cargado, o `cleanupStatus` en `PROCESSING` o empezando con `COMPLETED` → no se puede, y explica que las fotos ya se borraron o se están borrando.
  - Usuarios: no se puede bloquear a uno mismo ni a otro `ADMIN`/`SUPER_ADMIN`. El resumen no muestra el correo; para un cliente dice `Usuario #id`.
  - Si ya está como se pide → «Ya estaba así», sin código ni historial.
  - `AdminLog`: `actorId`, `actorRole`, `entity`, `entityId`, `action`, `beforeData`, `afterData`, `description` = `Desde Claude: ${motivo}` y `userAgent` = `Claude (conector de admin)`. Si falla el historial, **no** queda hecho el cambio.
- [ ] **Paso 2:** correr → fallan. **Paso 3:** implementar. El cambio y `adminLog.create` van en un mismo `prisma.$transaction`, que vuelve a leer la fila y compara con `antes`. No usar `logAdminAction`. Registrar con `readOnlyHint: false, destructiveHint: true`. **Paso 4:** correr → pasan. Commit: `Conector de admin: cambios con confirmación`.

### Task 8: Verificación y publicación

- [ ] **Paso 1:** `pnpm run test:mcp-admin && pnpm run test:mcp`, chequeo de tipos de la app y `git diff --stat origin/main`, que no debe listar archivos de las carpetas congeladas.
- [ ] **Paso 2:** abrir el PR y esperar el CI verde.
- [ ] **Paso 3 (con el OK de Daniel):** en la base de producción de CLF (`divine-hall-10689679`, rama `production`), crear por SQL el rol `clf_consulta_ro` con `LOGIN`, `NOINHERIT` y `CONNECTION LIMIT 5`, sin sumarlo a `neon_superuser`. La contraseña se genera localmente y no se muestra. Después ejecutar el SQL de las vistas. No se quita `TEMPORARY` a `PUBLIC`: la consulta libre no puede crear tablas y el cambio afectaría a otros roles.
- [ ] **Paso 4:** `scripts/mcp-admin-probar-rol.ts` contra producción → todas las comprobaciones pasan. Si una falla, no seguir.
- [ ] **Paso 5 (con el OK de Daniel):** cargar en Vercel, solo en producción: `CLF_ADMIN_MCP_RO_DATABASE_URL` (sensible), `CLF_ADMIN_MCP_USER_IDS=1` y `CLF_ADMIN_MCP_ENABLED=1`. Fusionar y publicar solo ComprameLaFoto.
- [ ] **Paso 6:** comprobar en producción: `/api/mcp-admin` sin token → 401; los `.well-known` nuevos → 200; `/api/mcp` sigue igual.
- [ ] **Paso 7:** Daniel lo agrega en claude.ai con `https://www.compramelafoto.com/api/mcp-admin`, entrando con la cuenta `cuart.daniel`. Probar: «¿qué necesita atención?», «¿cuántos fotógrafos hay registrados?» (al 22/12, 1.508 con rol `PHOTOGRAPHER`) y un cambio de ida y vuelta en un álbum de prueba. Repetir una pregunta desde el teléfono.
