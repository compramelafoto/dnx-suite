-- La entrega de galería queda emparejada con su álbum de SmugMug.
--
-- Sin estas tres columnas la entrega sólo guarda un enlace suelto (`url`), que es lo que tienen
-- hoy las 44 entregas de galería que ya existen: no alcanza para leer las fotos, porque la API de
-- SmugMug trabaja con la clave del álbum, no con su dirección pública.
--
-- Las tres son nulas y se llenan al emparejar, sin tocar la `url` que ya está. Una entrega sin
-- emparejar sigue mostrando su enlace tal cual: nada cambia para nadie hasta que se empareje.
--
-- Son las mismas tres que declara el diseño de galerías en SmugMug
-- (docs/superpowers/specs/2026-12-09-smugmug-galerias-design.md), a propósito: así la etapa de
-- subida no tiene que agregar una migración que choque con esta.
--
-- Va en las bases que tienen la tabla "CoverageDeliverable". `IF NOT EXISTS` para que repetirla
-- no cueste nada.
-- NO SE APLICA A NINGUNA BASE desde el código: se corre a mano, con el flujo de migraciones de
-- FOTOFFICE (y después `prisma migrate resolve --applied`). El SQL va PRIMERO y el código después:
-- `downloadSize` se pide con `select`, así que con el código desplegado y el SQL sin aplicar se
-- rompe toda lectura de "CoverageDeliverable", no sólo la galería.
ALTER TABLE "CoverageDeliverable"
  ADD COLUMN IF NOT EXISTS "externalProvider" TEXT,
  ADD COLUMN IF NOT EXISTS "externalAlbumUri" TEXT,
  ADD COLUMN IF NOT EXISTS "externalAlbumKey" TEXT;
