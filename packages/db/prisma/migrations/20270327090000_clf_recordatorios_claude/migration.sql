-- Conector ComprameLaFoto para Claude, etapa 3: borradores de recordatorio aprobados en el panel.
CREATE TABLE IF NOT EXISTS "ClaudeReminderDraft" (
    "id" TEXT NOT NULL,
    "userId" INTEGER NOT NULL,
    "message" TEXT NOT NULL,
    "orderIds" INTEGER[],
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "sentAt" TIMESTAMP(3),
    "discardedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClaudeReminderDraft_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "ClaudeReminderDraft_userId_status_idx" ON "ClaudeReminderDraft"("userId", "status");

CREATE TABLE IF NOT EXISTS "ManualOrderReminder" (
    "id" TEXT NOT NULL,
    "orderId" INTEGER NOT NULL,
    "draftId" TEXT NOT NULL,
    "userId" INTEGER NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ManualOrderReminder_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "ManualOrderReminder_orderId_key" ON "ManualOrderReminder"("orderId");
CREATE INDEX IF NOT EXISTS "ManualOrderReminder_userId_sentAt_idx" ON "ManualOrderReminder"("userId", "sentAt");

CREATE TABLE IF NOT EXISTS "OrderReminderOptOut" (
    "email" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrderReminderOptOut_pkey" PRIMARY KEY ("email")
);
