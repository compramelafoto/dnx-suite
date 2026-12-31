-- «Con cualquier impresa, todas las fotos donde aparece van de regalo» (CLF).
-- Tabla nueva y chica: una fila por álbum con la opción. No toca tablas ni datos existentes.
CREATE TABLE IF NOT EXISTS "AlbumPrintGiftRule" (
    "albumId" INTEGER NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AlbumPrintGiftRule_pkey" PRIMARY KEY ("albumId")
);
