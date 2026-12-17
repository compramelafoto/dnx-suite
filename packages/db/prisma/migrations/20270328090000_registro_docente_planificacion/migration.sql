-- AlterTable
ALTER TABLE "DocenteCurso" ADD COLUMN     "planificacionId" TEXT;

-- CreateTable
CREATE TABLE "DocentePlanificacion" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "titulo" TEXT NOT NULL,
    "materia" TEXT NOT NULL,
    "anio" TEXT NOT NULL,
    "nivel" TEXT NOT NULL,
    "descripcion" TEXT,
    "copiadaDeId" TEXT,
    "copiadaDeVersionId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DocentePlanificacion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DocentePlanUnidad" (
    "id" TEXT NOT NULL,
    "planificacionId" TEXT NOT NULL,
    "orden" INTEGER NOT NULL,
    "titulo" TEXT NOT NULL,
    "descripcion" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DocentePlanUnidad_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DocentePlanClase" (
    "id" TEXT NOT NULL,
    "planificacionId" TEXT NOT NULL,
    "unidadId" TEXT NOT NULL,
    "orden" INTEGER NOT NULL,
    "titulo" TEXT NOT NULL,
    "temas" TEXT NOT NULL DEFAULT '',
    "tarea" TEXT,
    "tpModelo" JSONB,
    "notasPrivadas" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DocentePlanClase_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DocentePlanMaterial" (
    "id" TEXT NOT NULL,
    "claseId" TEXT NOT NULL,
    "orden" INTEGER NOT NULL,
    "tipo" TEXT NOT NULL,
    "titulo" TEXT NOT NULL,
    "clave" TEXT,
    "nombreArchivo" TEXT,
    "mime" TEXT,
    "tamano" INTEGER,
    "url" TEXT,
    "referencia" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DocentePlanMaterial_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DocenteAvance" (
    "id" TEXT NOT NULL,
    "cursoId" TEXT NOT NULL,
    "claseId" TEXT NOT NULL,
    "planClaseId" TEXT,
    "estado" TEXT NOT NULL,
    "nota" TEXT,
    "numero" INTEGER NOT NULL,
    "titulo" TEXT NOT NULL,
    "temas" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DocenteAvance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DocenteBibliotecaVersion" (
    "id" TEXT NOT NULL,
    "planificacionId" TEXT,
    "workspaceId" TEXT NOT NULL,
    "numero" INTEGER NOT NULL,
    "titulo" TEXT NOT NULL,
    "materia" TEXT NOT NULL,
    "anio" TEXT NOT NULL,
    "nivel" TEXT NOT NULL,
    "descripcion" TEXT,
    "autorNombre" TEXT NOT NULL,
    "visibilidad" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "contenido" JSONB NOT NULL,
    "cantidadUnidades" INTEGER NOT NULL,
    "cantidadClases" INTEGER NOT NULL,
    "copias" INTEGER NOT NULL DEFAULT 0,
    "publicadaAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "retiradaAt" TIMESTAMP(3),
    "retiradaPorUserId" INTEGER,

    CONSTRAINT "DocenteBibliotecaVersion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DocentePlanificacion_workspaceId_idx" ON "DocentePlanificacion"("workspaceId");

-- CreateIndex
CREATE INDEX "DocentePlanUnidad_planificacionId_idx" ON "DocentePlanUnidad"("planificacionId");

-- CreateIndex
CREATE INDEX "DocentePlanClase_unidadId_idx" ON "DocentePlanClase"("unidadId");

-- CreateIndex
CREATE INDEX "DocentePlanClase_planificacionId_idx" ON "DocentePlanClase"("planificacionId");

-- CreateIndex
CREATE INDEX "DocentePlanMaterial_claseId_idx" ON "DocentePlanMaterial"("claseId");

-- CreateIndex
CREATE INDEX "DocenteAvance_cursoId_idx" ON "DocenteAvance"("cursoId");

-- CreateIndex
CREATE INDEX "DocenteAvance_claseId_idx" ON "DocenteAvance"("claseId");

-- CreateIndex
CREATE INDEX "DocenteAvance_planClaseId_idx" ON "DocenteAvance"("planClaseId");

-- CreateIndex
CREATE INDEX "DocenteCurso_planificacionId_idx" ON "DocenteCurso"("planificacionId");

-- CreateIndex
CREATE UNIQUE INDEX "DocenteBibliotecaVersion_token_key" ON "DocenteBibliotecaVersion"("token");

-- CreateIndex
CREATE INDEX "DocenteBibliotecaVersion_visibilidad_retiradaAt_idx" ON "DocenteBibliotecaVersion"("visibilidad", "retiradaAt");

-- CreateIndex
CREATE INDEX "DocenteBibliotecaVersion_materia_anio_idx" ON "DocenteBibliotecaVersion"("materia", "anio");

-- CreateIndex
CREATE UNIQUE INDEX "DocenteBibliotecaVersion_planificacionId_numero_key" ON "DocenteBibliotecaVersion"("planificacionId", "numero");

-- AddForeignKey
ALTER TABLE "DocenteCurso" ADD CONSTRAINT "DocenteCurso_planificacionId_fkey" FOREIGN KEY ("planificacionId") REFERENCES "DocentePlanificacion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocentePlanUnidad" ADD CONSTRAINT "DocentePlanUnidad_planificacionId_fkey" FOREIGN KEY ("planificacionId") REFERENCES "DocentePlanificacion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocentePlanClase" ADD CONSTRAINT "DocentePlanClase_planificacionId_fkey" FOREIGN KEY ("planificacionId") REFERENCES "DocentePlanificacion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocentePlanClase" ADD CONSTRAINT "DocentePlanClase_unidadId_fkey" FOREIGN KEY ("unidadId") REFERENCES "DocentePlanUnidad"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocentePlanMaterial" ADD CONSTRAINT "DocentePlanMaterial_claseId_fkey" FOREIGN KEY ("claseId") REFERENCES "DocentePlanClase"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocenteAvance" ADD CONSTRAINT "DocenteAvance_cursoId_fkey" FOREIGN KEY ("cursoId") REFERENCES "DocenteCurso"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocenteAvance" ADD CONSTRAINT "DocenteAvance_claseId_fkey" FOREIGN KEY ("claseId") REFERENCES "DocenteClase"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocenteAvance" ADD CONSTRAINT "DocenteAvance_planClaseId_fkey" FOREIGN KEY ("planClaseId") REFERENCES "DocentePlanClase"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocenteBibliotecaVersion" ADD CONSTRAINT "DocenteBibliotecaVersion_planificacionId_fkey" FOREIGN KEY ("planificacionId") REFERENCES "DocentePlanificacion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

