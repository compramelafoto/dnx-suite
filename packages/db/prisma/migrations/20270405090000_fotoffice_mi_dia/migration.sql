-- FOTOFFICE, «Mi día» (etapa 1): anclas y roles en las tareas modelo y en las tareas, horario del sábado
-- del punto de recepción y cinco tablas nuevas.
-- Sólo agrega columnas opcionales o con valor por defecto, tablas, índices y restricciones: no cambia nada
-- de lo que corre hoy. Idempotente. Sin FK a usuarios, como el resto de las cuentas del equipo.
-- NO SE APLICA A NINGUNA BASE desde el código: se corre a mano en producción, antes del deploy, y se
-- registra con `migrate resolve`.

ALTER TABLE "FotofficeStageTaskTemplate" ADD COLUMN IF NOT EXISTS "ancla" TEXT NOT NULL DEFAULT 'ETAPA';
ALTER TABLE "FotofficeStageTaskTemplate" ADD COLUMN IF NOT EXISTS "hecho" TEXT;
ALTER TABLE "FotofficeStageTaskTemplate" ADD COLUMN IF NOT EXISTS "rol" TEXT;
ALTER TABLE "FotofficeStageTaskTemplate" ADD COLUMN IF NOT EXISTS "rolUserId" INTEGER;
ALTER TABLE "FotofficeStageTaskTemplate" ADD COLUMN IF NOT EXISTS "rolParticipanteId" TEXT;
ALTER TABLE "FotofficeStageTaskTemplate" ADD COLUMN IF NOT EXISTS "claveCompartida" TEXT;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FotofficeStageTaskTemplate_ancla_check') THEN
    ALTER TABLE "FotofficeStageTaskTemplate" ADD CONSTRAINT "FotofficeStageTaskTemplate_ancla_check" CHECK ("ancla" IN ('ETAPA', 'EVENTO', 'AL_CREAR', 'HECHO', 'SI_NO_HECHO', 'ANUAL'));
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FotofficeStageTaskTemplate_rol_check') THEN
    ALTER TABLE "FotofficeStageTaskTemplate" ADD CONSTRAINT "FotofficeStageTaskTemplate_rol_check" CHECK ("rol" IS NULL OR "rol" IN ('VENDEDORA', 'POSTVENTA', 'ESTUDIO', 'PUNTO', 'PERSONA', 'PARTICIPANTE'));
  END IF;
END $$;

ALTER TABLE "FotofficeTask" ADD COLUMN IF NOT EXISTS "templateId" TEXT;
ALTER TABLE "FotofficeTask" ADD COLUMN IF NOT EXISTS "origenKey" TEXT;
ALTER TABLE "FotofficeTask" ADD COLUMN IF NOT EXISTS "rol" TEXT;
ALTER TABLE "FotofficeTask" ADD COLUMN IF NOT EXISTS "noAplicaAt" TIMESTAMP(3);
ALTER TABLE "FotofficeTask" ADD COLUMN IF NOT EXISTS "noAplicaByUserId" INTEGER;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FotofficeTask_rol_check') THEN
    ALTER TABLE "FotofficeTask" ADD CONSTRAINT "FotofficeTask_rol_check" CHECK ("rol" IS NULL OR "rol" IN ('VENDEDORA', 'POSTVENTA', 'ESTUDIO', 'PUNTO', 'PERSONA', 'PARTICIPANTE'));
  END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS "FotofficeTask_workspaceId_origenKey_key"
    ON "FotofficeTask"("workspaceId", "origenKey") WHERE "origenKey" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "FotofficeTask_workspaceId_templateId_idx"
    ON "FotofficeTask"("workspaceId", "templateId");

ALTER TABLE "FotofficePuntoRecepcion" ADD COLUMN IF NOT EXISTS "horaDesdeSabado" INTEGER;
ALTER TABLE "FotofficePuntoRecepcion" ADD COLUMN IF NOT EXISTS "horaHastaSabado" INTEGER;

CREATE TABLE IF NOT EXISTS "FotofficeMiDiaAjustes" (
    "workspaceId" TEXT NOT NULL,
    "encendido" BOOLEAN NOT NULL DEFAULT false,
    "encendidoDesde" DATE,
    "respaldoUserId" INTEGER,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "FotofficeMiDiaAjustes_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "FotofficeMiDiaAjustes_workspaceId_key" ON "FotofficeMiDiaAjustes"("workspaceId");

CREATE TABLE IF NOT EXISTS "FotofficeRolEquipo" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "rol" TEXT NOT NULL,
    "userId" INTEGER NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "FotofficeRolEquipo_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "FotofficeRolEquipo_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "FotofficeRolEquipo_workspaceId_rol_key" ON "FotofficeRolEquipo"("workspaceId", "rol");
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FotofficeRolEquipo_rol_check') THEN
    ALTER TABLE "FotofficeRolEquipo" ADD CONSTRAINT "FotofficeRolEquipo_rol_check" CHECK ("rol" IN ('POSTVENTA', 'ESTUDIO'));
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "FotofficeTareaFija" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "diaSemana" INTEGER NOT NULL,
    "horaMin" INTEGER NOT NULL,
    "desde" DATE NOT NULL,
    "rol" TEXT,
    "rolUserId" INTEGER,
    "activa" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "FotofficeTareaFija_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "FotofficeTareaFija_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FotofficeTareaFija_rol_check') THEN
    ALTER TABLE "FotofficeTareaFija" ADD CONSTRAINT "FotofficeTareaFija_rol_check" CHECK ("rol" IS NULL OR "rol" IN ('VENDEDORA', 'POSTVENTA', 'ESTUDIO', 'PUNTO', 'PERSONA', 'PARTICIPANTE'));
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FotofficeTareaFija_diaSemana_check') THEN
    ALTER TABLE "FotofficeTareaFija" ADD CONSTRAINT "FotofficeTareaFija_diaSemana_check" CHECK ("diaSemana" BETWEEN 0 AND 6);
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FotofficeTareaFija_horaMin_check') THEN
    ALTER TABLE "FotofficeTareaFija" ADD CONSTRAINT "FotofficeTareaFija_horaMin_check" CHECK ("horaMin" BETWEEN 0 AND 1439);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "FotofficeTelegramPersona" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "userId" INTEGER NOT NULL,
    "chatId" TEXT,
    "chatNombre" TEXT,
    "linkCode" TEXT,
    "linkCodeExpiresAt" TIMESTAMP(3),
    "linkedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "FotofficeTelegramPersona_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "FotofficeTelegramPersona_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "FotofficeTelegramPersona_linkCode_key" ON "FotofficeTelegramPersona"("linkCode");
CREATE UNIQUE INDEX IF NOT EXISTS "FotofficeTelegramPersona_workspaceId_userId_key" ON "FotofficeTelegramPersona"("workspaceId", "userId");

CREATE TABLE IF NOT EXISTS "FotofficeMiDiaResumen" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "userId" INTEGER NOT NULL,
    "fecha" DATE NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FotofficeMiDiaResumen_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "FotofficeMiDiaResumen_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "FotofficeMiDiaResumen_workspaceId_userId_fecha_key" ON "FotofficeMiDiaResumen"("workspaceId", "userId", "fecha");
