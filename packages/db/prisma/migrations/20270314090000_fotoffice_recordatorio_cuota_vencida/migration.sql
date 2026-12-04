-- Finanzas, etapa B (04/12/2026): recordatorio de una cuota VENCIDA sin pagar, N días después del
-- vencimiento. Idempotente.

-- Días después del vencimiento en que se vuelve a avisar (null: no se avisa).
ALTER TABLE "FotofficePedidoAjustes" ADD COLUMN IF NOT EXISTS "reminderAfterDays" INTEGER;
DO $$ BEGIN
  ALTER TABLE "FotofficePedidoAjustes" ADD CONSTRAINT "FotofficePedidoAjustes_reminderAfterDays_check"
    CHECK ("reminderAfterDays" IS NULL OR ("reminderAfterDays" >= 1 AND "reminderAfterDays" <= 60));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Tipo de recordatorio: ANTES (el de siempre) o VENCIDA. Una vez por (cuota, vencimiento, tipo).
ALTER TABLE "FotofficeCuotaRecordatorio" ADD COLUMN IF NOT EXISTS "kind" TEXT NOT NULL DEFAULT 'ANTES';
DO $$ BEGIN
  ALTER TABLE "FotofficeCuotaRecordatorio" ADD CONSTRAINT "FotofficeCuotaRecordatorio_kind_check" CHECK ("kind" IN ('ANTES', 'VENCIDA'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE UNIQUE INDEX IF NOT EXISTS "FotofficeCuotaRecordatorio_cuotaId_dueDate_kind_key" ON "FotofficeCuotaRecordatorio"("cuotaId", "dueDate", "kind");
DROP INDEX IF EXISTS "FotofficeCuotaRecordatorio_cuotaId_dueDate_key";
