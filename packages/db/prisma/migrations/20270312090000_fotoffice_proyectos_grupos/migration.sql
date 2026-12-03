-- Proyectos por grupos (Mostrador / Eventos / Diseño y redes) y bandeja «Para revisar».
-- Idempotente: columnas opcionales o con valor por defecto; no cambia nada de lo que corre hoy.

ALTER TABLE "FotofficeCircuit" ADD COLUMN IF NOT EXISTS "grupo" TEXT NOT NULL DEFAULT 'MOSTRADOR';
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FotofficeCircuit_grupo_check') THEN
    ALTER TABLE "FotofficeCircuit" ADD CONSTRAINT "FotofficeCircuit_grupo_check" CHECK ("grupo" IN ('MOSTRADOR', 'EVENTOS', 'DISENO'));
  END IF;
END $$;

ALTER TABLE "FotofficeStage" ADD COLUMN IF NOT EXISTS "fase" TEXT;
ALTER TABLE "FotofficeStage" ADD COLUMN IF NOT EXISTS "retiraEnLocal" BOOLEAN NOT NULL DEFAULT false;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FotofficeStage_fase_check') THEN
    ALTER TABLE "FotofficeStage" ADD CONSTRAINT "FotofficeStage_fase_check" CHECK ("fase" IS NULL OR "fase" ~ '^[A-Z_]{1,20}$');
  END IF;
END $$;

ALTER TABLE "FotofficeProyecto" ADD COLUMN IF NOT EXISTS "revisarDesde" TIMESTAMP(3);
CREATE INDEX IF NOT EXISTS "FotofficeProyecto_workspaceId_revisarDesde_idx" ON "FotofficeProyecto"("workspaceId", "revisarDesde");
