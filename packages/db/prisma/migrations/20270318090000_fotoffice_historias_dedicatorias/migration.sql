-- FOTOFFICE · Historias de eventos: fechas reales, protagonistas y dedicatorias.
-- NO SE APLICA A NINGUNA BASE desde el código: se corre a mano, con el flujo de migraciones de FOTOFFICE
-- (y después `prisma migrate resolve --applied`).

-- AlterTable
ALTER TABLE "FotofficeGaleria" ADD COLUMN IF NOT EXISTS "fechaEvento" DATE,
ADD COLUMN IF NOT EXISTS "pasoMedianoche" BOOLEAN,
ADD COLUMN IF NOT EXISTS "fechaFestejo" DATE,
ADD COLUMN IF NOT EXISTS "fechasRevisar" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS "fechasLeidasEn" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "protagonistas" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "FotofficeHistoria" ADD COLUMN IF NOT EXISTS "motivo" TEXT NOT NULL DEFAULT 'EVENTO';

ALTER TABLE "FotofficeHistoria" ADD CONSTRAINT "FotofficeHistoria_motivo_check"
  CHECK ("motivo" IN ('EVENTO','ANIVERSARIO','CUMPLE'));

-- El único pasa de (galeriaId, ordinal) a (galeriaId, motivo, ordinal).
DROP INDEX IF EXISTS "FotofficeHistoria_galeriaId_ordinal_key";

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "FotofficeHistoria_galeriaId_motivo_ordinal_key" ON "FotofficeHistoria"("galeriaId", "motivo", "ordinal");
