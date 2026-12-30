-- FOTOFFICE · Conector con Claude: permisos por estudio y por persona, y registro de cambios
-- Diseño: apps/fotoffice/docs/superpowers/specs/2026-12-30-conector-fotoffice-permisos-y-acciones-design.md
--
-- Sólo agrega tablas propias y conserva a quienes ya usan el conector. Idempotente.
-- NO SE APLICA A NINGUNA BASE desde el código: se corre a mano, antes del deploy, y se registra.

CREATE TABLE IF NOT EXISTS "FotofficeConectorAjustes" (
    "workspaceId" TEXT NOT NULL,
    "encendido" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "FotofficeConectorAjustes_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "FotofficeConectorAjustes_workspaceId_key" ON "FotofficeConectorAjustes"("workspaceId");

CREATE TABLE IF NOT EXISTS "FotofficeConectorPersona" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "userId" INTEGER NOT NULL,
    "habilitada" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "FotofficeConectorPersona_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "FotofficeConectorPersona_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "FotofficeConectorPersona_workspaceId_userId_key" ON "FotofficeConectorPersona"("workspaceId", "userId");

CREATE TABLE IF NOT EXISTS "FotofficeConectorConexion" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "userId" INTEGER NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FotofficeConectorConexion_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "FotofficeConectorConexion_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "FotofficeConectorConexion_clientId_userId_key" ON "FotofficeConectorConexion"("clientId", "userId");
CREATE INDEX IF NOT EXISTS "FotofficeConectorConexion_workspaceId_idx" ON "FotofficeConectorConexion"("workspaceId");

CREATE TABLE IF NOT EXISTS "FotofficeConectorRegistro" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "userId" INTEGER NOT NULL,
    "herramienta" TEXT NOT NULL,
    "detalle" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FotofficeConectorRegistro_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "FotofficeConectorRegistro_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "FotofficeConectorRegistro_workspaceId_createdAt_idx" ON "FotofficeConectorRegistro"("workspaceId", "createdAt");

-- Quien ya lo usaba sigue igual: el estudio queda encendido y sus conexiones atadas a él.
INSERT INTO "FotofficeConectorAjustes" ("workspaceId", "encendido", "updatedAt")
SELECT "workspaceId", true, CURRENT_TIMESTAMP FROM "FotofficeVigiaAjustes" WHERE cardinality("cuentasPropias") > 0
ON CONFLICT ("workspaceId") DO NOTHING;

INSERT INTO "FotofficeConectorConexion" ("id", "clientId", "userId", "workspaceId")
SELECT DISTINCT ON (t."clientId", t."userId") 'cnx_' || md5(t."clientId" || ':' || t."userId"), t."clientId", t."userId", v."workspaceId"
FROM "McpOAuthToken" t
JOIN "FotofficeVigiaAjustes" v ON t."userId" = ANY (v."cuentasPropias")
WHERE t."revokedAt" IS NULL
ORDER BY t."clientId", t."userId", v."workspaceId"
ON CONFLICT ("clientId", "userId") DO NOTHING;
