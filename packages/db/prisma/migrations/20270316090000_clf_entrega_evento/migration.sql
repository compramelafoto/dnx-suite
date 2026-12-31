-- CLF QR único de entrega: historial de eventos de entrega (En poder de la escuela, Listo, Entregado, Recibido).
CREATE TABLE IF NOT EXISTS "EntregaEvento" (
    "id" SERIAL NOT NULL,
    "tipoPedido" TEXT NOT NULL,
    "pedidoId" INTEGER NOT NULL,
    "evento" TEXT NOT NULL,
    "userId" INTEGER,
    "nota" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "EntregaEvento_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "EntregaEvento_tipoPedido_pedidoId_idx" ON "EntregaEvento"("tipoPedido", "pedidoId");
