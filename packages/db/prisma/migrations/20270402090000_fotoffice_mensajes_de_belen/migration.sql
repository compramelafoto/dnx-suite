-- Lo que Belén le contesta a Daniel desde el cartel de amor. Tabla suelta, sin relaciones.
CREATE TABLE IF NOT EXISTS "FotofficeMensajeDeBelen" (
    "id" TEXT NOT NULL,
    "userId" INTEGER NOT NULL,
    "deQuien" TEXT NOT NULL,
    "frase" TEXT NOT NULL,
    "picante" BOOLEAN NOT NULL DEFAULT false,
    "boton" TEXT NOT NULL,
    "texto" TEXT,
    "leidoAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FotofficeMensajeDeBelen_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "FotofficeMensajeDeBelen_createdAt_idx" ON "FotofficeMensajeDeBelen"("createdAt");
CREATE INDEX IF NOT EXISTS "FotofficeMensajeDeBelen_leidoAt_idx" ON "FotofficeMensajeDeBelen"("leidoAt");
