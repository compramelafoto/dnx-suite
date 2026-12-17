-- CLF celular del equipo: celulares vinculados de un fotógrafo (código de un solo uso + token, sólo hashes) y celular que registró cada evento de entrega.
-- AlterTable
ALTER TABLE "EntregaEvento" ADD COLUMN     "dispositivoId" INTEGER;

-- CreateTable
CREATE TABLE "DispositivoDeEquipo" (
    "id" SERIAL NOT NULL,
    "fotografoId" INTEGER NOT NULL,
    "nombre" TEXT NOT NULL,
    "codigoHash" TEXT,
    "codigoVenceAt" TIMESTAMP(3),
    "tokenHash" TEXT,
    "vinculadoAt" TIMESTAMP(3),
    "venceAt" TIMESTAMP(3),
    "ultimoUsoAt" TIMESTAMP(3),
    "bajaAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DispositivoDeEquipo_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DispositivoDeEquipo_codigoHash_key" ON "DispositivoDeEquipo"("codigoHash");

-- CreateIndex
CREATE UNIQUE INDEX "DispositivoDeEquipo_tokenHash_key" ON "DispositivoDeEquipo"("tokenHash");

-- CreateIndex
CREATE INDEX "DispositivoDeEquipo_fotografoId_idx" ON "DispositivoDeEquipo"("fotografoId");

-- AddForeignKey
ALTER TABLE "DispositivoDeEquipo" ADD CONSTRAINT "DispositivoDeEquipo_fotografoId_fkey" FOREIGN KEY ("fotografoId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
