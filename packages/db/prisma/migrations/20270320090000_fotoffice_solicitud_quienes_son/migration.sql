-- FOTOFFICE · Coberturas: las tres respuestas de «Quiénes son» que el formulario público
-- preguntaba y se tiraban en silencio (tipo de organización, sitio o redes, rol del contacto).
-- Tres columnas opcionales en CoverageRequest, sin índices y sin relleno: las solicitudes
-- anteriores quedan en NULL, que es exactamente lo que se sabe de ellas. Idempotente.
-- NO SE APLICA A NINGUNA BASE desde el código: se corre a mano, con el flujo de migraciones de FOTOFFICE
-- (y después `prisma migrate resolve --applied`).

-- AlterTable
ALTER TABLE "CoverageRequest" ADD COLUMN IF NOT EXISTS "orgKind" TEXT;
ALTER TABLE "CoverageRequest" ADD COLUMN IF NOT EXISTS "orgWebsite" TEXT;
ALTER TABLE "CoverageRequest" ADD COLUMN IF NOT EXISTS "contactRole" TEXT;
