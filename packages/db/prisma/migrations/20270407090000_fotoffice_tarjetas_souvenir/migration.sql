-- FOTOFFICE, tarjetas souvenir automáticas: ajustes por espacio y un armado por trabajo.
-- Sólo agrega dos tablas nuevas: no cambia nada de lo que corre hoy. Idempotente. Sin FK a usuarios.
-- NO SE APLICA A NINGUNA BASE desde el código: se corre a mano en producción, antes del deploy, y se
-- registra con `migrate resolve`.

CREATE TABLE IF NOT EXISTS "FotofficeTarjetasAjustes" (
    "workspaceId" TEXT NOT NULL,
    "encendido" BOOLEAN NOT NULL DEFAULT false,
    "circuitId" TEXT,
    "aprobadores" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "proveedorId" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "FotofficeTarjetasAjustes_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "FotofficeTarjetasAjustes_workspaceId_key" ON "FotofficeTarjetasAjustes"("workspaceId");

CREATE TABLE IF NOT EXISTS "FotofficeTarjetasArmado" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "proyectoId" TEXT NOT NULL,
    "galeriaClienteId" TEXT NOT NULL,
    "huella" TEXT NOT NULL,
    "piezas" JSONB NOT NULL,
    "nombre" TEXT,
    "cantidad" INTEGER NOT NULL DEFAULT 60,
    "estado" TEXT NOT NULL DEFAULT 'PARA_APROBAR',
    "version" INTEGER NOT NULL DEFAULT 0,
    "aprobadoPorUserId" INTEGER,
    "aprobadoAt" TIMESTAMP(3),
    "enviadoAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "FotofficeTarjetasArmado_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "FotofficeTarjetasArmado_estado_check" CHECK ("estado" IN ('PARA_APROBAR', 'APROBADO', 'ENVIANDO', 'ENVIADO')),
    CONSTRAINT "FotofficeTarjetasArmado_cantidad_check" CHECK ("cantidad" BETWEEN 1 AND 1000),
    CONSTRAINT "FotofficeTarjetasArmado_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "FotofficeTarjetasArmado_proyectoId_fkey" FOREIGN KEY ("proyectoId") REFERENCES "FotofficeProyecto"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "FotofficeTarjetasArmado_proyectoId_key" ON "FotofficeTarjetasArmado"("proyectoId");
CREATE INDEX IF NOT EXISTS "FotofficeTarjetasArmado_workspaceId_estado_idx" ON "FotofficeTarjetasArmado"("workspaceId", "estado");
