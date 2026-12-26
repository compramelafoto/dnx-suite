# CLF internacional: cobro con Wompi en Colombia — Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que un fotógrafo con país Colombia pueda conectar su propia cuenta de Wompi (Nequi, PSE, Bancolombia, tarjeta) además de Mercado Pago, que el comprador elija con cuál pagar, y que la entrega y la comisión del saldo sean las mismas.

**Architecture:** Wompi se suma como tercer medio de la cuenta de cobro propia (`ClfIntlCollectionAccount.provider = "WOMPI_OWN"`); un fotógrafo puede tener una cuenta ACTIVE por medio. El comprador elige el medio en el resumen de compra y el pedido guarda la elección en `checkoutPaymentSource`. Al ir a pagar con Wompi, `ensureAlbumOrderMpPreference` deriva a `ensureIntlWompiCheckout`, que arma la dirección del Web Checkout de Wompi y registra el intento. El pago se confirma consultando a Wompi (al volver y con un cron cada 5 min) y una función común marca pagado una sola vez y reutiliza `runAlbumOrderPaidSideEffects` + `applyIntlCommission`.

**Tech Stack:** Next.js (app router, leer `node_modules/next/dist/docs/` antes de crear páginas/rutas), Prisma + Postgres (Neon), pruebas `node:test` + `node:assert/strict` corridas con tsx.

**Spec:** `docs/superpowers/specs/2026-12-17-clf-cobro-wompi-colombia-design.md`

## Global Constraints

- Directorio de la app: `apps/compramelafoto`. Rutas de este plan son relativas a ella salvo `packages/db/...`.
- Pruebas: `ROOT=/Users/danielcuart/Desktop/PROGRAMACIONES/dnx-suite; $ROOT/packages/payments/node_modules/.bin/tsx --tsconfig ./tsconfig.test.json --test <archivos>`.
- Interruptor: `CLF_INTL_WOMPI_ENABLED` (vale `"true"` para encender); apagado en producción hasta la prueba con claves sandbox.
- Medio nuevo: `"WOMPI_OWN"`. Colombia admite Mercado Pago y Wompi; una cuenta ACTIVE **por fotógrafo y medio**; el comprador elige si hay más de uno. En la elección del comprador, Wompi va primero en Colombia.
- Etiquetas para el comprador (texto fijo): Wompi «Nequi, PSE, Bancolombia o tarjeta»; Mercado Pago «Mercado Pago (tarjeta, saldo de Mercado Pago)».
- Bases de Wompi: `https://production.wompi.co/v1` (PROD) y `https://sandbox.wompi.co/v1` (TEST). Checkout: `https://checkout.wompi.co/p/`.
- Monto a Wompi: `amount-in-cents = order.totalCents` (COP ya se guarda en centavos). Moneda `COP`.
- Referencia por intento: `clf-{orderId}-{n}` con n = 1, 2, …
- Bloqueo de reintento: 30 minutos desde el último intento PENDING. Ventana de consulta: 48 h desde el intento.
- Mensaje de bloqueo (texto fijo): «Tu pago anterior todavía se está confirmando con el banco. Esperá unos minutos y revisá tu correo antes de volver a pagar.»
- Claves y secretos de Wompi nunca en logs ni en respuestas; solo se descifran en el servidor.
- Textos para fotógrafos y compradores de Colombia en «tú», como el correo de bienvenida internacional actual.
- Migración aditiva, aplicada a mano antes del deploy.
- Al cambiar comportamiento: actualizar `lib/bot/guia/conocimiento.ts` y correr `pnpm --filter compramelafoto test:bot` (base: 974 pasan; 29 archivos no cargan por `@repo/dnx-bot`, preexistente).
- Typecheck de archivos tocados: tsconfig temporal que extiende `./tsconfig.json` con include `next-env.d.ts`, `types/**/*.d.ts` y los archivos; `node --max-old-space-size=11264 $ROOT/node_modules/typescript/bin/tsc -p <tmp>`; confirmar con un error puesto a propósito que tsc no murió en silencio.

## Review Focus

1. Comprador que vuelve a «Pagar» con un intento PSE pendiente → no se abre otro intento antes de 30 min (Task 7).
2. Dos intentos aprobados del mismo pedido → se entrega una vez, el segundo queda `DUPLICATE` y se avisa al fotógrafo (Task 8).
3. Monto o moneda de la transacción distintos del pedido → no se confirma y se registra el motivo (Task 8).
4. Fotógrafo que desconecta Wompi con pedidos pendientes → esos pedidos se siguen confirmando con la cuenta guardada en el pedido (Task 6 y 8).
5. Pedido Wompi pendiente en la revisión diaria de Mercado Pago → la revisión lo ignora (Task 9).
6. Pedido ya pagado con Wompi que después recibe una aprobación de Mercado Pago (o al revés) → no se entrega ni se cobra comisión de nuevo; se avisa al fotógrafo para devolver (Task 8).

