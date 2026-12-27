-- Descuento por cantidad desde 30 fotos digitales. Va en todas las bases ANTES del deploy.
ALTER TABLE "Album" ADD COLUMN IF NOT EXISTS "digitalDiscount30Plus" DOUBLE PRECISION;
