-- Instagram de quien se registra en un álbum (sin arroba). Va en todas las bases ANTES del deploy.
ALTER TABLE "AlbumInterest" ADD COLUMN IF NOT EXISTS "instagram" TEXT;