---

### Task 1: Datos (migración y esquema)

**Files:**
- Modify: `packages/db/prisma/schema.prisma` (enum `CheckoutPaymentSource` ~línea 7430, enum `DnxPaymentProvider` ~12972, comentario de `ClfIntlCollectionAccount.provider` ~29296, modelo nuevo al final del bloque internacional)
- Create: `packages/db/prisma/migrations/20270330090000_clf_intl_wompi/migration.sql`

**Interfaces:**
- Produces: índice único parcial `ClfIntlCollectionAccount_one_active_per_user_provider` sobre `("userId","provider") WHERE "status" = 'ACTIVE'` (reemplaza `ClfIntlCollectionAccount_one_active_per_user`); `CheckoutPaymentSource.WOMPI`; `DnxPaymentProvider.WOMPI`; modelo `ClfWompiAttempt { id String @id @default(cuid()); orderId Int; attemptNumber Int; reference String @unique; amountInCents Int; status String @default("PENDING") /* PENDING | APPROVED | DECLINED | VOIDED | ERROR | DUPLICATE | EXPIRED */; wompiTransactionId String? @unique; collectionAccountId String; createdAt DateTime @default(now()); checkedAt DateTime?; @@index([orderId]); @@index([status, createdAt]) }`.

Decisión del plan (difiere del diseño, misma intención): en lugar de `Order.paymentProvider`, se usa el campo que ya existe `Order.checkoutPaymentSource` con el valor nuevo `WOMPI`; los datos del intento viven en `ClfWompiAttempt`.

- [ ] **Step 1:** Agregar los dos valores de enum, el modelo y el comentario `/// "MERCADOPAGO_OWN" | "PAYPAL_OWN" | "WOMPI_OWN"`.
- [ ] **Step 2:** Escribir `migration.sql`: `DROP INDEX IF EXISTS "ClfIntlCollectionAccount_one_active_per_user"; CREATE UNIQUE INDEX IF NOT EXISTS "ClfIntlCollectionAccount_one_active_per_user_provider" …;` `ALTER TYPE "CheckoutPaymentSource" ADD VALUE IF NOT EXISTS 'WOMPI';`, `ALTER TYPE "DnxPaymentProvider" ADD VALUE IF NOT EXISTS 'WOMPI';`, `CREATE TABLE "ClfWompiAttempt" …` con los índices únicos y comunes del modelo.
- [ ] **Step 3:** Generar el cliente (`pnpm --filter @repo/db exec prisma generate` o el comando del paquete) y comprobar que compila.
- [ ] **Step 4:** Commit «Agregar los datos para cobrar con Wompi».

### Task 2: Secreto, bóveda e interruptor

**Files:**
- Modify: `lib/international/collection-secret.ts`, `lib/international/collection-vault.ts`, `lib/international/flag.ts`
- Test: `lib/international/collection-secret.test.ts`, `lib/international/collection-vault.test.ts`, `lib/international/flag.test.ts` (crear si no existe)

**Interfaces:**
- Produces:
  - `IntlCollectionProvider = "MERCADOPAGO_OWN" | "PAYPAL_OWN" | "WOMPI_OWN"`
  - `IntlCollectionSecret` suma `{ provider: "WOMPI_OWN"; publicKey: string; privateKey: string; integritySecret: string }`
  - `isWompiEnabled(env?: Record<string, string|undefined>): boolean` y `WOMPI_ENV_VAR = "CLF_INTL_WOMPI_ENABLED"`
  - `credentialProviderFor(p: IntlCollectionProvider): "MERCADOPAGO" | "PAYPAL" | "WOMPI"` exportada desde `collection-vault.ts`

- [ ] **Step 1: Pruebas que fallan**
  - `cleanCollectionSecret({provider:"WOMPI_OWN", publicKey:" pub_prod_x ", privateKey:"prv_prod_y", integritySecret:"prod_integrity_z"})` → los tres recortados; si falta uno → `null`.
  - `validateCollectionSecret(wompi PROD con pub_test_…)` → mensaje que contiene «clave de prueba»; PROD con `pub_prod_`/`prv_prod_` → `null`; TEST con `pub_test_`/`prv_test_` → `null`; clave privada sin `prv_` → mensaje que contiene «clave privada».
  - `collectionSecretLast4(wompi)` → últimos 4 de `publicKey`.
  - `credentialProviderFor("WOMPI_OWN") === "WOMPI"`, `("PAYPAL_OWN") === "PAYPAL"`, `("MERCADOPAGO_OWN") === "MERCADOPAGO"`.
  - `isWompiEnabled({CLF_INTL_WOMPI_ENABLED:"true"}) === true`; `{}` → false; `"1"` → false.
