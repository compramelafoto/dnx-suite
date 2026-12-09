-- Atención al público: a quiénes pasa el bot los chats del estudio.
ALTER TABLE "FotofficeWaConexion" ADD COLUMN IF NOT EXISTS "atencionUserIds" INTEGER[] NOT NULL DEFAULT ARRAY[]::INTEGER[];
