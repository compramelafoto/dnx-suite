-- FOTOFFICE · Vigía y conector con Claude, etapa 1
-- Diseño: apps/fotoffice/docs/superpowers/specs/2026-12-27-conector-fotoffice-con-vigia-design.md
--
-- Sólo agrega tablas, índices y restricciones propias: no cambia nada de lo que corre hoy. Idempotente.
-- NO SE APLICA A NINGUNA BASE desde el código: se corre a mano, antes del deploy, y se registra.

CREATE TABLE IF NOT EXISTS "FotofficeVigiaAjustes" (
    "workspaceId" TEXT NOT NULL,
    "encendido" BOOLEAN NOT NULL DEFAULT false,
    "encendidoDesde" TIMESTAMP(3),
    "cuentasPropias" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "FotofficeVigiaAjustes_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "FotofficeVigiaAjustes_workspaceId_key" ON "FotofficeVigiaAjustes"("workspaceId");

CREATE TABLE IF NOT EXISTS "FotofficeVigiaAviso" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "refId" TEXT NOT NULL,
    "momento" TIMESTAMP(3) NOT NULL,
    "tipo" TEXT NOT NULL,
    "clasificacion" TEXT,
    "avisadoUserId" INTEGER,
    "enviadoEn" TIMESTAMP(3),
    "intentos" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FotofficeVigiaAviso_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "FotofficeVigiaAviso_tipo_check" CHECK ("tipo" IN ('ESPERA', 'CIERRE', 'RECORDATORIO')),
    CONSTRAINT "FotofficeVigiaAviso_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "FotofficeVigiaAviso_refId_momento_tipo_key" ON "FotofficeVigiaAviso"("refId", "momento", "tipo");
CREATE INDEX IF NOT EXISTS "FotofficeVigiaAviso_workspaceId_createdAt_idx" ON "FotofficeVigiaAviso"("workspaceId", "createdAt");

CREATE TABLE IF NOT EXISTS "FotofficePropuesta" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "chatId" TEXT,
    "texto" TEXT,
    "datos" JSONB,
    "estado" TEXT NOT NULL DEFAULT 'PENDIENTE',
    "origen" TEXT NOT NULL,
    "userId" INTEGER NOT NULL,
    "pedidaPorUserId" INTEGER,
    "aprobadaPorUserId" INTEGER,
    "esperaDesde" TIMESTAMP(3),
    "venceEn" TIMESTAMP(3) NOT NULL,
    "resultado" TEXT,
    "telegramChatId" TEXT,
    "telegramMessageId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resueltaEn" TIMESTAMP(3),
    CONSTRAINT "FotofficePropuesta_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "FotofficePropuesta_tipo_check" CHECK ("tipo" IN ('MENSAJE')),
    CONSTRAINT "FotofficePropuesta_estado_check" CHECK ("estado" IN ('PENDIENTE', 'EJECUTANDO', 'HECHA', 'RECHAZADA', 'VENCIDA', 'FALLO')),
    CONSTRAINT "FotofficePropuesta_origen_check" CHECK ("origen" IN ('VIGIA', 'CLAUDE')),
    CONSTRAINT "FotofficePropuesta_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "FotofficePropuesta_workspaceId_estado_venceEn_idx" ON "FotofficePropuesta"("workspaceId", "estado", "venceEn");
CREATE INDEX IF NOT EXISTS "FotofficePropuesta_chatId_estado_idx" ON "FotofficePropuesta"("chatId", "estado");