- [ ] **Step 2:** Correr y ver que fallan.
- [ ] **Step 3:** Implementar. El secreto de integridad solo se valida no vacío (su prefijo se confirma en Task 3).
- [ ] **Step 4:** Correr y ver que pasan, junto con las pruebas existentes de esos archivos.
- [ ] **Step 5:** Commit «Guardar las claves de Wompi del fotógrafo».

### Task 3: Cliente de Wompi

**Files:**
- Create: `lib/international/wompi.ts`
- Test: `lib/international/wompi.test.ts`

**Interfaces:**
- Produces:
  - `wompiApiBase(env: IntlPaymentsEnvironment): string`
  - `wompiIntegritySignature(p: { reference: string; amountInCents: number; currency: "COP"; integritySecret: string }): string` (hex SHA-256)
  - `buildWompiCheckoutUrl(p: { publicKey: string; reference: string; amountInCents: number; signature: string; redirectUrl: string }): string`
  - `type WompiTransaction = { id: string; reference: string; status: "PENDING" | "APPROVED" | "DECLINED" | "VOIDED" | "ERROR"; amountInCents: number; currency: string }`
  - `getWompiTransaction(id: string, p: { env: IntlPaymentsEnvironment; publicKey: string }, fetchImpl?: typeof fetch): Promise<WompiTransaction | null>`
  - `findWompiTransactionsByReference(reference: string, p: { env: IntlPaymentsEnvironment; privateKey: string }, fetchImpl?: typeof fetch): Promise<WompiTransaction[]>`
  - `getWompiMerchant(publicKey: string, env: IntlPaymentsEnvironment, fetchImpl?: typeof fetch): Promise<{ ok: true; name: string } | { ok: false; reason: "INVALID_CREDENTIALS" | "PROVIDER_UNAVAILABLE" }>`
  - `checkWompiPrivateKey(privateKey: string, env: IntlPaymentsEnvironment, fetchImpl?: typeof fetch): Promise<"OK" | "INVALID" | "UNAVAILABLE">`

- [ ] **Step 0: Confirmar contra docs.wompi.co (Colombia)** antes de escribir código, y anotar en el encabezado de `wompi.ts` con la fecha: fórmula exacta de la firma de integridad (orden de campos; diseño: `reference + amountInCents + currency + integritySecret`); nombres de parámetros del Web Checkout; forma de las respuestas de `/merchants/{publicKey}`, `/transactions/{id}` y `/transactions?reference=` (si piden `Authorization: Bearer`); qué consulta prueba la clave privada sin efectos; prefijo del secreto de integridad; monto mínimo por transacción. Si algo difiere del diseño, se sigue la documentación y se anota.
- [ ] **Step 1: Pruebas que fallan** (con `fetchImpl` falso, sin red)
  - firma: un caso con valores fijos que dé el hash esperado calculado con `crypto.createHash("sha256")` sobre la concatenación documentada.
  - `buildWompiCheckoutUrl` contiene `public-key=`, `currency=COP`, `amount-in-cents=`, `reference=`, `signature%3Aintegrity=` (o `signature:integrity=`), `redirect-url=` codificado.
  - `getWompiTransaction`: 200 con `data` → objeto mapeado (`amount_in_cents` → `amountInCents`); 404 → `null`; error de red → lanza.
  - `getWompiMerchant`: 200 → `{ok:true,name}`; 401/404 → `INVALID_CREDENTIALS`; 500 → `PROVIDER_UNAVAILABLE`.
  - `checkWompiPrivateKey`: 200 → `"OK"`; 401 → `"INVALID"`; 500 → `"UNAVAILABLE"`.
- [ ] **Step 2:** Correr y ver que fallan. **Step 3:** Implementar (timeout 10 s como `collection-check.ts`). **Step 4:** Ver que pasan. **Step 5:** Commit «Agregar el cliente de Wompi».

### Task 4: Varios medios por fotógrafo (acceso, prueba de claves, conexión, adelanto)

**Files:**
- Modify: `lib/international/countries.ts`, `lib/international/collection-access.ts`, `lib/international/collection-check.ts`, `lib/international/collection-account-service.ts`
- Test: `lib/international/countries.test.ts`, `lib/international/collection-access.test.ts`, `lib/international/collection-check.test.ts`

