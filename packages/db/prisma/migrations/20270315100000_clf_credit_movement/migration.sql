-- CLF créditos: libro de movimientos de la billetera (etapa 1).
CREATE TABLE IF NOT EXISTS "ClfCreditMovement" (
    "id" TEXT NOT NULL,
    "userId" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "bucket" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3),
    "orderId" INTEGER,
    "externalRef" TEXT,
    "serviceRef" TEXT,
    "localCurrency" TEXT,
    "localAmount" INTEGER,
    "fxUnitsPerUsd" TEXT,
    "fxRateId" TEXT,
    "note" TEXT,
    "createdByUserId" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ClfCreditMovement_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "ClfCreditMovement_orderId_type_key" ON "ClfCreditMovement"("orderId", "type");
CREATE UNIQUE INDEX IF NOT EXISTS "ClfCreditMovement_externalRef_key" ON "ClfCreditMovement"("externalRef");
CREATE INDEX IF NOT EXISTS "ClfCreditMovement_userId_createdAt_idx" ON "ClfCreditMovement"("userId", "createdAt");
CREATE INDEX IF NOT EXISTS "ClfCreditMovement_type_expiresAt_idx" ON "ClfCreditMovement"("type", "expiresAt");
