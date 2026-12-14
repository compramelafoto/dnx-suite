-- Equipo: la llegada de cada persona a FOTOFFICE, una fila por día.
CREATE TABLE IF NOT EXISTS "FotofficeEquipoIngreso" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "userId" INTEGER NOT NULL,
    "fecha" TEXT NOT NULL,
    "panelAt" TIMESTAMP(3) NOT NULL,
    "windowsAt" TIMESTAMP(3),
    "paginaAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FotofficeEquipoIngreso_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "FotofficeEquipoIngreso_workspaceId_userId_fecha_key" ON "FotofficeEquipoIngreso"("workspaceId", "userId", "fecha");

CREATE INDEX IF NOT EXISTS "FotofficeEquipoIngreso_workspaceId_fecha_idx" ON "FotofficeEquipoIngreso"("workspaceId", "fecha");