**Interfaces:**
- Consumes: Task 2 (`WOMPI_OWN`, `isWompiEnabled`), Task 3 (`getWompiMerchant`, `checkWompiPrivateKey`).
- Produces:
  - `SupportedCountry.altProviders?: CollectionProvider[]`; `CO` con `altProviders: ["WOMPI_OWN"]`; `CollectionProvider` suma `"WOMPI_OWN"`.
  - `resolveCollectionAccess(input: { enabled: boolean; countryCode: string | null; wompiEnabled?: boolean })` → `available: true` suma `providers: IntlCollectionProvider[]` (principal primero; `WOMPI_OWN` solo si `wompiEnabled`). `provider` se mantiene = principal.
  - `toProvider(value: string): IntlCollectionProvider` reconoce los tres (exportada; `getActiveCollectionAccount` y la vista la usan en lugar de sus mapeos propios).
  - Aviso de la vista: si `!access.providers.includes(row.provider)` → mismo mensaje de hoy.
  - `PROVIDER_NAMES.WOMPI_OWN = "Wompi"`; `checkFailureMessage(..., "WOMPI_OWN")` con mensajes para Wompi.
  - Una cuenta ACTIVE por medio: `findActiveAccount(userId, provider?)`; `connectCollectionAccount` desactiva solo la ACTIVE del mismo medio; `disconnectCollectionAccount(userId: number, provider: IntlCollectionProvider)`; `recheckCollectionAccount(userId, provider)`.
  - `getCollectionState(userId)` → `{ access, accounts: CollectionAccountView[] }` (una por medio conectado; reemplaza `account`). Las rutas de `app/api/fotografo/cobros-internacionales/*` reciben `provider` donde haga falta.
  - `getActiveCollectionAccounts(userId: number): Promise<Array<{ id; provider; environment; credentialId }>>` (reemplaza `getActiveCollectionAccount`; dejar un envoltorio si otros lo usan).

- [ ] **Step 1: Pruebas que fallan**
  - `resolveCollectionAccess({enabled:true,countryCode:"CO",wompiEnabled:true}).providers` deep-equal `["MERCADOPAGO_OWN","WOMPI_OWN"]`; con `wompiEnabled:false` → `["MERCADOPAGO_OWN"]`; `"PE"` → `["MERCADOPAGO_OWN"]`; `"ES"` → `["PAYPAL_OWN"]`.
  - `toCollectionAccountView` con fila `WOMPI_OWN`, acceso CO con Wompi → `provider:"WOMPI_OWN"`, `warning: null` (con `accountCountryCode:"CO"`).
  - misma fila con acceso PE → `warning` contiene «no corresponde a Perú».
  - Conectar Wompi con Mercado Pago ya conectado: la cuenta de Mercado Pago sigue ACTIVE (prueba del servicio con prisma falso, o de la función pura que decide qué desactivar: `accountsToDeactivate(active: Array<{id;provider}>, provider) → ids del mismo medio`).
  - `checkCollectionSecret(wompi)` con fetch falso: comercio OK + clave privada OK → `{ok:true, accountLabel: <nombre>, accountCountryCode:"CO", accountId: <publicKey>}`; comercio 401 → `INVALID_CREDENTIALS`; privada `INVALID` → `INVALID_CREDENTIALS`.
- [ ] **Step 2:** Ver que fallan. **Step 3:** Implementar. En `connectCollectionAccount`: aceptar `secret.provider` si está en `access.providers`; `ensureAdvanceGranted` corre si el medio es `MERCADOPAGO_OWN` o `WOMPI_OWN`. `resolveAccessForUser` pasa `wompiEnabled: isWompiEnabled()`.
- [ ] **Step 4:** Ver que pasan, más todas las de `lib/international`. **Step 5:** Commit «Permitir conectar Wompi junto a Mercado Pago en Colombia».

### Task 5: Pantalla de cobros internacionales

**Files:**
- Modify: `components/fotografo/CobrosInternacionalesSection.tsx`, `components/fotografo/IntlCollectionInstructions.tsx`, la ruta GET que alimenta la sección (`app/api/fotografo/cobros-internacionales/route.ts` o la que use `getCollectionState`) para incluir `providers`.
- Modify: donde estén `MP_CONNECT_STEPS` / `PAYPAL_CONNECT_STEPS` (probablemente `lib/international/intl-help.ts`): agregar `WOMPI_CONNECT_STEPS`.
- Test: `lib/international/intl-help.test.ts`

