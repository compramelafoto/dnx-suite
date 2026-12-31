-- El gestor elige qué tamaño se le ofrece a la organización en cada entrega.
--
-- ORIGINAL es el archivo tal cual lo subió el voluntario; LIVIANA es X3Large de SmugMug, 1.600 px
-- de lado mayor. Arranca en LIVIANA para todas las entregas que ya existen: es lo que sirve para
-- redes, para una nota o para imprimir chico, y el original se elige a propósito.
--
-- Va en las bases que tienen la tabla "CoverageDeliverable".
-- NO SE APLICA A NINGUNA BASE desde el código: se corre a mano, con el flujo de migraciones de
-- FOTOFFICE (y después `prisma migrate resolve --applied`). El SQL va PRIMERO y el código después:
-- `downloadSize` se pide con `select`, así que con el código desplegado y el SQL sin aplicar se
-- rompe toda lectura de "CoverageDeliverable", no sólo la galería.

ALTER TABLE "CoverageDeliverable"
  ADD COLUMN IF NOT EXISTS "downloadSize" TEXT NOT NULL DEFAULT 'LIVIANA';
