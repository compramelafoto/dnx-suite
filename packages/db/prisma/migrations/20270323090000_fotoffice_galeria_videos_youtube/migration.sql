-- FOTOFFICE, Galería: sección «Videos» con enlaces de YouTube en la galería del cliente.
-- Crea `FotofficeGaleriaVideoYoutube`. No toca ninguna tabla existente ni filas: nace vacía.
-- NO SE APLICA A NINGUNA BASE desde el código: se corre a mano en producción, antes de fusionar, y se
-- registra con `migrate resolve`.

-- CreateTable
CREATE TABLE "FotofficeGaleriaVideoYoutube" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "galeriaId" TEXT NOT NULL,
    "youtubeId" TEXT NOT NULL,
    "title" TEXT,
    "order" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FotofficeGaleriaVideoYoutube_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "FotofficeGaleriaVideoYoutube_galeriaId_youtubeId_key" ON "FotofficeGaleriaVideoYoutube"("galeriaId", "youtubeId");

-- CreateIndex
CREATE INDEX "FotofficeGaleriaVideoYoutube_galeriaId_order_idx" ON "FotofficeGaleriaVideoYoutube"("galeriaId", "order");

-- CreateIndex
CREATE INDEX "FotofficeGaleriaVideoYoutube_workspaceId_idx" ON "FotofficeGaleriaVideoYoutube"("workspaceId");

-- AddForeignKey
ALTER TABLE "FotofficeGaleriaVideoYoutube" ADD CONSTRAINT "FotofficeGaleriaVideoYoutube_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FotofficeGaleriaVideoYoutube" ADD CONSTRAINT "FotofficeGaleriaVideoYoutube_galeriaId_fkey" FOREIGN KEY ("galeriaId") REFERENCES "FotofficeGaleria"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CHECK
ALTER TABLE "FotofficeGaleriaVideoYoutube" ADD CONSTRAINT "FotofficeGaleriaVideoYoutube_youtubeId_check" CHECK ("youtubeId" ~ '^[A-Za-z0-9_-]{11}$');
ALTER TABLE "FotofficeGaleriaVideoYoutube" ADD CONSTRAINT "FotofficeGaleriaVideoYoutube_title_check" CHECK ("title" IS NULL OR char_length("title") BETWEEN 1 AND 120);
