-- FOTOFFICE, agente de Seguimiento de consultas: la tabla de seguimientos de presupuestos sin respuesta,
-- la dueña de la consulta y su lugar entre los agentes.
-- Sólo agrega una tabla, una columna, índices y restricciones, y amplía la lista de agentes admitidos: no
-- cambia nada de lo que corre hoy. Idempotente. Sin FK a usuarios, como el resto de las cuentas del equipo.
-- NO SE APLICA A NINGUNA BASE desde el código: se corre a mano en producción, antes del deploy, y se
-- registra con `migrate resolve`.

CREATE TABLE IF NOT EXISTS "FotofficeSeguimiento" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "consultaLeadId" TEXT NOT NULL,
    "presupuestoId" TEXT NOT NULL,
    "versionId" TEXT NOT NULL,
    "duenaUserId" INTEGER NOT NULL,
    "paso" INTEGER NOT NULL,
    "via" TEXT,
    "texto" TEXT NOT NULL DEFAULT '',
    "estado" TEXT NOT NULL DEFAULT 'PENDIENTE',
    "error" TEXT,
    "correcciones" INTEGER NOT NULL DEFAULT 0,
    "correccionesPedidas" JSONB NOT NULL DEFAULT '[]',
    "dia" DATE NOT NULL,
    "venceEn" TIMESTAMP(3) NOT NULL,
    "creadaEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resueltaEn" TIMESTAMP(3),
    "resueltaPor" INTEGER,
    CONSTRAINT "FotofficeSeguimiento_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "FotofficeSeguimiento_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "FotofficeSeguimiento_presupuestoId_fkey" FOREIGN KEY ("presupuestoId") REFERENCES "FotofficePresupuesto"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "FotofficeSeguimiento_versionId_paso_dia_key" ON "FotofficeSeguimiento"("versionId", "paso", "dia");
CREATE INDEX IF NOT EXISTS "FotofficeSeguimiento_workspaceId_estado_idx" ON "FotofficeSeguimiento"("workspaceId", "estado");
CREATE INDEX IF NOT EXISTS "FotofficeSeguimiento_workspaceId_consultaLeadId_idx" ON "FotofficeSeguimiento"("workspaceId", "consultaLeadId");
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FotofficeSeguimiento_estado_check') THEN
    ALTER TABLE "FotofficeSeguimiento" ADD CONSTRAINT "FotofficeSeguimiento_estado_check" CHECK ("estado" IN ('PENDIENTE', 'ENVIADA', 'DESCARTADA', 'PERDIDA', 'POSPUESTA', 'YA_NO_HACE_FALTA', 'VENCIDA'));
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FotofficeSeguimiento_paso_check') THEN
    ALTER TABLE "FotofficeSeguimiento" ADD CONSTRAINT "FotofficeSeguimiento_paso_check" CHECK ("paso" IN (1, 2, 3));
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FotofficeSeguimiento_via_check') THEN
    ALTER TABLE "FotofficeSeguimiento" ADD CONSTRAINT "FotofficeSeguimiento_via_check" CHECK ("via" IS NULL OR "via" IN ('TEXTO', 'PLANTILLA', 'CORREO', 'COPIA'));
  END IF;
END $$;

ALTER TABLE "FotofficeConsulta" ADD COLUMN IF NOT EXISTS "vendedoraUserId" INTEGER;
CREATE INDEX IF NOT EXISTS "FotofficeConsulta_workspaceId_vendedoraUserId_idx" ON "FotofficeConsulta"("workspaceId", "vendedoraUserId");

-- Sin esto la base rechaza asignarle responsable al agente nuevo y registrar sus mensajes de Telegram.
ALTER TABLE "FotofficeAgenteResponsable" DROP CONSTRAINT IF EXISTS "FotofficeAgenteResponsable_agente_check";
ALTER TABLE "FotofficeAgenteResponsable" ADD CONSTRAINT "FotofficeAgenteResponsable_agente_check" CHECK ("agente" IN ('PERIODISTA', 'VENDEDOR', 'SALUDOS', 'COBRANZAS', 'SEGUIMIENTO'));
ALTER TABLE "FotofficeAgenteMensaje" DROP CONSTRAINT IF EXISTS "FotofficeAgenteMensaje_agente_check";
ALTER TABLE "FotofficeAgenteMensaje" ADD CONSTRAINT "FotofficeAgenteMensaje_agente_check" CHECK ("agente" IN ('PERIODISTA', 'VENDEDOR', 'SALUDOS', 'COBRANZAS', 'SEGUIMIENTO'));
