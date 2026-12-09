-- FOTOFFICE · Historias de eventos (Instagram): columnas en la galería y tres tablas nuevas.
-- NO SE APLICA A NINGUNA BASE desde el código: se corre a mano, con el flujo de migraciones de FOTOFFICE
-- (y después `prisma migrate resolve --applied`).

-- AlterTable
ALTER TABLE "FotofficeGaleria" ADD COLUMN "historiasActivas" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN "tipoEvento" TEXT,
ADD COLUMN "nombreHistoria" TEXT;

ALTER TABLE "FotofficeGaleria" ADD CONSTRAINT "FotofficeGaleria_tipoEvento_check"
  CHECK ("tipoEvento" IS NULL OR "tipoEvento" IN ('XV','BODA','CUMPLE','SESION','BAUTISMO','EMPRESA','OTRO'));
ALTER TABLE "FotofficeGaleria" ADD CONSTRAINT "FotofficeGaleria_nombreHistoria_check"
  CHECK ("nombreHistoria" IS NULL OR char_length("nombreHistoria") BETWEEN 1 AND 60);

-- CreateTable
CREATE TABLE "FotofficeGaleriaProveedor" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "galeriaId" TEXT NOT NULL,
    "rubro" TEXT NOT NULL,
    "nombre" TEXT,
    "instagram" TEXT,
    "origen" TEXT NOT NULL DEFAULT 'MANUAL',
    "orden" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FotofficeGaleriaProveedor_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "FotofficeGaleriaProveedor_origen_check" CHECK ("origen" IN ('CUESTIONARIO','MANUAL'))
);

-- CreateTable
CREATE TABLE "FotofficeHistoriasAjustes" (
    "workspaceId" TEXT NOT NULL,
    "publicar" BOOLEAN NOT NULL DEFAULT false,
    "porDiaPorCuenta" INTEGER NOT NULL DEFAULT 5,
    "porEvento" INTEGER NOT NULL DEFAULT 3,
    "horarios" TEXT[] DEFAULT ARRAY['10:00', '12:00', '14:00', '17:00', '19:00', '21:00']::TEXT[],
    "cuentaEstudioId" TEXT,
    "cuentaFotografiaId" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FotofficeHistoriasAjustes_pkey" PRIMARY KEY ("workspaceId")
);

-- CreateTable
CREATE TABLE "FotofficeHistoria" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "galeriaId" TEXT NOT NULL,
    "ordinal" INTEGER NOT NULL,
    "formato" TEXT NOT NULL DEFAULT 'COLLAGE',
    "cuenta" TEXT NOT NULL,
    "scheduleAt" TIMESTAMP(3) NOT NULL,
    "estado" TEXT NOT NULL DEFAULT 'PREPARANDO',
    "plantillaId" TEXT,
    "fotoIds" TEXT[],
    "archivoKey" TEXT,
    "publishRequestId" TEXT,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FotofficeHistoria_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "FotofficeHistoria_formato_check" CHECK ("formato" IN ('COLLAGE','VIDEO')),
    CONSTRAINT "FotofficeHistoria_cuenta_check" CHECK ("cuenta" IN ('ESTUDIO','FOTOGRAFIA')),
    CONSTRAINT "FotofficeHistoria_estado_check" CHECK ("estado" IN ('PREPARANDO','PROGRAMADA','PUBLICADA','SACADA','FALLIDA'))
);

-- CreateIndex
CREATE INDEX "FotofficeGaleriaProveedor_galeriaId_idx" ON "FotofficeGaleriaProveedor"("galeriaId");

-- CreateIndex
CREATE UNIQUE INDEX "FotofficeHistoria_publishRequestId_key" ON "FotofficeHistoria"("publishRequestId");

-- CreateIndex
CREATE UNIQUE INDEX "FotofficeHistoria_galeriaId_ordinal_key" ON "FotofficeHistoria"("galeriaId", "ordinal");

-- CreateIndex
CREATE INDEX "FotofficeHistoria_workspaceId_estado_scheduleAt_idx" ON "FotofficeHistoria"("workspaceId", "estado", "scheduleAt");

-- CreateIndex
CREATE INDEX "FotofficeHistoria_workspaceId_cuenta_scheduleAt_idx" ON "FotofficeHistoria"("workspaceId", "cuenta", "scheduleAt");

-- AddForeignKey
ALTER TABLE "FotofficeGaleriaProveedor" ADD CONSTRAINT "FotofficeGaleriaProveedor_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FotofficeGaleriaProveedor" ADD CONSTRAINT "FotofficeGaleriaProveedor_galeriaId_fkey" FOREIGN KEY ("galeriaId") REFERENCES "FotofficeGaleria"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FotofficeHistoriasAjustes" ADD CONSTRAINT "FotofficeHistoriasAjustes_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FotofficeHistoria" ADD CONSTRAINT "FotofficeHistoria_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FotofficeHistoria" ADD CONSTRAINT "FotofficeHistoria_galeriaId_fkey" FOREIGN KEY ("galeriaId") REFERENCES "FotofficeGaleria"("id") ON DELETE CASCADE ON UPDATE CASCADE;