**Interfaces:**
- Consumes: Task 4 (`access.providers` y `accounts` en el estado; POST de conexión con `provider: "WOMPI_OWN"` y los tres campos; desconectar con `provider`).
- Produces: `WOMPI_CONNECT_STEPS: string[]` (pasos: crear cuenta en comercios.wompi.co como «Independiente» con cédula y RUT; activar el comercio y vincular cuenta bancaria o Nequi; en «Desarrolladores» copiar llave pública, llave privada y secreto de integridad; pegarlos aquí).

- [ ] **Step 1: Prueba que falla:** `WOMPI_CONNECT_STEPS.length >= 4` y alguno contiene «Independiente» y alguno «integridad».
- [ ] **Step 2:** Ver que falla. **Step 3:** Implementar la lista y la pantalla:
  - una tarjeta por medio de `access.providers` («Mercado Pago» y «Wompi: Nequi, PSE, Bancolombia y tarjeta»), cada una con estado «Conectada · …1234» o «Sin conectar», botón «Conectar» / «Desconectar» y sus pasos.
  - arriba, con más de un medio: «Puedes conectar uno o los dos. Si conectas los dos, quien compra elige con cuál pagar.»
  - campos de Wompi: «Llave pública», «Llave privada», «Secreto de integridad» (los dos últimos tipo password).
  - al tocar «Desconectar» con pedidos Wompi pendientes (intentos PENDING de menos de 48 h): «Tienes pagos esperando confirmación; se seguirán confirmando aunque desconectes.»
- [ ] **Step 4:** Ver que pasa; typecheck de los archivos tocados. **Step 5:** Commit «Mostrar Wompi en Cobros internacionales».

### Task 6: Cobrador del pedido internacional

**Files:**
- Modify: `lib/international/intl-collector-token.ts`, `lib/international/intl-order.ts`, `lib/international/intl-order-service.ts`
- Test: `lib/international/intl-collector-token.test.ts`, `lib/international/intl-order.test.ts`

**Interfaces:**
- Consumes: Task 2, Task 4 (`getActiveCollectionAccount` con `WOMPI_OWN`).
- Produces:
  - `type IntlCollector = { provider: "MERCADOPAGO_OWN"; accountId: string; accessToken: string } | { provider: "WOMPI_OWN"; accountId: string; environment: IntlPaymentsEnvironment; secret: Extract<IntlCollectionSecret, { provider: "WOMPI_OWN" }> }`
  - `resolveIntlCollectors(userId: number | null | undefined, deps?: IntlCollectorTokenDeps): Promise<IntlCollector[]>` (misma regla de entorno y «nunca tira» que hoy: ante error de una cuenta, la omite; `WOMPI_OWN` solo si `isWompiEnabled()`). Orden: `WOMPI_OWN` primero.
  - `resolveIntlCollectorToken` queda como envoltorio: `accessToken` del cobrador Mercado Pago de la lista, o null.
  - `intlPaymentOptions(collectors: IntlCollector[], albumCurrency: string): Array<{ provider: IntlCollectionProvider; label: string }>` — solo los que cobran en la moneda del álbum (Wompi: COP), con las etiquetas de Global Constraints.
  - `pickIntlProvider(options, requested?: string | null): IntlCollectionProvider | null` — el pedido si está entre las opciones; si no viene y hay una sola opción, esa; si no, null (la ruta responde 400 «Elige cómo quieres pagar»).
  - `resolveWompiCollectorByAccountId(accountId: string): Promise<IntlCollector & { provider: "WOMPI_OWN" } | null>` — lee la cuenta por id **aunque esté INACTIVE** (para confirmar pedidos ya creados).
  - `canSellIntl` renombra `mpConnected` → `collectorConnected` y `mpCurrency` → `collectorCurrency` (Wompi = `"COP"`); bloques `NO_MP` / `MP_COUNTRY_MISMATCH` se mantienen por compatibilidad de textos.
  - `createIntlAlbumOrder` recibe `intlPaymentProvider?: string` (lo manda el resumen) y crea el pedido con `checkoutPaymentSource` `MERCADO_PAGO` o `WOMPI` según `pickIntlProvider`.
  - Datos públicos del álbum: el endpoint que ya alimenta el resumen de compra (`app/a/[id]/comprar/resumen/page.tsx`) suma `intlPaymentOptions` (sin claves).
  - `resolveWompiCollectorByAccountId` se usa en Tasks 8 y 9 con `ClfWompiAttempt.collectionAccountId`.

