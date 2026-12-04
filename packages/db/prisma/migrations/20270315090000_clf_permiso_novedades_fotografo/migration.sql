-- CLF: permiso de novedades por fotógrafo (casilla sin marcar en la compra).
CREATE TABLE IF NOT EXISTS "ClfPhotographerNewsConsent" (
    "id" TEXT NOT NULL,
    "photographerId" INTEGER NOT NULL,
    "email" TEXT NOT NULL,
    "userId" INTEGER,
    "source" TEXT NOT NULL,
    "albumId" INTEGER,
    "orderId" INTEGER,
    "textVersion" TEXT NOT NULL,
    "consentedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ClfPhotographerNewsConsent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "ClfPhotographerNewsConsent_photographerId_email_key" ON "ClfPhotographerNewsConsent"("photographerId", "email");
CREATE INDEX IF NOT EXISTS "ClfPhotographerNewsConsent_photographerId_revokedAt_idx" ON "ClfPhotographerNewsConsent"("photographerId", "revokedAt");
CREATE INDEX IF NOT EXISTS "ClfPhotographerNewsConsent_email_idx" ON "ClfPhotographerNewsConsent"("email");
