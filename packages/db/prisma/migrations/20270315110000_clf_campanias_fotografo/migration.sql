-- CLF créditos, etapa 2: campañas de correo del fotógrafo a clientes con permiso.
CREATE TABLE IF NOT EXISTS "ClfPhotographerCampaign" (
    "id" TEXT NOT NULL,
    "photographerId" INTEGER NOT NULL,
    "subject" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "buttonLabel" TEXT,
    "buttonUrl" TEXT,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "currency" TEXT NOT NULL,
    "pricePerRecipientMinor" INTEGER NOT NULL DEFAULT 0,
    "recipientsCount" INTEGER NOT NULL DEFAULT 0,
    "chargedMinor" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "queuedAt" TIMESTAMP(3),
    "sentAt" TIMESTAMP(3),
    CONSTRAINT "ClfPhotographerCampaign_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "ClfPhotographerCampaign_photographerId_createdAt_idx" ON "ClfPhotographerCampaign"("photographerId", "createdAt");
CREATE INDEX IF NOT EXISTS "ClfPhotographerCampaign_status_idx" ON "ClfPhotographerCampaign"("status");

CREATE TABLE IF NOT EXISTS "ClfPhotographerCampaignSend" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "photographerId" INTEGER NOT NULL,
    "consentId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "providerMessageId" TEXT,
    "error" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "sentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ClfPhotographerCampaignSend_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "ClfPhotographerCampaignSend_campaignId_email_key" ON "ClfPhotographerCampaignSend"("campaignId", "email");
CREATE INDEX IF NOT EXISTS "ClfPhotographerCampaignSend_status_createdAt_idx" ON "ClfPhotographerCampaignSend"("status", "createdAt");
CREATE INDEX IF NOT EXISTS "ClfPhotographerCampaignSend_photographerId_email_createdAt_idx" ON "ClfPhotographerCampaignSend"("photographerId", "email", "createdAt");
