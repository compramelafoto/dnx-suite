-- CreateTable
CREATE TABLE "DocenteTp" (
    "id" TEXT NOT NULL,
    "evaluacionId" TEXT NOT NULL,
    "consignaGeneral" TEXT,
    "entregaHasta" DATE,
    "codigo" TEXT NOT NULL,
    "publicadoAt" TIMESTAMP(3),
    "cerradoAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DocenteTp_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DocenteTpConsigna" (
    "id" TEXT NOT NULL,
    "tpId" TEXT NOT NULL,
    "orden" INTEGER NOT NULL,
    "texto" TEXT NOT NULL,
    "peso" INTEGER NOT NULL,
    "respuestaEsperada" TEXT,

    CONSTRAINT "DocenteTpConsigna_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DocenteEntrega" (
    "id" TEXT NOT NULL,
    "tpId" TEXT NOT NULL,
    "estudianteId" TEXT NOT NULL,
    "estado" TEXT NOT NULL DEFAULT 'BORRADOR',
    "entregadaAt" TIMESTAMP(3),
    "tarde" BOOLEAN NOT NULL DEFAULT false,
    "reentregaHabilitada" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DocenteEntrega_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DocenteEntregaArchivo" (
    "id" TEXT NOT NULL,
    "entregaId" TEXT NOT NULL,
    "clave" TEXT NOT NULL,
    "orden" INTEGER NOT NULL,
    "tipo" TEXT NOT NULL,
    "tamano" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DocenteEntregaArchivo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DocenteCorreccion" (
    "id" TEXT NOT NULL,
    "entregaId" TEXT NOT NULL,
    "puntajes" JSONB NOT NULL DEFAULT '{}',
    "notaSugerida" DECIMAL(6,2),
    "notaFinal" DECIMAL(6,2),
    "devolucion" TEXT,
    "aprobadaAt" TIMESTAMP(3),
    "aprobadaPorUserId" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DocenteCorreccion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DocenteTp_evaluacionId_key" ON "DocenteTp"("evaluacionId");

-- CreateIndex
CREATE UNIQUE INDEX "DocenteTp_codigo_key" ON "DocenteTp"("codigo");

-- CreateIndex
CREATE INDEX "DocenteTpConsigna_tpId_orden_idx" ON "DocenteTpConsigna"("tpId", "orden");

-- CreateIndex
CREATE INDEX "DocenteEntrega_estudianteId_idx" ON "DocenteEntrega"("estudianteId");

-- CreateIndex
CREATE UNIQUE INDEX "DocenteEntrega_tpId_estudianteId_key" ON "DocenteEntrega"("tpId", "estudianteId");

-- CreateIndex
CREATE UNIQUE INDEX "DocenteEntregaArchivo_clave_key" ON "DocenteEntregaArchivo"("clave");

-- CreateIndex
CREATE INDEX "DocenteEntregaArchivo_entregaId_orden_idx" ON "DocenteEntregaArchivo"("entregaId", "orden");

-- CreateIndex
CREATE UNIQUE INDEX "DocenteCorreccion_entregaId_key" ON "DocenteCorreccion"("entregaId");

-- AddForeignKey
ALTER TABLE "DocenteTp" ADD CONSTRAINT "DocenteTp_evaluacionId_fkey" FOREIGN KEY ("evaluacionId") REFERENCES "DocenteEvaluacion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocenteTpConsigna" ADD CONSTRAINT "DocenteTpConsigna_tpId_fkey" FOREIGN KEY ("tpId") REFERENCES "DocenteTp"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocenteEntrega" ADD CONSTRAINT "DocenteEntrega_tpId_fkey" FOREIGN KEY ("tpId") REFERENCES "DocenteTp"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocenteEntrega" ADD CONSTRAINT "DocenteEntrega_estudianteId_fkey" FOREIGN KEY ("estudianteId") REFERENCES "DocenteEstudiante"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocenteEntregaArchivo" ADD CONSTRAINT "DocenteEntregaArchivo_entregaId_fkey" FOREIGN KEY ("entregaId") REFERENCES "DocenteEntrega"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocenteCorreccion" ADD CONSTRAINT "DocenteCorreccion_entregaId_fkey" FOREIGN KEY ("entregaId") REFERENCES "DocenteEntrega"("id") ON DELETE CASCADE ON UPDATE CASCADE;
