-- Etapa 3 de Proyectos: responsable por defecto de cada etapa del flujo.
-- Idempotente: columna opcional; sin valor, todo sigue como hoy.

ALTER TABLE "FotofficeStage" ADD COLUMN IF NOT EXISTS "responsableUserId" INTEGER;
