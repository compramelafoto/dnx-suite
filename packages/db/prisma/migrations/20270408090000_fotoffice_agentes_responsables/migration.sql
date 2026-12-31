-- FOTOFFICE, «Mi día» (etapa 3): agentes con persona responsable. Tres tablas nuevas y el interruptor.
-- Sólo agrega una columna con valor por defecto, tablas, índices y restricciones: no cambia nada de lo
-- que corre hoy. Idempotente. Sin FK a usuarios, como el resto de las cuentas del equipo.
-- NO SE APLICA A NINGUNA BASE desde el código: se corre a mano en producción, antes del deploy, y se
-- registra con `migrate resolve`.

ALTER TABLE "FotofficeMiDiaAjustes" ADD COLUMN IF NOT EXISTS "agentesEncendido" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS "FotofficeAgenteResponsable" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "agente" TEXT NOT NULL,
    "userId" INTEGER,
    "plazoHoras" INTEGER,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "FotofficeAgenteResponsable_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "FotofficeAgenteResponsable_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "FotofficeAgenteResponsable_workspaceId_agente_key" ON "FotofficeAgenteResponsable"("workspaceId", "agente");
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FotofficeAgenteResponsable_agente_check') THEN
    ALTER TABLE "FotofficeAgenteResponsable" ADD CONSTRAINT "FotofficeAgenteResponsable_agente_check" CHECK ("agente" IN ('PERIODISTA', 'VENDEDOR', 'SALUDOS'));
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "FotofficeAgenteMensaje" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "agente" TEXT NOT NULL,
    "refId" TEXT NOT NULL,
    "chatId" TEXT NOT NULL,
    "messageId" INTEGER NOT NULL,
    "tipo" TEXT NOT NULL,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FotofficeAgenteMensaje_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "FotofficeAgenteMensaje_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "FotofficeAgenteMensaje_chatId_messageId_key" ON "FotofficeAgenteMensaje"("chatId", "messageId");
CREATE INDEX IF NOT EXISTS "FotofficeAgenteMensaje_agente_refId_tipo_idx" ON "FotofficeAgenteMensaje"("agente", "refId", "tipo");
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FotofficeAgenteMensaje_agente_check') THEN
    ALTER TABLE "FotofficeAgenteMensaje" ADD CONSTRAINT "FotofficeAgenteMensaje_agente_check" CHECK ("agente" IN ('PERIODISTA', 'VENDEDOR', 'SALUDOS'));
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FotofficeAgenteMensaje_tipo_check') THEN
    ALTER TABLE "FotofficeAgenteMensaje" ADD CONSTRAINT "FotofficeAgenteMensaje_tipo_check" CHECK ("tipo" IN ('PROPUESTA', 'VENCIDA'));
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "FotofficeSaludo" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "proyectoId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "fechaEvento" DATE NOT NULL,
    "anio" INTEGER NOT NULL,
    "tipo" TEXT NOT NULL,
    "texto" TEXT NOT NULL,
    "estado" TEXT NOT NULL DEFAULT 'PENDIENTE',
    "correcciones" INTEGER NOT NULL DEFAULT 0,
    "correccionesPedidas" JSONB NOT NULL DEFAULT '[]',
    "venceEn" TIMESTAMP(3) NOT NULL,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resueltoEn" TIMESTAMP(3),
    "resueltoPor" INTEGER,
    CONSTRAINT "FotofficeSaludo_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "FotofficeSaludo_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "FotofficeSaludo_workspaceId_clientId_fechaEvento_anio_key" ON "FotofficeSaludo"("workspaceId", "clientId", "fechaEvento", "anio");
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FotofficeSaludo_tipo_check') THEN
    ALTER TABLE "FotofficeSaludo" ADD CONSTRAINT "FotofficeSaludo_tipo_check" CHECK ("tipo" IN ('BODA', 'XV'));
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FotofficeSaludo_estado_check') THEN
    ALTER TABLE "FotofficeSaludo" ADD CONSTRAINT "FotofficeSaludo_estado_check" CHECK ("estado" IN ('PENDIENTE', 'APROBADO', 'DESCARTADO'));
  END IF;
END $$;
