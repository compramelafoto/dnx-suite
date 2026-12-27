-- FOTOFFICE, agente de Cobranzas: la tabla de avisos por cuotas vencidas y su lugar entre los agentes.
-- Sólo agrega una tabla, índices y restricciones, y amplía la lista de agentes admitidos: no cambia nada
-- de lo que corre hoy. Idempotente. Sin FK a usuarios, como el resto de las cuentas del equipo.
-- NO SE APLICA A NINGUNA BASE desde el código: se corre a mano en producción, antes del deploy, y se
-- registra con `migrate resolve`.

CREATE TABLE IF NOT EXISTS "FotofficeCobranza" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "pedidoId" TEXT NOT NULL,
    "cuotaIds" JSONB NOT NULL,
    "montoArs" DECIMAL(12,2) NOT NULL,
    "vencimientoBase" DATE NOT NULL,
    "paso" INTEGER NOT NULL,
    "via" TEXT,
    "texto" TEXT NOT NULL DEFAULT '',
    "estado" TEXT NOT NULL DEFAULT 'PENDIENTE',
    "error" TEXT,
    "correcciones" INTEGER NOT NULL DEFAULT 0,
    "correccionesPedidas" JSONB NOT NULL DEFAULT '[]',
    "venceEn" TIMESTAMP(3) NOT NULL,
    "creadaEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resueltaEn" TIMESTAMP(3),
    "resueltaPor" INTEGER,
    "avisoDaniel" TIMESTAMP(3),
    CONSTRAINT "FotofficeCobranza_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "FotofficeCobranza_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "FotofficeCobranza_pedidoId_fkey" FOREIGN KEY ("pedidoId") REFERENCES "FotofficePedido"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "FotofficeCobranza_pedidoId_vencimientoBase_paso_key" ON "FotofficeCobranza"("pedidoId", "vencimientoBase", "paso");
CREATE INDEX IF NOT EXISTS "FotofficeCobranza_workspaceId_estado_idx" ON "FotofficeCobranza"("workspaceId", "estado");
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FotofficeCobranza_estado_check') THEN
    ALTER TABLE "FotofficeCobranza" ADD CONSTRAINT "FotofficeCobranza_estado_check" CHECK ("estado" IN ('PENDIENTE', 'ENVIADA', 'DESCARTADA', 'PAGADA', 'VENCIDA'));
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FotofficeCobranza_paso_check') THEN
    ALTER TABLE "FotofficeCobranza" ADD CONSTRAINT "FotofficeCobranza_paso_check" CHECK ("paso" IN (1, 2, 3));
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FotofficeCobranza_via_check') THEN
    ALTER TABLE "FotofficeCobranza" ADD CONSTRAINT "FotofficeCobranza_via_check" CHECK ("via" IS NULL OR "via" IN ('TEXTO', 'PLANTILLA'));
  END IF;
END $$;

-- Sin esto la base rechaza asignarle responsable al agente nuevo y registrar sus mensajes de Telegram.
ALTER TABLE "FotofficeAgenteResponsable" DROP CONSTRAINT IF EXISTS "FotofficeAgenteResponsable_agente_check";
ALTER TABLE "FotofficeAgenteResponsable" ADD CONSTRAINT "FotofficeAgenteResponsable_agente_check" CHECK ("agente" IN ('PERIODISTA', 'VENDEDOR', 'SALUDOS', 'COBRANZAS'));
ALTER TABLE "FotofficeAgenteMensaje" DROP CONSTRAINT IF EXISTS "FotofficeAgenteMensaje_agente_check";
ALTER TABLE "FotofficeAgenteMensaje" ADD CONSTRAINT "FotofficeAgenteMensaje_agente_check" CHECK ("agente" IN ('PERIODISTA', 'VENDEDOR', 'SALUDOS', 'COBRANZAS'));
