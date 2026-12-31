-- AlterTable
ALTER TABLE "DocenteCurso" ADD COLUMN     "codigoAlta" TEXT,
ADD COLUMN     "codigoAltaActivo" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "DocenteEstudiante" ADD COLUMN     "email" TEXT,
ADD COLUMN     "userId" INTEGER,
ADD COLUMN     "vinculadoAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "DocenteInvitacion" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "estudianteId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "acceptedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "sentAt" TIMESTAMP(3),
    "sendFailedAt" TIMESTAMP(3),
    "invitedByUserId" INTEGER,
    "acceptedByUserId" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DocenteInvitacion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DocenteSolicitudAlta" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "cursoId" TEXT NOT NULL,
    "userId" INTEGER NOT NULL,
    "nombreDeclarado" TEXT NOT NULL,
    "estado" TEXT NOT NULL DEFAULT 'PENDIENTE',
    "estudianteId" TEXT,
    "resueltaAt" TIMESTAMP(3),
    "resueltaPorUserId" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DocenteSolicitudAlta_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DocenteInvitacion_tokenHash_key" ON "DocenteInvitacion"("tokenHash");

-- CreateIndex
CREATE INDEX "DocenteInvitacion_estudianteId_idx" ON "DocenteInvitacion"("estudianteId");

-- CreateIndex
CREATE INDEX "DocenteInvitacion_workspaceId_idx" ON "DocenteInvitacion"("workspaceId");

-- CreateIndex
CREATE INDEX "DocenteSolicitudAlta_cursoId_estado_idx" ON "DocenteSolicitudAlta"("cursoId", "estado");

-- CreateIndex
CREATE INDEX "DocenteSolicitudAlta_workspaceId_idx" ON "DocenteSolicitudAlta"("workspaceId");

-- CreateIndex
CREATE UNIQUE INDEX "DocenteSolicitudAlta_cursoId_userId_key" ON "DocenteSolicitudAlta"("cursoId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "DocenteCurso_codigoAlta_key" ON "DocenteCurso"("codigoAlta");

-- CreateIndex
CREATE INDEX "DocenteEstudiante_userId_idx" ON "DocenteEstudiante"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "DocenteEstudiante_cursoId_userId_key" ON "DocenteEstudiante"("cursoId", "userId");

-- AddForeignKey
ALTER TABLE "DocenteEstudiante" ADD CONSTRAINT "DocenteEstudiante_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocenteInvitacion" ADD CONSTRAINT "DocenteInvitacion_estudianteId_fkey" FOREIGN KEY ("estudianteId") REFERENCES "DocenteEstudiante"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocenteSolicitudAlta" ADD CONSTRAINT "DocenteSolicitudAlta_cursoId_fkey" FOREIGN KEY ("cursoId") REFERENCES "DocenteCurso"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocenteSolicitudAlta" ADD CONSTRAINT "DocenteSolicitudAlta_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
