-- Institución que no cobra cuota (Foto Positiva y cualquier grupo de voluntarios).
--
-- Con esto encendido el alta pública se publica sin exigir Mercado Pago ni valor de cuota, y
-- aprobar no genera ningún cargo. Apagado por defecto: para toda institución que ya existe,
-- nada cambia.
--
-- Va en las 3 bases que tienen la tabla (FOTOFFICE/FotoRank, CompraMeLaFoto producción y
-- Clickatón). InfoSpot no la tiene. Ver la memoria del proyecto sobre el schema compartido.
ALTER TABLE "MembershipDuesSettings"
  ADD COLUMN IF NOT EXISTS "freeMembership" BOOLEAN NOT NULL DEFAULT false;
