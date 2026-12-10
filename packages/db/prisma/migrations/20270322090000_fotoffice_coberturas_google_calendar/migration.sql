-- FOTOFFICE · Coberturas: publicar las coberturas en el calendario de Google de la institución.
-- Cuatro columnas opcionales en "CoverageSettings", que ya es la fila de configuración del módulo
-- por institución: el interruptor, el calendario que la app crea, cuándo fue la última pasada y
-- el aviso de la última que falló. Idempotente.
-- NO SE APLICA A NINGUNA BASE desde el código: se corre a mano, con el flujo de migraciones de
-- FOTOFFICE (y después `prisma migrate resolve --applied`).

-- AlterTable
ALTER TABLE "CoverageSettings" ADD COLUMN IF NOT EXISTS "googleCalendarEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "CoverageSettings" ADD COLUMN IF NOT EXISTS "googleCalendarId" TEXT;
ALTER TABLE "CoverageSettings" ADD COLUMN IF NOT EXISTS "googleCalendarSyncAt" TIMESTAMP(3);
ALTER TABLE "CoverageSettings" ADD COLUMN IF NOT EXISTS "googleCalendarSyncError" TEXT;
