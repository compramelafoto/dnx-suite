-- FOTOFFICE, Bandeja: consultas de eventos disponibles y comisión de venta.
-- Sólo agrega columnas opcionales o con valor por defecto, índices y dos restricciones: no cambia nada
-- de lo que corre hoy. Idempotente. Sin FK a usuarios, como el resto de las cuentas del equipo.
-- NO SE APLICA A NINGUNA BASE desde el código: se corre a mano en producción, antes del deploy, y se
-- registra con `migrate resolve`.

ALTER TABLE "FotofficeWaChat" ADD COLUMN IF NOT EXISTS "motivoPase" TEXT;
ALTER TABLE "FotofficeWaChat" ADD COLUMN IF NOT EXISTS "tomadoEn" TIMESTAMP(3);
ALTER TABLE "FotofficeWaChat" ADD COLUMN IF NOT EXISTS "liberarSiSinRespuestaEn" TIMESTAMP(3);
ALTER TABLE "FotofficeWaChat" ADD COLUMN IF NOT EXISTS "vendedorUserId" INTEGER;
CREATE INDEX IF NOT EXISTS "FotofficeWaChat_workspaceId_motivoPase_asignadoUserId_idx"
    ON "FotofficeWaChat"("workspaceId", "motivoPase", "asignadoUserId");
CREATE INDEX IF NOT EXISTS "FotofficeWaChat_liberarSiSinRespuestaEn_idx"
    ON "FotofficeWaChat"("liberarSiSinRespuestaEn");

ALTER TABLE "FotofficePresupuesto" ADD COLUMN IF NOT EXISTS "vendedorUserId" INTEGER;
ALTER TABLE "FotofficePedido" ADD COLUMN IF NOT EXISTS "vendedorUserId" INTEGER;
CREATE INDEX IF NOT EXISTS "FotofficePedido_workspaceId_vendedorUserId_idx"
    ON "FotofficePedido"("workspaceId", "vendedorUserId");

ALTER TABLE "FotofficeConsultaAjustes" ADD COLUMN IF NOT EXISTS "consultasEventos" TEXT NOT NULL DEFAULT 'RESPONSABLE';
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FotofficeConsultaAjustes_consultasEventos_check') THEN
    ALTER TABLE "FotofficeConsultaAjustes" ADD CONSTRAINT "FotofficeConsultaAjustes_consultasEventos_check" CHECK ("consultasEventos" IN ('RESPONSABLE', 'DISPONIBLES'));
  END IF;
END $$;

ALTER TABLE "FotofficeConsultaAjustes" ADD COLUMN IF NOT EXISTS "comisionVentaEventoPct" INTEGER NOT NULL DEFAULT 10;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FotofficeConsultaAjustes_comisionVentaEventoPct_check') THEN
    ALTER TABLE "FotofficeConsultaAjustes" ADD CONSTRAINT "FotofficeConsultaAjustes_comisionVentaEventoPct_check" CHECK ("comisionVentaEventoPct" BETWEEN 0 AND 50);
  END IF;
END $$;
