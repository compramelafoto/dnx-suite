-- FOTOFFICE, Galería: presentación de la galería del cliente (portada con estilo y punto focal, grilla con estilo,
-- secciones con título y texto, música de fondo).
-- Suma columnas a `FotofficeGaleria` (`coverStyle`, `gridStyle`, `coverFocusX`, `coverFocusY`, `coverUploadKey`,
-- `musicKey`), a `FotofficeGaleriaFoto` (`seccionId`, nula) y a `FotofficeGaleriaAjustes` (`defaultCoverStyle`,
-- `defaultGridStyle`), y crea `FotofficeGaleriaSeccion`.
-- No borra ni actualiza filas: las galerías y ajustes existentes toman los valores por omisión ('TAPA' y
-- 'JUSTIFICADA'), el resto queda en NULL y la tabla de secciones nace vacía.
-- NO SE APLICA A NINGUNA BASE desde el código: se corre a mano en producción, antes de fusionar, y se
-- registra con `migrate resolve` (ver `packages/db/docs/MIGRACION-GALERIA-PRESENTACION.md`).
-- Lo que el SQL no puede chequear lo valida el código (`lib/galerias`): que la sección y la foto sean de la misma
-- galería, el tope de secciones por galería y que las claves de portada y música apunten a objetos de la galería.

-- CreateTable
CREATE TABLE "FotofficeGaleriaSeccion" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "galeriaId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "text" TEXT,
    "order" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FotofficeGaleriaSeccion_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "FotofficeGaleria" ADD COLUMN "coverStyle" TEXT NOT NULL DEFAULT 'TAPA',
ADD COLUMN "gridStyle" TEXT NOT NULL DEFAULT 'JUSTIFICADA',
ADD COLUMN "coverFocusX" DOUBLE PRECISION,
ADD COLUMN "coverFocusY" DOUBLE PRECISION,
ADD COLUMN "coverUploadKey" TEXT,
ADD COLUMN "musicKey" TEXT;

-- AlterTable
ALTER TABLE "FotofficeGaleriaFoto" ADD COLUMN "seccionId" TEXT;

-- AlterTable
ALTER TABLE "FotofficeGaleriaAjustes" ADD COLUMN "defaultCoverStyle" TEXT NOT NULL DEFAULT 'TAPA',
ADD COLUMN "defaultGridStyle" TEXT NOT NULL DEFAULT 'JUSTIFICADA';

-- CreateIndex
CREATE INDEX "FotofficeGaleriaSeccion_galeriaId_order_idx" ON "FotofficeGaleriaSeccion"("galeriaId", "order");

-- CreateIndex
CREATE INDEX "FotofficeGaleriaSeccion_workspaceId_idx" ON "FotofficeGaleriaSeccion"("workspaceId");

-- CreateIndex
CREATE INDEX "FotofficeGaleriaFoto_seccionId_idx" ON "FotofficeGaleriaFoto"("seccionId");

-- AddForeignKey
ALTER TABLE "FotofficeGaleriaSeccion" ADD CONSTRAINT "FotofficeGaleriaSeccion_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FotofficeGaleriaSeccion" ADD CONSTRAINT "FotofficeGaleriaSeccion_galeriaId_fkey" FOREIGN KEY ("galeriaId") REFERENCES "FotofficeGaleria"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FotofficeGaleriaFoto" ADD CONSTRAINT "FotofficeGaleriaFoto_seccionId_fkey" FOREIGN KEY ("seccionId") REFERENCES "FotofficeGaleriaSeccion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- CHECK
ALTER TABLE "FotofficeGaleria" ADD CONSTRAINT "FotofficeGaleria_coverStyle" CHECK ("coverStyle" IN ('TAPA', 'PARTIDA', 'MARCO', 'NOCHE'));
ALTER TABLE "FotofficeGaleria" ADD CONSTRAINT "FotofficeGaleria_gridStyle" CHECK ("gridStyle" IN ('CUADRADA', 'JUSTIFICADA', 'RELATO'));
ALTER TABLE "FotofficeGaleria" ADD CONSTRAINT "FotofficeGaleria_coverFocus" CHECK (("coverFocusX" IS NULL AND "coverFocusY" IS NULL) OR ("coverFocusX" >= 0 AND "coverFocusX" <= 1 AND "coverFocusY" >= 0 AND "coverFocusY" <= 1));
ALTER TABLE "FotofficeGaleriaAjustes" ADD CONSTRAINT "FotofficeGaleriaAjustes_defaultCoverStyle" CHECK ("defaultCoverStyle" IN ('TAPA', 'PARTIDA', 'MARCO', 'NOCHE'));
ALTER TABLE "FotofficeGaleriaAjustes" ADD CONSTRAINT "FotofficeGaleriaAjustes_defaultGridStyle" CHECK ("defaultGridStyle" IN ('CUADRADA', 'JUSTIFICADA', 'RELATO'));
ALTER TABLE "FotofficeGaleriaSeccion" ADD CONSTRAINT "FotofficeGaleriaSeccion_name" CHECK (char_length(btrim("name")) >= 1 AND char_length("name") <= 60);
ALTER TABLE "FotofficeGaleriaSeccion" ADD CONSTRAINT "FotofficeGaleriaSeccion_text" CHECK ("text" IS NULL OR char_length("text") <= 400);
