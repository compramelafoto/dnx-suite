-- Por qué se descartó un reclamo de cuota (se elige en «Mi día»).
ALTER TABLE "FotofficeCobranza" ADD COLUMN IF NOT EXISTS "motivoDescarte" TEXT;
