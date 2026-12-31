-- FOTOFFICE · Puntos de recepción (ej. Lavalle 525) y sus coordinaciones por Telegram.
-- Tablas nuevas sin claves foráneas, más una columna opcional en FotofficePedido. Idempotente.
-- NO SE APLICA A NINGUNA BASE desde el código: se corre a mano, con el flujo de migraciones de FOTOFFICE
-- (y después `prisma migrate resolve --applied`).

-- CreateTable
CREATE TABLE IF NOT EXISTS "FotofficePuntoRecepcion" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "direccion" TEXT NOT NULL,
    "localidad" TEXT NOT NULL,
    "horaDesde" INTEGER NOT NULL DEFAULT 8,
    "horaHasta" INTEGER NOT NULL DEFAULT 19,
    "dias" INTEGER[] DEFAULT ARRAY[1, 2, 3, 4, 5, 6]::INTEGER[],
    "medios" TEXT[],
    "responsableUserId" INTEGER,
    "circuitId" TEXT,
    "telegramChatId" TEXT,
    "telegramChatNombre" TEXT,
    "linkCode" TEXT,
    "linkCodeExpiresAt" TIMESTAMP(3),
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FotofficePuntoRecepcion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "FotofficeCoordinacionPunto" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "puntoId" TEXT NOT NULL,
    "waChatId" TEXT NOT NULL,
    "pedidoId" TEXT,
    "tipo" TEXT NOT NULL,
    "inicio" TIMESTAMP(3) NOT NULL,
    "detalle" TEXT NOT NULL,
    "nombreCliente" TEXT NOT NULL,
    "estado" TEXT NOT NULL DEFAULT 'PENDIENTE',
    "telegramMessageId" TEXT,
    "contestoNombre" TEXT,
    "contestoEn" TIMESTAMP(3),
    "recordadoEn" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FotofficeCoordinacionPunto_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "FotofficePedido" ADD COLUMN IF NOT EXISTS "puntoRecepcionId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "FotofficePuntoRecepcion_linkCode_key" ON "FotofficePuntoRecepcion"("linkCode");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "FotofficePuntoRecepcion_workspaceId_activo_idx" ON "FotofficePuntoRecepcion"("workspaceId", "activo");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "FotofficeCoordinacionPunto_workspaceId_estado_createdAt_idx" ON "FotofficeCoordinacionPunto"("workspaceId", "estado", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "FotofficeCoordinacionPunto_waChatId_estado_idx" ON "FotofficeCoordinacionPunto"("waChatId", "estado");