- [ ] **Step 1: Pruebas que fallan**
  - `resolveIntlCollectors` con cuentas activas MP y Wompi y flag encendido → dos cobradores, Wompi primero; flag apagado → solo MP; `resolveIntlCollectorToken` con solo Wompi → `null`.
  - `intlPaymentOptions([mp, wompi], "COP")` → dos opciones, Wompi primero; con `"USD"` → solo MP.
  - `pickIntlProvider([mp, wompi], "WOMPI_OWN") === "WOMPI_OWN"`; `([mp, wompi], null) === null`; `([mp], null) === "MERCADOPAGO_OWN"`; `([mp], "WOMPI_OWN") === null`.
  - `canSellIntl({…, collectorConnected:true, collectorCurrency:"COP", albumCurrency:"COP"})` → ok; `albumCurrency:"USD"` → `MP_COUNTRY_MISMATCH`.
- [ ] **Step 2:** Ver que fallan. **Step 3:** Implementar y adaptar `createIntlAlbumOrder` (para Wompi no llamar `mpAccountCurrency`; `canSellIntl` con `collectorConnected = options.length > 0`). **Step 4:** Ver que pasan (todo `lib/international`). **Step 5:** Commit «Crear pedidos internacionales con el medio que elige el comprador».

### Task 7: Elección del comprador e ir a pagar con Wompi (intentos y bloqueo)

**Files:**
- Create: `lib/international/intl-wompi-checkout.ts`
- Modify: `lib/mercadopago/album-order-mp-preference.ts` (al comienzo de la rama `shouldUseIntlFlow`)
- Test: `lib/international/intl-wompi-checkout.test.ts`

**Interfaces:**
- Consumes: Task 1 (`ClfWompiAttempt`), Task 3, Task 6.
- Produces:
  - `WOMPI_RETRY_BLOCK_MS = 30 * 60 * 1000`
  - `decideWompiCheckout(p: { attempts: Array<{ attemptNumber: number; status: string; createdAt: Date }>; now: Date }): { action: "NEW"; attemptNumber: number } | { action: "BLOCKED" } | { action: "ALREADY_PAID" }`
  - `ensureIntlWompiCheckout(order: { id: number; totalCents: number; currency: string; pricingSnapshot: unknown; status: string }, deps?): Promise<{ ok: true; initPoint: string } | { ok: false; error: string; code: "WOMPI_RETRY_BLOCKED" | "INTL_SALE_PAUSED" | "ALREADY_PAID"; httpStatus: 409 }>`
  - En `ensureAlbumOrderMpPreference`: si `order.checkoutPaymentSource === "WOMPI"` → `return ensureIntlWompiCheckout(order)`. Si es `MERCADO_PAGO` y el pedido tiene un intento Wompi PENDING de menos de 30 min → mismo bloqueo `WOMPI_RETRY_BLOCKED` (el freno cubre los dos medios).
  - `switchIntlPaymentProvider(orderId: number, provider: IntlCollectionProvider): Promise<{ ok: true } | { ok: false; code: "WOMPI_RETRY_BLOCKED" | "NOT_AVAILABLE" | "ALREADY_PAID" }>` — para reintentar con otro medio; actualiza `checkoutPaymentSource`.

**Pantallas del comprador** (en esta misma tarea):
- `app/a/[id]/comprar/resumen/page.tsx`: con `intlPaymentOptions.length > 1`, elección «¿Cómo quieres pagar?» (radio) antes del botón; botón deshabilitado sin elección; manda `intlPaymentProvider` en el POST. Con una opción, sin cambios.
- `app/pago/reintentar/[orderId]/page.tsx` y la ruta `app/api/payments/mp/retry-payment/route.ts`: la misma elección; el reintento recibe `provider` y llama `switchIntlPaymentProvider` antes de armar el pago.
- Mensaje de bloqueo: el texto fijo de Global Constraints.

- [ ] **Step 1: Pruebas que fallan** (`decideWompiCheckout`)
  - sin intentos → `NEW` con 1.
  - último PENDING creado hace 10 min → `BLOCKED`.
  - último PENDING creado hace 31 min → `NEW` con 2.
  - último DECLINED hace 2 min → `NEW` con 2.
  - algún intento APPROVED → `ALREADY_PAID`.
  - pedido `MERCADO_PAGO` con intento Wompi PENDING de hace 5 min → `WOMPI_RETRY_BLOCKED` (prueba de la función pura `wompiBlocksAnyPayment(attempts, now): boolean`).
  - `ensureIntlWompiCheckout` con deps falsos: `NEW` → crea intento `clf-{id}-{n}` con `amountInCents = totalCents` y devuelve `initPoint` que empieza con `https://checkout.wompi.co/p/` y contiene la firma; `BLOCKED` → `code:"WOMPI_RETRY_BLOCKED"` y el mensaje fijo de Global Constraints; cobrador `null` → `INTL_SALE_PAUSED`.
