-- Registro docente: TP de fotografía. Sólo agrega columnas con valor por defecto
-- y cambia el índice único de preferencias para sumar el tipo.

-- AlterTable
ALTER TABLE "DocenteTp" ADD COLUMN "tipo" TEXT NOT NULL DEFAULT 'ESCRITO';

-- AlterTable
ALTER TABLE "DocenteEntregaArchivo" ADD COLUMN "datosToma" JSONB,
ADD COLUMN "datosTomaAlumno" JSONB,
ADD COLUMN "epigrafe" TEXT;

-- AlterTable
ALTER TABLE "DocentePreferenciaIa" ADD COLUMN "tipo" TEXT NOT NULL DEFAULT 'ESCRITO';

-- AlterTable
ALTER TABLE "DocenteReglaIa" ADD COLUMN "tipo" TEXT NOT NULL DEFAULT 'ESCRITO';

-- DropIndex
DROP INDEX "DocentePreferenciaIa_workspaceId_userId_key";

-- CreateIndex
CREATE UNIQUE INDEX "DocentePreferenciaIa_workspaceId_userId_tipo_key" ON "DocentePreferenciaIa"("workspaceId", "userId", "tipo");

-- CreateIndex
CREATE INDEX "DocenteReglaIa_workspaceId_userId_tipo_idx" ON "DocenteReglaIa"("workspaceId", "userId", "tipo");
