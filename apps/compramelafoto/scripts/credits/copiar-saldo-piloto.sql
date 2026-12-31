-- CLF créditos, etapa 1, tarea 2: copia única de la billetera del piloto internacional
-- (ClfIntlWalletMovement) al libro nuevo (ClfCreditMovement, moneda USD).
-- Se puede correr varias veces sin duplicar: la referencia externa original se conserva
-- (o `intl:<id viejo>` si no tenía) y es única. Correrla antes y después de publicar el código;
-- a partir de la publicación la tabla vieja queda congelada.
INSERT INTO "ClfCreditMovement" (
  "id", "userId", "currency", "amountMinor", "bucket", "type", "expiresAt", "orderId",
  "externalRef", "localCurrency", "localAmount", "fxUnitsPerUsd", "fxRateId", "note",
  "createdByUserId", "createdAt"
)
SELECT
  'intl_' || o."id", o."userId", 'USD', o."amountUsdCents", 'PURCHASED',
  CASE WHEN o."type" = 'TOPUP' THEN 'PURCHASE' ELSE o."type" END, NULL, o."orderId",
  COALESCE(o."externalRef", 'intl:' || o."id"), o."localCurrency", o."localAmount",
  o."fxUnitsPerUsd", o."fxRateId", o."note", o."createdByUserId", o."createdAt"
FROM "ClfIntlWalletMovement" o
ON CONFLICT DO NOTHING;

-- Control: el saldo por fotógrafo tiene que dar igual en las dos tablas.
SELECT v."userId", v.viejo, n.nuevo
FROM (SELECT "userId", SUM("amountUsdCents") AS viejo FROM "ClfIntlWalletMovement" GROUP BY 1) v
LEFT JOIN (SELECT "userId", SUM("amountMinor") AS nuevo FROM "ClfCreditMovement" WHERE "currency" = 'USD' GROUP BY 1) n
  ON n."userId" = v."userId";
