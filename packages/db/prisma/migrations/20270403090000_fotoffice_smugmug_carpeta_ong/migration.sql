-- Qué carpeta de SmugMug le corresponde a cada ONG. Tabla suelta, sin relaciones: `workspaceId`
-- y `clientId` alcanzan para filtrar y no le suman back-relations a Workspace ni a Client, que
-- son los dos modelos más cargados del esquema compartido por las cinco bases.
CREATE TABLE IF NOT EXISTS "CoverageGalleryFolder" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "folderUrlPath" TEXT NOT NULL,
    "folderUri" TEXT NOT NULL,
    "folderName" TEXT NOT NULL,
    "folderPrivacy" TEXT,
    "chosenByUserId" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CoverageGalleryFolder_pkey" PRIMARY KEY ("id")
);

-- Una sola carpeta por ONG y por institución.
CREATE UNIQUE INDEX IF NOT EXISTS "CoverageGalleryFolder_workspaceId_clientId_key"
    ON "CoverageGalleryFolder"("workspaceId", "clientId");
CREATE INDEX IF NOT EXISTS "CoverageGalleryFolder_workspaceId_idx"
    ON "CoverageGalleryFolder"("workspaceId");