- [ ] **Step 2:** Ver que fallan. **Step 3:** Implementar. `redirectUrl = ${baseUrl}/pago/wompi/retorno?orderId=${id}` con la base pública del sitio que ya use el proyecto (buscar `NEXT_PUBLIC_APP_URL` o equivalente). El cobrador es la cuenta Wompi ACTIVE del fotógrafo al crear el intento; su id queda en `ClfWompiAttempt.collectionAccountId` y de ahí la toman la confirmación y el barrido aunque después se desconecte.
- [ ] **Step 4:** Ver que pasan, más las pruebas existentes de `lib/mercadopago`. **Step 5:** Commit «Dejar que el comprador elija Wompi o Mercado Pago y llevarlo a pagar».

### Task 8: Confirmar el pago

**Files:**
- Create: `lib/international/intl-wompi-confirm.ts`
- Create: `app/pago/wompi/retorno/page.tsx` (+ componente cliente que refresca), `app/api/payments/wompi/estado/route.ts`
- Test: `lib/international/intl-wompi-confirm.test.ts`

**Interfaces:**
- Consumes: Task 3 (`getWompiTransaction`, `findWompiTransactionsByReference`), Task 6 (`resolveWompiCollectorByAccountId`), `runAlbumOrderPaidSideEffects` (`lib/mercadopago/finalize-album-order-mp-approved.ts`), `applyIntlCommission`.
- Produces:
  - `judgeWompiTransaction(order: { totalCents: number; currency: string }, attempt: { reference: string; amountInCents: number }, tx: WompiTransaction): "APPROVED" | "PENDING" | "FAILED" | "MISMATCH"`
  - `confirmWompiAttempt(attemptId: string, tx: WompiTransaction, deps?): Promise<"PAID" | "DUPLICATE" | "PENDING" | "FAILED" | "MISMATCH">` — marca el intento; si APPROVED: `prisma.order.updateMany({ where: { id, status: { not: "PAID" } }, data: { status: "PAID", … } })`; si actualizó 1 → efectos (`runAlbumOrderPaidSideEffects` con `paymentRef = tx.id`, `applyIntlCommission`, referidos) y `"PAID"`; si 0 → intento `DUPLICATE`, correo al fotógrafo y al admin (cola `queueEmail`, idempotencia `wompi-duplicate:${tx.id}`) y `"DUPLICATE"`.
  - Pago doble entre medios: en `lib/mercadopago/finalize-album-order-mp-approved.ts`, si el pedido ya está PAID y `checkoutPaymentSource === WOMPI` (o tiene un intento Wompi APPROVED), no repetir entrega ni comisión, registrar y encolar el mismo aviso de pago duplicado (idempotencia `mp-duplicate:${paymentId}`). Al revés lo cubre `confirmWompiAttempt` (0 filas actualizadas → `DUPLICATE`).
  - `checkWompiReturn(orderId: number, transactionId: string): Promise<{ state: "PAID" | "PENDING" | "FAILED"; downloadUrl?: string }>`
  - GET `/api/payments/wompi/estado?orderId=&id=` → `{ state }` (lo consulta la página cada 5 s, hasta 2 min).

- [ ] **Step 1: Pruebas que fallan**
  - `judgeWompiTransaction`: APPROVED + monto y moneda iguales → `APPROVED`; monto distinto en 1 centavo → `MISMATCH`; moneda USD → `MISMATCH`; referencia distinta → `MISMATCH`; PENDING → `PENDING`; DECLINED/VOIDED/ERROR → `FAILED`.
  - `confirmWompiAttempt` con deps falsos: primer aprobado → `PAID`, llama a efectos y comisión una vez; segundo aprobado del mismo pedido → `DUPLICATE`, no llama efectos ni comisión, encola el aviso; `MISMATCH` no toca el pedido.
  - aprobación de Mercado Pago sobre un pedido ya pagado con Wompi → no llama efectos ni comisión y encola el aviso (prueba con la función de decisión que se extraiga, p. ej. `mpApprovalOnPaidOrder(order) → "DUPLICATE_OTHER_PROVIDER" | "ALREADY_SAME"`).
- [ ] **Step 2:** Ver que fallan. **Step 3:** Implementar la lógica; después la página de retorno (leer docs de Next de la versión instalada): estados «¡Pago recibido! Te enviamos las fotos por correo», «Estamos esperando la confirmación del banco» (refresca), «El pago no se completó» con botón «Intentar de nuevo» que vuelve al pago del pedido.
- [ ] **Step 4:** Ver que pasan; typecheck. **Step 5:** Commit «Confirmar los pagos de Wompi».

