-- FOTOFFICE · Coberturas: el coordinador asignado a cada cobertura.
-- Una columna opcional en "Coverage" y su índice. Sin clave foránea a "User", igual que
-- "CoverageAssignment"."assignedByUserId": el esquema lo comparten cinco bases y esta columna no
-- necesita agregarles una relación. Idempotente.
-- NO SE APLICA A NINGUNA BASE desde el código: se corre a mano, con el flujo de migraciones de
-- FOTOFFICE (y después `prisma migrate resolve --applied`).

-- AlterTable
ALTER TABLE "Coverage" ADD COLUMN IF NOT EXISTS "coordinatorUserId" INTEGER;

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Coverage_workspaceId_coordinatorUserId_idx" ON "Coverage"("workspaceId", "coordinatorUserId");
