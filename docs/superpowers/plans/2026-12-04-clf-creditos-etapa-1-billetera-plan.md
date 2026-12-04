# Plan: CLF créditos, etapa 1 — la billetera

Diseño: `docs/superpowers/specs/2026-12-04-clf-creditos-etapa-1-billetera-design.md`.
App: `apps/compramelafoto`. Todo detrás de `CLF_CREDITS_ENABLED` (apagado), salvo lo que hoy ya
usa el piloto internacional, que sigue funcionando igual.

**Objetivo:** un libro de créditos único, en ARS (Argentina) o USD (resto), con bolsillos
comprados/ganados, que reemplaza por dentro al saldo del piloto internacional sin que el piloto
note la diferencia.

**Regla de oro:** una venta argentina no cambia en nada. Ninguna tarea toca
`album-order-mp-preference.ts`, `finalize-album-order-mp-approved.ts` ni el cálculo del fee.

---

## Tarea 1 — Tabla y reglas puras (sin pantallas)

Archivos:
- `packages/db/prisma/schema.prisma`: modelo `ClfCreditMovement` (sin relaciones).
- `packages/db/prisma/migrations/<fecha>_clf_credit_movement/migration.sql`.
- `apps/compramelafoto/lib/credits/ledger.ts` (puro) + `ledger.test.ts`.

Campos: `id`, `userId`, `currency` (`ARS`|`USD`), `amountMinor` (centavos, con signo), `bucket`
(`PURCHASED`|`EARNED`), `type` (`PURCHASE`, `ADVANCE`, `ADVANCE_REPAID`, `COMMISSION`, `SERVICE`,
`REFERRAL`, `BONUS`, `COMPENSATION`, `EXPIRATION`, `REFUND`, `ADJUSTMENT`), `expiresAt`, `orderId`,
`externalRef` (único), `serviceRef`, `localCurrency`, `localAmount`, `fxUnitsPerUsd`, `fxRateId`,
`note`, `createdByUserId`, `createdAt`. Únicos: `externalRef`; `(orderId, type)`.

Reglas puras con pruebas:
1. `walletCurrencyFor(countryCode)`: `AR` o vacío → `ARS`; cualquier otro → `USD`.
2. `computeBalance(movements)`: saldo total, por bolsillo, deuda de adelanto (misma regla que
   `computeWallet` del piloto, para que el piloto dé el mismo número).
3. `planSpend(movements, amount, now)`: de qué bolsillo sale un gasto (primero ganados que vencen
   antes, después comprados). Devuelve las filas a crear.
4. `planExpirations(movements, now)`: qué venció y no se usó.
5. Ninguna función mezcla monedas: si llega un movimiento de otra moneda, error.

Hecho cuando: las pruebas pasan y una prueba compara `computeBalance` con `computeWallet` del
piloto sobre los mismos movimientos.

## Tarea 2 — Pasar el piloto al libro nuevo

- `lib/credits/store.ts`: leer/escribir `ClfCreditMovement` (equivalentes a `getWalletState`,
  `recordCommission`, `recordTopUp`, `recordAdjustment`, `ensureAdvanceGranted`).
- `lib/international/wallet-store.ts` pasa a llamar a `lib/credits/store.ts` con `currency: "USD"`,
  sin cambiar su firma: el resto del piloto no se toca.
- SQL `apps/compramelafoto/scripts/credits/copiar-saldo-piloto.sql`: copia las filas de
  `ClfIntlWalletMovement` al libro nuevo conservando la referencia externa original (o
  `intl:<id viejo>`), con `ON CONFLICT DO NOTHING`, y compara saldos. La tabla vieja queda congelada.

Hecho (04/12): copia corrida en las 4 bases; en producción el fotógrafo 1087 tiene 25 USD en las dos
tablas. Se vuelve a correr después de publicar, por si entró algún movimiento en el medio.

## Tarea 3 — Pantalla "Mis créditos" y vista del administrador

- `components/fotografo/MisCreditosSection.tsx` reemplaza a `SaldoInternacionalSection` (para
  fotógrafos del exterior se ve igual que hoy, más el detalle por bolsillo).
- Para fotógrafos argentinos, sólo con `CLF_CREDITS_ENABLED`: saldo en pesos (vacío al principio).
- `app/admin/clf-internacional` pasa a leer el libro nuevo; agrega bonos y compensaciones (bolsillo
  ganados, con vencimiento) además del ajuste.

Hecho (04/12): `MisCreditosSection` (pesos, sólo con la llave) se suma en la pestaña Saldo; el
saldo en dólares del exterior sigue en `SaldoInternacionalSection`, que ahora también nombra bonos,
compensaciones y vencimientos. Bonos y compensaciones desde `/admin/clf-internacional`
(`/api/admin/creditos/bono`, tope por carga, 1 a 24 meses de vencimiento, motivo obligatorio).

## Tarea 4 — Comprar créditos en Argentina

- Checkout Pro de Mercado Pago a la cuenta de DNX, **sin** `marketplace_fee`, con
  `external_reference` `credits:<userId>:<uuid>`.
- Confirmación por el webhook existente: si el `external_reference` empieza con `credits:`, crea
  `PURCHASE` (idempotente por id de pago) y avisa al administrador para facturar.
- Montos fijos que define el administrador (tabla de precios en `SystemSettings`).
- Aceptación de los términos de créditos en la primera compra.

Hecho (04/12): `lib/credits/mp-purchase.ts` con aviso propio `/api/creditos/mp-webhook` (el webhook
de ventas ignora estas compras). Referencia `credits_<userId>_<nonce>` **sin ":"**, porque el webhook
de ventas toma el número después de ":" como número de pedido. Se acredita lo realmente pagado
(`mp:<id de pago>`, una vez). Montos en `SystemSettings` clave `clf_credits_packs_ars` (por defecto
15.000 / 30.000 / 60.000; mínimo 15.000). Las compras en pesos se listan en el admin para facturar.

## Tarea 5 — Avisos y vencimientos

- Aviso "ventas pausadas" (saldo ≤ 0) por correo, una vez por cruce, además del de saldo bajo.
- Cron diario: vencimientos de ganados (`EXPIRATION`) y aviso 30 días antes.

Hecho (04/12): aviso "ventas pausadas" al cruzar cero (en lugar del de saldo bajo). Cron
`/api/cron/credits-expirations` todos los días 9:30 UTC: crea `EXPIRATION` (`exp:<lote>`, una vez) y
avisa por correo los lotes que vencen en 30 días (una vez por lote).

Pendiente fuera del código: la devolución dentro de los 10 días se hace a mano desde Mercado Pago y
se registra con un ajuste negativo, hasta que se automatice.

---

Fuera de esta etapa: referidos a créditos (etapa 4, necesita el cobro dividido en producción),
campañas (etapa 5), bandeja (etapa 6).
