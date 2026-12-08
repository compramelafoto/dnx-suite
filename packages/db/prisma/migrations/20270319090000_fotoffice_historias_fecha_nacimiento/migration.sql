-- FOTOFFICE · Historias de eventos: fecha de nacimiento de la quinceañera (el saludo sale el día del cumpleaños).
-- NO SE APLICA A NINGUNA BASE desde el código: se corre a mano, con el flujo de migraciones de FOTOFFICE
-- (y después `prisma migrate resolve --applied`).

-- AlterTable
ALTER TABLE "FotofficeGaleria" ADD COLUMN IF NOT EXISTS "fechaNacimiento" DATE;
