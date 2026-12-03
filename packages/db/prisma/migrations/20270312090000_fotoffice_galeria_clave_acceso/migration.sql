-- Clave de acceso común a todas las galerías de la organización (Configuración → Galería).
-- NULL = sin clave: el enlace solo alcanza para entrar, como hasta ahora.
ALTER TABLE "FotofficeGaleriaAjustes" ADD COLUMN IF NOT EXISTS "accessCode" TEXT;
