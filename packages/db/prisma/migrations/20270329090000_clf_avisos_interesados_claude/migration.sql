-- Conector ComprameLaFoto para Claude: avisos especiales a interesados de un álbum.
ALTER TABLE "ClaudeReminderDraft" ADD COLUMN IF NOT EXISTS "kind" TEXT NOT NULL DEFAULT 'PEDIDOS';
ALTER TABLE "ClaudeReminderDraft" ADD COLUMN IF NOT EXISTS "albumId" INTEGER;
ALTER TABLE "ClaudeReminderDraft" ADD COLUMN IF NOT EXISTS "interestIds" INTEGER[] NOT NULL DEFAULT ARRAY[]::INTEGER[];

CREATE TABLE IF NOT EXISTS "ManualInterestNotice" (
    "id" TEXT NOT NULL,
    "interestId" INTEGER NOT NULL,
    "albumId" INTEGER NOT NULL,
    "draftId" TEXT NOT NULL,
    "userId" INTEGER NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ManualInterestNotice_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "ManualInterestNotice_draftId_interestId_key" ON "ManualInterestNotice"("draftId", "interestId");
CREATE INDEX IF NOT EXISTS "ManualInterestNotice_albumId_sentAt_idx" ON "ManualInterestNotice"("albumId", "sentAt");
CREATE INDEX IF NOT EXISTS "ManualInterestNotice_userId_sentAt_idx" ON "ManualInterestNotice"("userId", "sentAt");
