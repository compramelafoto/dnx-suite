-- AlterTable
ALTER TABLE "DocenteEscuela" ADD COLUMN     "logoClave" TEXT,
ADD COLUMN     "logoMime" TEXT;

-- AlterTable
ALTER TABLE "DocentePlanMaterial" ADD COLUMN     "unidadId" TEXT,
ALTER COLUMN "claseId" DROP NOT NULL;

-- CreateTable
CREATE TABLE "DocenteConsigna" (
    "id" TEXT NOT NULL,
    "planificacionId" TEXT NOT NULL,
    "unidadId" TEXT NOT NULL,
    "claseId" TEXT,
    "tipo" TEXT NOT NULL,
    "enunciado" TEXT NOT NULL,
    "opciones" JSONB,
    "correcta" INTEGER,
    "verdadera" BOOLEAN,
    "pideJustificacion" BOOLEAN NOT NULL DEFAULT false,
    "puntosJustificacion" DECIMAL(6,2),
    "respuestaJustificacion" TEXT,
    "respuestaEsperada" TEXT,
    "renglones" INTEGER NOT NULL DEFAULT 6,
    "puntaje" DECIMAL(6,2) NOT NULL,
    "temas" TEXT NOT NULL DEFAULT '',
    "orden" INTEGER NOT NULL,
    "archivadaAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DocenteConsigna_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DocenteConsignaMaterial" (
    "consignaId" TEXT NOT NULL,
    "materialId" TEXT NOT NULL,
    "ubicacion" TEXT,
    "orden" INTEGER NOT NULL,

    CONSTRAINT "DocenteConsignaMaterial_pkey" PRIMARY KEY ("consignaId","materialId")
);

-- CreateTable
CREATE TABLE "DocentePlanDocumento" (
    "id" TEXT NOT NULL,
    "planificacionId" TEXT NOT NULL,
    "unidadId" TEXT,
    "tipo" TEXT NOT NULL,
    "titulo" TEXT NOT NULL,
    "instrucciones" TEXT,
    "versiones" INTEGER NOT NULL DEFAULT 1,
    "semilla" TEXT NOT NULL,
    "orden" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DocentePlanDocumento_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DocenteDocumentoItem" (
    "id" TEXT NOT NULL,
    "documentoId" TEXT NOT NULL,
    "orden" INTEGER NOT NULL,
    "consignaId" TEXT,
    "texto" TEXT,
    "puntaje" DECIMAL(6,2),

    CONSTRAINT "DocenteDocumentoItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DocenteConsigna_planificacionId_idx" ON "DocenteConsigna"("planificacionId");

-- CreateIndex
CREATE INDEX "DocenteConsigna_unidadId_orden_idx" ON "DocenteConsigna"("unidadId", "orden");

-- CreateIndex
CREATE INDEX "DocenteConsignaMaterial_materialId_idx" ON "DocenteConsignaMaterial"("materialId");

-- CreateIndex
CREATE INDEX "DocentePlanDocumento_planificacionId_idx" ON "DocentePlanDocumento"("planificacionId");

-- CreateIndex
CREATE INDEX "DocenteDocumentoItem_documentoId_orden_idx" ON "DocenteDocumentoItem"("documentoId", "orden");

-- CreateIndex
CREATE INDEX "DocenteDocumentoItem_consignaId_idx" ON "DocenteDocumentoItem"("consignaId");

-- CreateIndex
CREATE INDEX "DocentePlanMaterial_unidadId_idx" ON "DocentePlanMaterial"("unidadId");

-- AddForeignKey
ALTER TABLE "DocentePlanMaterial" ADD CONSTRAINT "DocentePlanMaterial_unidadId_fkey" FOREIGN KEY ("unidadId") REFERENCES "DocentePlanUnidad"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocenteConsigna" ADD CONSTRAINT "DocenteConsigna_planificacionId_fkey" FOREIGN KEY ("planificacionId") REFERENCES "DocentePlanificacion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocenteConsigna" ADD CONSTRAINT "DocenteConsigna_unidadId_fkey" FOREIGN KEY ("unidadId") REFERENCES "DocentePlanUnidad"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocenteConsigna" ADD CONSTRAINT "DocenteConsigna_claseId_fkey" FOREIGN KEY ("claseId") REFERENCES "DocentePlanClase"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocenteConsignaMaterial" ADD CONSTRAINT "DocenteConsignaMaterial_consignaId_fkey" FOREIGN KEY ("consignaId") REFERENCES "DocenteConsigna"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocenteConsignaMaterial" ADD CONSTRAINT "DocenteConsignaMaterial_materialId_fkey" FOREIGN KEY ("materialId") REFERENCES "DocentePlanMaterial"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocentePlanDocumento" ADD CONSTRAINT "DocentePlanDocumento_planificacionId_fkey" FOREIGN KEY ("planificacionId") REFERENCES "DocentePlanificacion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocentePlanDocumento" ADD CONSTRAINT "DocentePlanDocumento_unidadId_fkey" FOREIGN KEY ("unidadId") REFERENCES "DocentePlanUnidad"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocenteDocumentoItem" ADD CONSTRAINT "DocenteDocumentoItem_documentoId_fkey" FOREIGN KEY ("documentoId") REFERENCES "DocentePlanDocumento"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
-- Esta FK es DEFERRABLE INITIALLY DEFERRED a propósito: se controla al final de la transacción, así el
-- borrado en cascada de una planificación o unidad (que se lleva consignas y documentos juntos) pasa,
-- y borrar una consigna suelta que está en uso sigue fallando. Prisma no sabe expresar "diferida":
-- igual que los CHECK de abajo, si alguien regenera esta migración tiene que conservarla.
ALTER TABLE "DocenteDocumentoItem" ADD CONSTRAINT "DocenteDocumentoItem_consignaId_fkey" FOREIGN KEY ("consignaId") REFERENCES "DocenteConsigna"("id") ON DELETE NO ACTION ON UPDATE CASCADE DEFERRABLE INITIALLY DEFERRED;

-- Un material es de una clase o de una unidad entera, nunca de las dos ni de ninguna.
-- Los materiales existentes tienen claseId, así que el CHECK se cumple.
ALTER TABLE "DocentePlanMaterial" ADD CONSTRAINT "DocentePlanMaterial_lugar_check" CHECK (num_nonnulls("claseId", "unidadId") = 1);

-- Un renglón del documento es una consigna del banco o un bloque de texto, nunca los dos ni ninguno.
ALTER TABLE "DocenteDocumentoItem" ADD CONSTRAINT "DocenteDocumentoItem_contenido_check" CHECK (num_nonnulls("consignaId", "texto") = 1);
