-- CLF campañas: bandeja del fotógrafo con las respuestas de sus clientes.
CREATE TABLE IF NOT EXISTS "ClfPhotographerInboxMessage" (
    "id" TEXT NOT NULL,
    "photographerId" INTEGER NOT NULL,
    "campaignId" TEXT NOT NULL,
    "sendId" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "fromEmail" TEXT NOT NULL,
    "fromName" TEXT,
    "toEmail" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "messageId" TEXT,
    "inReplyTo" TEXT,
    "references" TEXT,
    "resendId" TEXT,
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ClfPhotographerInboxMessage_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "ClfPhotographerInboxMessage_resendId_key" ON "ClfPhotographerInboxMessage"("resendId");
CREATE INDEX IF NOT EXISTS "ClfPhotographerInboxMessage_photographerId_createdAt_idx" ON "ClfPhotographerInboxMessage"("photographerId", "createdAt");
CREATE INDEX IF NOT EXISTS "ClfPhotographerInboxMessage_sendId_createdAt_idx" ON "ClfPhotographerInboxMessage"("sendId", "createdAt");
