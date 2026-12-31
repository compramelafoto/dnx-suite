-- Lista compartida de laboratorios (07/12/2026): vínculo del proveedor con un laboratorio de
-- CompraMeLaFoto (sin clave foránea: el Lab vive en otra base), origen de las listas y avisos.
-- Solo base de FOTOFFICE. Idempotente.

ALTER TABLE "FotofficeProveedor" ADD COLUMN IF NOT EXISTS "labId" INTEGER;
CREATE UNIQUE INDEX IF NOT EXISTS "FotofficeProveedor_workspaceId_labId_key" ON "FotofficeProveedor"("workspaceId", "labId");

ALTER TABLE "FotofficeListaProveedor" ADD COLUMN IF NOT EXISTS "origen" TEXT NOT NULL DEFAULT 'PRIVADA';
ALTER TABLE "FotofficeListaProveedor" ADD COLUMN IF NOT EXISTS "labVersion" INTEGER;
CREATE UNIQUE INDEX IF NOT EXISTS "FotofficeListaProveedor_proveedorId_labVersion_key" ON "FotofficeListaProveedor"("proveedorId", "labVersion");

ALTER TABLE "FotofficeListaProveedorItem" ADD COLUMN IF NOT EXISTS "codigoCompartido" TEXT;

CREATE TABLE IF NOT EXISTS "FotofficeAvisoListaLab" (
  "id" TEXT NOT NULL,
  "workspaceId" TEXT NOT NULL,
  "proveedorId" TEXT NOT NULL,
  "listaId" TEXT NOT NULL,
  "estado" TEXT NOT NULL DEFAULT 'PENDIENTE',
  "resumen" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "resueltoAt" TIMESTAMP(3),
  "resueltoPorUserId" INTEGER,
  CONSTRAINT "FotofficeAvisoListaLab_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "FotofficeAvisoListaLab_listaId_key" ON "FotofficeAvisoListaLab"("listaId");
CREATE INDEX IF NOT EXISTS "FotofficeAvisoListaLab_workspaceId_estado_idx" ON "FotofficeAvisoListaLab"("workspaceId", "estado");

DO $$ BEGIN
  ALTER TABLE "FotofficeAvisoListaLab" ADD CONSTRAINT "FotofficeAvisoListaLab_workspaceId_fkey"
    FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "FotofficeAvisoListaLab" ADD CONSTRAINT "FotofficeAvisoListaLab_proveedorId_fkey"
    FOREIGN KEY ("proveedorId") REFERENCES "FotofficeProveedor"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "FotofficeAvisoListaLab" ADD CONSTRAINT "FotofficeAvisoListaLab_listaId_fkey"
    FOREIGN KEY ("listaId") REFERENCES "FotofficeListaProveedor"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
