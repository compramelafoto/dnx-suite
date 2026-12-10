-- Pedidos escolares (CLF): paso «Listo para retirar» con aviso personalizable a las familias.
CREATE TABLE IF NOT EXISTS "SchoolPickupNotice" (
    "id" SERIAL NOT NULL,
    "photographerUserId" INTEGER NOT NULL,
    "orderKind" TEXT NOT NULL,
    "orderId" INTEGER NOT NULL,
    "email" TEXT,
    "sentAt" TIMESTAMP(3) NOT NULL,
    "sendCount" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "SchoolPickupNotice_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "SchoolPickupNotice_orderKind_orderId_key" ON "SchoolPickupNotice"("orderKind", "orderId");
CREATE INDEX IF NOT EXISTS "SchoolPickupNotice_photographerUserId_idx" ON "SchoolPickupNotice"("photographerUserId");

CREATE TABLE IF NOT EXISTS "SchoolPickupMessage" (
    "id" SERIAL NOT NULL,
    "photographerUserId" INTEGER NOT NULL,
    "subject" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "SchoolPickupMessage_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "SchoolPickupMessage_photographerUserId_key" ON "SchoolPickupMessage"("photographerUserId");
