-- El acceso de una organización a la galería de su evento, y lo que se bajó.
--
-- "CoverageGalleryAccess": el enlace con clave que recibe la organización. En la base va sólo el
-- hash del token (único), nunca el token: el servidor lo vuelve a derivar cuando el gestor quiere
-- copiarlo. Regenerar cambia "tokenIssuedAt" y el enlace anterior deja de andar en el mismo
-- instante; anular llena "revokedAt". "firstSeenAt"/"lastSeenAt" son lo que el gestor ve para
-- saber que la organización entró.
--
-- "CoverageGalleryDownload": qué foto suelta se bajó y en qué tamaño. "descargar todas" pasa por
-- SmugMug y no deja registro nuestro, y eso está dicho en la pantalla. Anular un acceso NO borra
-- estas filas.
--
-- Los dos borrados en cascada son a propósito: si la entrega se borra, su acceso muere con ella y
-- el token deja de abrir nada.
--
-- Va en las bases que tienen la tabla "CoverageDeliverable".
-- NO SE APLICA A NINGUNA BASE desde el código: se corre a mano, con el flujo de migraciones de
-- FOTOFFICE (y después `prisma migrate resolve --applied`). El SQL va PRIMERO y el código después:
-- `downloadSize` se pide con `select`, así que con el código desplegado y el SQL sin aplicar se
-- rompe toda lectura de "CoverageDeliverable", no sólo la galería.
CREATE TABLE IF NOT EXISTS "CoverageGalleryAccess" (
  "id"            TEXT NOT NULL,
  "workspaceId"   TEXT NOT NULL,
  "deliverableId" TEXT NOT NULL,
  "clientId"      TEXT,
  "name"          TEXT NOT NULL,
  "email"         TEXT,
  "phone"         TEXT,
  "tokenHash"     TEXT NOT NULL,
  "tokenIssuedAt" TIMESTAMP(3) NOT NULL,
  "revokedAt"     TIMESTAMP(3),
  "firstSeenAt"   TIMESTAMP(3),
  "lastSeenAt"    TIMESTAMP(3),
  "createdAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"     TIMESTAMP(3) NOT NULL,

  CONSTRAINT "CoverageGalleryAccess_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "CoverageGalleryAccess_tokenHash_key"
  ON "CoverageGalleryAccess" ("tokenHash");
CREATE INDEX IF NOT EXISTS "CoverageGalleryAccess_deliverableId_idx"
  ON "CoverageGalleryAccess" ("deliverableId");
CREATE INDEX IF NOT EXISTS "CoverageGalleryAccess_workspaceId_idx"
  ON "CoverageGalleryAccess" ("workspaceId");

CREATE TABLE IF NOT EXISTS "CoverageGalleryDownload" (
  "id"       TEXT NOT NULL,
  "accessId" TEXT NOT NULL,
  "imageKey" TEXT NOT NULL,
  "size"     TEXT NOT NULL,
  "at"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "CoverageGalleryDownload_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "CoverageGalleryDownload_accessId_at_idx"
  ON "CoverageGalleryDownload" ("accessId", "at");

DO $$
BEGIN
  ALTER TABLE "CoverageGalleryAccess"
    ADD CONSTRAINT "CoverageGalleryAccess_deliverableId_fkey"
    FOREIGN KEY ("deliverableId") REFERENCES "CoverageDeliverable"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE "CoverageGalleryDownload"
    ADD CONSTRAINT "CoverageGalleryDownload_accessId_fkey"
    FOREIGN KEY ("accessId") REFERENCES "CoverageGalleryAccess"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;
