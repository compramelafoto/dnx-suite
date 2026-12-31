-- FOTOFFICE, Equipo: cuentas corrientes del equipo y reparto de los puntos de recepción.
-- Crea 4 tablas nuevas, vacías. No toca ninguna tabla existente.
-- NO SE APLICA A NINGUNA BASE desde el código: se corre a mano en producción, antes de fusionar, y se
-- registra con `migrate resolve`.

CREATE TABLE "FotofficeCuenta" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "userId" INTEGER NOT NULL,
    "abiertaDesde" TIMESTAMP(3) NOT NULL,
    "activa" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "FotofficeCuenta_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "FotofficeCuenta_workspaceId_userId_key" ON "FotofficeCuenta"("workspaceId", "userId");

CREATE TABLE "FotofficeCuentaMovimiento" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "userId" INTEGER NOT NULL,
    "fecha" TIMESTAMP(3) NOT NULL,
    "tipo" TEXT NOT NULL,
    "aPagarMinor" INTEGER NOT NULL DEFAULT 0,
    "deudaMinor" INTEGER NOT NULL DEFAULT 0,
    "descripcion" TEXT NOT NULL,
    "origenRef" TEXT,
    "huella" TEXT,
    "cashMovementId" TEXT,
    "anulaId" TEXT,
    "createdByUserId" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FotofficeCuentaMovimiento_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "FotofficeCuentaMovimiento_tipo_check" CHECK ("tipo" IN ('SALDO_INICIAL','AJUSTE','REPARTO_PUNTO','COMISION','SUELDO','PAGO','ADELANTO','CORRECCION'))
);
CREATE UNIQUE INDEX "FotofficeCuentaMovimiento_cashMovementId_key" ON "FotofficeCuentaMovimiento"("cashMovementId");
CREATE INDEX "FotofficeCuentaMovimiento_workspaceId_userId_fecha_idx" ON "FotofficeCuentaMovimiento"("workspaceId", "userId", "fecha");
CREATE INDEX "FotofficeCuentaMovimiento_workspaceId_userId_origenRef_idx" ON "FotofficeCuentaMovimiento"("workspaceId", "userId", "origenRef");

CREATE TABLE "FotofficeRepartoPunto" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "puntoId" TEXT NOT NULL,
    "userId" INTEGER NOT NULL,
    "porcentaje" DECIMAL(5,2) NOT NULL,
    "desde" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "activa" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "FotofficeRepartoPunto_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "FotofficeRepartoPunto_workspaceId_puntoId_key" ON "FotofficeRepartoPunto"("workspaceId", "puntoId");

CREATE TABLE "FotofficeRepartoPuntoProducto" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "puntoId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FotofficeRepartoPuntoProducto_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "FotofficeRepartoPuntoProducto_workspaceId_puntoId_productId_key" ON "FotofficeRepartoPuntoProducto"("workspaceId", "puntoId", "productId");
