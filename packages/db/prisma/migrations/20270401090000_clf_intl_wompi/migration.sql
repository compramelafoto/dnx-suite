-- CLF internacional: cobro con Wompi (Colombia).
-- Se puede repetir sin efectos.

-- Un fotógrafo puede tener una cuenta de cobro activa por proveedor (antes: una sola en total).
DROP INDEX IF EXISTS "ClfIntlCollectionAccount_one_active_per_user";
CREATE UNIQUE INDEX IF NOT EXISTS "ClfIntlCollectionAccount_one_active_per_user_provider"
  ON "ClfIntlCollectionAccount"("userId", "provider") WHERE "status" = 'ACTIVE';

-- Valores nuevos de enum (no pueden usarse dentro de esta misma transacción).
ALTER TYPE "CheckoutPaymentSource" ADD VALUE IF NOT EXISTS 'WOMPI';
ALTER TYPE "DnxPaymentProvider" ADD VALUE IF NOT EXISTS 'WOMPI';

CREATE TABLE IF NOT EXISTS "ClfWompiAttempt" (
  "id" TEXT NOT NULL,
  "orderId" INTEGER NOT NULL,
  "attemptNumber" INTEGER NOT NULL,
  "reference" TEXT NOT NULL,
  "amountInCents" INTEGER NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "wompiTransactionId" TEXT,
  "collectionAccountId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "checkedAt" TIMESTAMP(3),
  CONSTRAINT "ClfWompiAttempt_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "ClfWompiAttempt_reference_key" ON "ClfWompiAttempt"("reference");
CREATE UNIQUE INDEX IF NOT EXISTS "ClfWompiAttempt_wompiTransactionId_key" ON "ClfWompiAttempt"("wompiTransactionId");
CREATE INDEX IF NOT EXISTS "ClfWompiAttempt_orderId_idx" ON "ClfWompiAttempt"("orderId");
CREATE INDEX IF NOT EXISTS "ClfWompiAttempt_status_createdAt_idx" ON "ClfWompiAttempt"("status", "createdAt");
