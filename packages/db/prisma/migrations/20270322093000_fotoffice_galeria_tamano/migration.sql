-- El gestor elige qué tamaño se le ofrece a la organización en cada entrega.
--
-- ORIGINAL es el archivo tal cual lo subió el voluntario; LIVIANA es X3Large de SmugMug, 1.600 px
-- de lado mayor. Arranca en LIVIANA para todas las entregas que ya existen: es lo que sirve para
-- redes, para una nota o para imprimir chico, y el original se elige a propósito.
--
-- Va en las bases que tienen la tabla "CoverageDeliverable".
ALTER TABLE "CoverageDeliverable"
  ADD COLUMN IF NOT EXISTS "downloadSize" TEXT NOT NULL DEFAULT 'LIVIANA';
