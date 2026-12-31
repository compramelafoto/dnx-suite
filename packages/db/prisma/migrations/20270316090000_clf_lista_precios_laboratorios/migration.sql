-- Lista compartida de laboratorios (07/12/2026): lista de precios que publica cada laboratorio en
-- CompraMeLaFoto. Solo base de CLF. Idempotente.

CREATE TABLE IF NOT EXISTS "LabListaPrecios" (
  "id" SERIAL NOT NULL,
  "labId" INTEGER NOT NULL,
  "vigencia" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "estado" TEXT NOT NULL DEFAULT 'PUBLICADA',
  "cargadaPor" TEXT NOT NULL,
  "cargadaPorUserId" INTEGER,
  "nombreArchivo" TEXT,
  "publicadaAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LabListaPrecios_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "LabListaPreciosRenglon" (
  "id" SERIAL NOT NULL,
  "listaId" INTEGER NOT NULL,
  "codigo" TEXT NOT NULL,
  "fila" INTEGER NOT NULL,
  "tipo" TEXT NOT NULL,
  "categoria" TEXT NOT NULL,
  "producto" TEXT NOT NULL,
  "modelo" TEXT,
  "medida" TEXT,
  "variante" TEXT,
  "cantidadMinima" INTEGER,
  "unidad" TEXT NOT NULL,
  "costoArs" DECIMAL(12,2) NOT NULL,
  "codigoProveedor" TEXT,
  "notas" TEXT,
  "clave" TEXT NOT NULL,
  CONSTRAINT "LabListaPreciosRenglon_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "LabListaPrecios_labId_version_key" ON "LabListaPrecios"("labId", "version");
CREATE UNIQUE INDEX IF NOT EXISTS "LabListaPreciosRenglon_listaId_codigo_key" ON "LabListaPreciosRenglon"("listaId", "codigo");

DO $$ BEGIN
  ALTER TABLE "LabListaPrecios" ADD CONSTRAINT "LabListaPrecios_labId_fkey"
    FOREIGN KEY ("labId") REFERENCES "Lab"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "LabListaPreciosRenglon" ADD CONSTRAINT "LabListaPreciosRenglon_listaId_fkey"
    FOREIGN KEY ("listaId") REFERENCES "LabListaPrecios"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
