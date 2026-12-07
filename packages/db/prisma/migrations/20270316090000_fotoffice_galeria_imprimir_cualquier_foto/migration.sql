-- El cliente puede pedir copias impresas de cualquier foto de la galería (encendido por defecto).
ALTER TABLE "FotofficeGaleria" ADD COLUMN IF NOT EXISTS "printAnyPhoto" BOOLEAN NOT NULL DEFAULT true;