### Task 9: Revisión periódica y exclusión de la revisión de Mercado Pago

**Files:**
- Create: `app/api/cron/intl-wompi-pending/route.ts`, `lib/international/intl-wompi-sweep.ts`
- Modify: `vercel.json` (cron `*/5 * * * *`), `lib/reconcile-mp-pending-album-orders.ts:141-149`
- Test: `lib/international/intl-wompi-sweep.test.ts`, prueba del filtro en la de reconcile si existe

**Interfaces:**
- Consumes: Task 8 (`confirmWompiAttempt`), Task 3, Task 6.
- Produces: `sweepPendingWompiAttempts(now: Date, deps?): Promise<{ checked: number; paid: number; expired: number }>` — toma intentos PENDING de menos de 48 h (todos, no solo el último del pedido), consulta por referencia con la clave privada de su `collectionAccountId`, confirma; los PENDING de más de 48 h pasan a `EXPIRED`.

- [ ] **Step 1: Pruebas que fallan:** dos intentos PENDING del mismo pedido → se consultan los dos; intento de 49 h → `EXPIRED` sin consultar; error de Wompi en uno → sigue con los demás y lo cuenta.
- [ ] **Step 2:** Ver que fallan. **Step 3:** Implementar el barrido, la ruta (misma autorización que `app/api/cron/intl-fx-rates/route.ts`) y el cron. En la revisión de Mercado Pago agregar `checkoutPaymentSource: { not: CheckoutPaymentSource.WOMPI }` al `where`.
- [ ] **Step 4:** Ver que pasan. **Step 5:** Commit «Revisar cada 5 minutos los pagos de Wompi pendientes».

### Task 10: Textos, bot e informes

**Files:**
- Modify: `app/ayuda/cobros-internacionales/page.tsx`, `app/internacional/page.tsx`, `lib/international/intl-welcome-email.ts` (+ su prueba), `lib/bot/guia/conocimiento.ts`, `lib/bot/comprador/guia.ts`, `app/admin/ventas-internacionales/page.tsx`, `app/admin/clf-internacional/page.tsx`
- Test: `lib/international/intl-welcome.test.ts`, pruebas del bot

- [ ] **Step 1: Prueba que falla:** el correo de bienvenida para país `CO` con Wompi encendido contiene «Wompi» y «Nequi»; para `PE` no contiene «Wompi».
- [ ] **Step 2:** Ver que falla. **Step 3:** Textos (todos condicionados a `isWompiEnabled()` donde se ven en público):
  - ayuda: sección «Colombia: Mercado Pago o Wompi» con los pasos de `WOMPI_CONNECT_STEPS`, que el dinero llega directo y que las devoluciones se hacen desde el panel de Wompi.
  - /internacional: Colombia «Mercado Pago o Wompi (Nequi, PSE, Bancolombia)».
  - bot (`lib/bot/guia/conocimiento.ts` y, por la elección al pagar, `lib/bot/comprador/guia.ts`): qué es Wompi, que en Colombia se pueden conectar Mercado Pago, Wompi o los dos y el comprador elige, qué claves pide y dónde, que el dinero va directo, el freno de 30 min si el pago anterior se está confirmando, devoluciones en Wompi. El texto es fijo: redactarlo como «disponible en Colombia» y encender el interruptor recién cuando este texto esté publicado.
  - admin: columna «Medio» (Mercado Pago / Wompi) por fotógrafo y por venta.
- [ ] **Step 4:** Correr prueba del correo, todas las de `lib/international` y `pnpm --filter compramelafoto test:bot` (974 pasan, 29 archivos con el error preexistente). **Step 5:** Commit «Explicar el cobro con Wompi en Colombia».

### Task 11: Verificación final

- [ ] **Step 1:** Todas las pruebas de `lib/international`, `lib/credits`, `lib/mercadopago` y las del bot.
- [ ] **Step 2:** Typecheck de todos los archivos tocados con el método de Global Constraints (incluido el error a propósito).
- [ ] **Step 3:** Prueba real en local con claves sandbox de Wompi (`pub_test_`/`prv_test_`, cuenta que abre Daniel o un fotógrafo de prueba): conectar, comprar, pagar con Nequi de prueba y con PSE de prueba (aprobado, rechazado y pendiente), reintento bloqueado, retorno y barrido. Sin esas claves este paso queda pendiente y el interruptor sigue apagado en producción.
- [ ] **Step 4:** PR con la migración marcada «aplicar a mano antes del deploy» y la línea de la variable `CLF_INTL_WOMPI_ENABLED` (apagada).
