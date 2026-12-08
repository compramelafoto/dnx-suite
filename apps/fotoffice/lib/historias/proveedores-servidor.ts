import "server-only";
import { prisma } from "@repo/db";
import { leerRespuestasGuardadas } from "@/lib/cuestionarios/tipos";
import { proveedoresDesdeRespuestas, RUBROS } from "./proveedores";

/**
 * Vuelve a armar los proveedores de la galería con lo que el cliente contestó en el cuestionario
 * (galería → proyecto → cliente → envío respondido más reciente). Sólo borra y recrea las filas
 * `CUESTIONARIO`; las `MANUAL` no se tocan y, si hay una manual del mismo rubro, esa manda.
 */
export async function sincronizarProveedoresDeGaleria(galeriaId: string): Promise<{ agregados: number }> {
  const galeria = await prisma.fotofficeGaleria.findUnique({
    where: { id: galeriaId },
    select: { workspaceId: true, proyecto: { select: { clientId: true } } },
  });
  const clientId = galeria?.proyecto?.clientId;
  if (!galeria || !clientId) return { agregados: 0 };

  const envio = await prisma.fotofficeCuestionarioEnvio.findFirst({
    where: { workspaceId: galeria.workspaceId, clientId, estado: "RESPONDIDO" },
    orderBy: [{ respondidoEn: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
    select: { respuestas: true },
  });
  if (!envio) return { agregados: 0 };

  const proveedores = proveedoresDesdeRespuestas(leerRespuestasGuardadas(envio.respuestas));

  return prisma.$transaction(async (tx) => {
    await tx.fotofficeGaleriaProveedor.deleteMany({ where: { galeriaId, origen: "CUESTIONARIO" } });
    const manuales = await tx.fotofficeGaleriaProveedor.findMany({ where: { galeriaId, origen: "MANUAL" }, select: { rubro: true } });
    const conManual = new Set(manuales.map((m) => m.rubro));
    const nuevos = proveedores.filter((p) => !conManual.has(p.rubro));
    if (nuevos.length > 0) {
      await tx.fotofficeGaleriaProveedor.createMany({
        data: nuevos.map((p) => ({
          workspaceId: galeria.workspaceId,
          galeriaId,
          rubro: p.rubro,
          nombre: p.nombre,
          instagram: p.instagram,
          origen: "CUESTIONARIO",
          orden: Math.max(0, RUBROS.indexOf(p.rubro)),
        })),
      });
    }
    return { agregados: nuevos.length };
  });
}
