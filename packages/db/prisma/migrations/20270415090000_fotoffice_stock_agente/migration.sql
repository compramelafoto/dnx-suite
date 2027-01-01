-- FOTOFFICE, agente de Stock y compras: faltantes, conteo semanal, propuestas de compra, la demora de
-- cada insumo y su lugar entre los agentes.
-- Sólo agrega tablas, una columna, índices y restricciones, y amplía la lista de agentes admitidos: no
-- cambia nada de lo que corre hoy. Idempotente. Sin FK a usuarios, como el resto de las cuentas del equipo.
-- NO SE APLICA A NINGUNA BASE desde el código: se corre a mano en producción, antes del deploy, y se
-- registra con `migrate resolve`.

CREATE TABLE IF NOT EXISTS "FotofficeFaltante" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "productId" TEXT,
    "texto" TEXT,
    "comentario" TEXT,
    "motivo" TEXT NOT NULL,
    "origen" TEXT NOT NULL,
    "creadoPorUserId" INTEGER,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FotofficeFaltante_pkey" PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "FotofficeConteoStock" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "semana" DATE NOT NULL,
    "estado" TEXT NOT NULL DEFAULT 'PENDIENTE',
    "hechoPorUserId" INTEGER,
    "hechoEn" TIMESTAMP(3),
    "recordadoEn" TIMESTAMP(3),
    "pasadoADanielEn" TIMESTAMP(3),
    CONSTRAINT "FotofficeConteoStock_pkey" PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "FotofficeConteoStockRenglon" (
    "id" TEXT NOT NULL,
    "conteoId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "sistema" INTEGER NOT NULL,
    "contado" INTEGER,
    "detalle" JSONB,
    "movimientoId" TEXT,
    "diferenciaGrande" BOOLEAN NOT NULL DEFAULT false,
    "deshecho" BOOLEAN NOT NULL DEFAULT false,
    "orden" INTEGER NOT NULL,
    CONSTRAINT "FotofficeConteoStockRenglon_pkey" PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "FotofficePropuestaCompra" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "semana" DATE NOT NULL,
    "estado" TEXT NOT NULL DEFAULT 'PENDIENTE_SABI',
    "urgente" BOOLEAN NOT NULL DEFAULT false,
    "resumen" TEXT NOT NULL,
    "notaDaniel" TEXT,
    "sinConteo" BOOLEAN NOT NULL DEFAULT false,
    "venceEn" TIMESTAMP(3) NOT NULL,
    "creadaEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resueltaEn" TIMESTAMP(3),
    "resueltaPor" INTEGER,
    CONSTRAINT "FotofficePropuestaCompra_pkey" PRIMARY KEY ("id")
);
CREATE TABLE IF NOT EXISTS "FotofficePropuestaCompraRenglon" (
    "id" TEXT NOT NULL,
    "propuestaId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "cantidad" INTEGER NOT NULL,
    "unidadCompra" TEXT,
    "proveedorId" TEXT,
    "porque" TEXT NOT NULL,
    "origen" TEXT NOT NULL DEFAULT 'AGENTE',
    "estado" TEXT NOT NULL DEFAULT 'PROPUESTO',
    "pedidoEn" TIMESTAMP(3),
    "recibidoEn" TIMESTAMP(3),
    "recordadoEn" TIMESTAMP(3),
    "avisoDanielEn" TIMESTAMP(3),
    CONSTRAINT "FotofficePropuestaCompraRenglon_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "FotofficeInsumo" ADD COLUMN IF NOT EXISTS "demoraDias" INTEGER;
ALTER TABLE "FotofficePropuestaCompra" ADD COLUMN IF NOT EXISTS "recordadaDanielEn" TIMESTAMP(3);

CREATE INDEX IF NOT EXISTS "FotofficeFaltante_workspaceId_creadoEn_idx" ON "FotofficeFaltante"("workspaceId", "creadoEn");
CREATE INDEX IF NOT EXISTS "FotofficeFaltante_productId_idx" ON "FotofficeFaltante"("productId");
CREATE UNIQUE INDEX IF NOT EXISTS "FotofficeConteoStock_workspaceId_semana_key" ON "FotofficeConteoStock"("workspaceId", "semana");
CREATE UNIQUE INDEX IF NOT EXISTS "FotofficeConteoStockRenglon_conteoId_productId_key" ON "FotofficeConteoStockRenglon"("conteoId", "productId");
CREATE INDEX IF NOT EXISTS "FotofficeConteoStockRenglon_conteoId_idx" ON "FotofficeConteoStockRenglon"("conteoId");
CREATE INDEX IF NOT EXISTS "FotofficeConteoStockRenglon_productId_idx" ON "FotofficeConteoStockRenglon"("productId");
CREATE UNIQUE INDEX IF NOT EXISTS "FotofficePropuestaCompra_workspaceId_semana_urgente_key" ON "FotofficePropuestaCompra"("workspaceId", "semana", "urgente");
CREATE INDEX IF NOT EXISTS "FotofficePropuestaCompra_workspaceId_estado_idx" ON "FotofficePropuestaCompra"("workspaceId", "estado");
CREATE UNIQUE INDEX IF NOT EXISTS "FotofficePropuestaCompraRenglon_propuestaId_productId_key" ON "FotofficePropuestaCompraRenglon"("propuestaId", "productId");
CREATE INDEX IF NOT EXISTS "FotofficePropuestaCompraRenglon_propuestaId_idx" ON "FotofficePropuestaCompraRenglon"("propuestaId");
CREATE INDEX IF NOT EXISTS "FotofficePropuestaCompraRenglon_productId_idx" ON "FotofficePropuestaCompraRenglon"("productId");
CREATE INDEX IF NOT EXISTS "FotofficePropuestaCompraRenglon_proveedorId_idx" ON "FotofficePropuestaCompraRenglon"("proveedorId");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FotofficeFaltante_workspaceId_fkey') THEN
    ALTER TABLE "FotofficeFaltante" ADD CONSTRAINT "FotofficeFaltante_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FotofficeFaltante_productId_fkey') THEN
    ALTER TABLE "FotofficeFaltante" ADD CONSTRAINT "FotofficeFaltante_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FotofficeConteoStock_workspaceId_fkey') THEN
    ALTER TABLE "FotofficeConteoStock" ADD CONSTRAINT "FotofficeConteoStock_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FotofficeConteoStockRenglon_conteoId_fkey') THEN
    ALTER TABLE "FotofficeConteoStockRenglon" ADD CONSTRAINT "FotofficeConteoStockRenglon_conteoId_fkey" FOREIGN KEY ("conteoId") REFERENCES "FotofficeConteoStock"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FotofficeConteoStockRenglon_productId_fkey') THEN
    ALTER TABLE "FotofficeConteoStockRenglon" ADD CONSTRAINT "FotofficeConteoStockRenglon_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FotofficePropuestaCompra_workspaceId_fkey') THEN
    ALTER TABLE "FotofficePropuestaCompra" ADD CONSTRAINT "FotofficePropuestaCompra_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FotofficePropuestaCompraRenglon_propuestaId_fkey') THEN
    ALTER TABLE "FotofficePropuestaCompraRenglon" ADD CONSTRAINT "FotofficePropuestaCompraRenglon_propuestaId_fkey" FOREIGN KEY ("propuestaId") REFERENCES "FotofficePropuestaCompra"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FotofficePropuestaCompraRenglon_productId_fkey') THEN
    ALTER TABLE "FotofficePropuestaCompraRenglon" ADD CONSTRAINT "FotofficePropuestaCompraRenglon_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FotofficePropuestaCompraRenglon_proveedorId_fkey') THEN
    ALTER TABLE "FotofficePropuestaCompraRenglon" ADD CONSTRAINT "FotofficePropuestaCompraRenglon_proveedorId_fkey" FOREIGN KEY ("proveedorId") REFERENCES "FotofficeProveedor"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FotofficeFaltante_motivo_check') THEN
    ALTER TABLE "FotofficeFaltante" ADD CONSTRAINT "FotofficeFaltante_motivo_check" CHECK ("motivo" IN ('POCO', 'AGOTADO', 'PEDIDO_SIN_STOCK'));
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FotofficeFaltante_origen_check') THEN
    ALTER TABLE "FotofficeFaltante" ADD CONSTRAINT "FotofficeFaltante_origen_check" CHECK ("origen" IN ('MI_DIA', 'TELEGRAM'));
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FotofficeConteoStock_estado_check') THEN
    ALTER TABLE "FotofficeConteoStock" ADD CONSTRAINT "FotofficeConteoStock_estado_check" CHECK ("estado" IN ('PENDIENTE', 'HECHO', 'VENCIDO'));
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FotofficePropuestaCompra_estado_check') THEN
    ALTER TABLE "FotofficePropuestaCompra" ADD CONSTRAINT "FotofficePropuestaCompra_estado_check" CHECK ("estado" IN ('PENDIENTE_SABI', 'PENDIENTE_DANIEL', 'APROBADA', 'DESCARTADA', 'VENCIDA'));
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FotofficePropuestaCompraRenglon_origen_check') THEN
    ALTER TABLE "FotofficePropuestaCompraRenglon" ADD CONSTRAINT "FotofficePropuestaCompraRenglon_origen_check" CHECK ("origen" IN ('AGENTE', 'SABI'));
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FotofficePropuestaCompraRenglon_estado_check') THEN
    ALTER TABLE "FotofficePropuestaCompraRenglon" ADD CONSTRAINT "FotofficePropuestaCompraRenglon_estado_check" CHECK ("estado" IN ('PROPUESTO', 'SACADO', 'PEDIDO', 'RECIBIDO'));
  END IF;
END $$;

-- Sin esto la base rechaza asignarle responsable al agente nuevo y registrar sus mensajes de Telegram.
ALTER TABLE "FotofficeAgenteResponsable" DROP CONSTRAINT IF EXISTS "FotofficeAgenteResponsable_agente_check";
ALTER TABLE "FotofficeAgenteResponsable" ADD CONSTRAINT "FotofficeAgenteResponsable_agente_check" CHECK ("agente" IN ('PERIODISTA', 'VENDEDOR', 'SALUDOS', 'COBRANZAS', 'SEGUIMIENTO', 'STOCK'));
ALTER TABLE "FotofficeAgenteMensaje" DROP CONSTRAINT IF EXISTS "FotofficeAgenteMensaje_agente_check";
ALTER TABLE "FotofficeAgenteMensaje" ADD CONSTRAINT "FotofficeAgenteMensaje_agente_check" CHECK ("agente" IN ('PERIODISTA', 'VENDEDOR', 'SALUDOS', 'COBRANZAS', 'SEGUIMIENTO', 'STOCK'));
