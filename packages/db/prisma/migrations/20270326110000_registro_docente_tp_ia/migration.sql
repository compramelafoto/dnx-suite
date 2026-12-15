-- CreateTable
CREATE TABLE "DocenteTpIa" (
    "id" TEXT NOT NULL,
    "tpId" TEXT NOT NULL,
    "corregirConIa" BOOLEAN NOT NULL DEFAULT false,
    "expectativas" TEXT,
    "criterios" JSONB NOT NULL DEFAULT '{}',
    "docenteUserId" INTEGER,
    "costoSugerirUsd" DECIMAL(10,6) NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DocenteTpIa_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DocenteMaterial" (
    "id" TEXT NOT NULL,
    "tpId" TEXT NOT NULL,
    "titulo" TEXT NOT NULL,
    "clave" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "tamano" INTEGER NOT NULL,
    "paginas" INTEGER,
    "orden" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DocenteMaterial_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DocenteCorreccionIa" (
    "id" TEXT NOT NULL,
    "entregaId" TEXT NOT NULL,
    "estado" TEXT NOT NULL DEFAULT 'PENDIENTE',
    "intentos" INTEGER NOT NULL DEFAULT 0,
    "lote" TEXT,
    "iniciadaAt" TIMESTAMP(3),
    "error" TEXT,
    "versionEntrega" TIMESTAMP(3),
    "propuesta" JSONB,
    "notaIa" DECIMAL(6,2),
    "criteriosUsados" JSONB,
    "modelo" TEXT,
    "uso" JSONB,
    "costoUsd" DECIMAL(10,6) DEFAULT 0,
    "pedidaPorDocente" BOOLEAN NOT NULL DEFAULT false,
    "generadaAt" TIMESTAMP(3),
    "decisionesFuera" JSONB NOT NULL DEFAULT '{}',
    "diferencia" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DocenteCorreccionIa_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DocentePreferenciaIa" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "userId" INTEGER NOT NULL,
    "criterios" JSONB NOT NULL DEFAULT '{}',
    "criteriosGenerales" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DocentePreferenciaIa_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DocenteReglaIa" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "userId" INTEGER NOT NULL,
    "materia" TEXT NOT NULL,
    "texto" TEXT NOT NULL,
    "origen" TEXT NOT NULL DEFAULT 'MANUAL',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DocenteReglaIa_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DocenteTpIa_tpId_key" ON "DocenteTpIa"("tpId");

-- CreateIndex
CREATE UNIQUE INDEX "DocenteMaterial_clave_key" ON "DocenteMaterial"("clave");

-- CreateIndex
CREATE INDEX "DocenteMaterial_tpId_orden_idx" ON "DocenteMaterial"("tpId", "orden");

-- CreateIndex
CREATE UNIQUE INDEX "DocenteCorreccionIa_entregaId_key" ON "DocenteCorreccionIa"("entregaId");

-- CreateIndex
CREATE INDEX "DocenteCorreccionIa_estado_updatedAt_idx" ON "DocenteCorreccionIa"("estado", "updatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "DocentePreferenciaIa_workspaceId_userId_key" ON "DocentePreferenciaIa"("workspaceId", "userId");

-- CreateIndex
CREATE INDEX "DocenteReglaIa_workspaceId_userId_materia_idx" ON "DocenteReglaIa"("workspaceId", "userId", "materia");

-- AddForeignKey
ALTER TABLE "DocenteTpIa" ADD CONSTRAINT "DocenteTpIa_tpId_fkey" FOREIGN KEY ("tpId") REFERENCES "DocenteTp"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocenteMaterial" ADD CONSTRAINT "DocenteMaterial_tpId_fkey" FOREIGN KEY ("tpId") REFERENCES "DocenteTp"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocenteCorreccionIa" ADD CONSTRAINT "DocenteCorreccionIa_entregaId_fkey" FOREIGN KEY ("entregaId") REFERENCES "DocenteEntrega"("id") ON DELETE CASCADE ON UPDATE CASCADE;
