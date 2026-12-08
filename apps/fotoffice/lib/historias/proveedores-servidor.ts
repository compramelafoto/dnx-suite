import "server-only";
import { prisma } from "@repo/db";
import { leerRespuestasGuardadas } from "@/lib/cuestionarios/tipos";
import { protagonistasDesdeRespuestas, unirProtagonistas } from "./preparacion";
import { proveedoresDesdeRespuestas, RUBROS } from "./proveedores";

/** Respuestas del cuestionario más reciente que contestó el cliente del proyecto de la galería. */
async function respuestasDeLaGaleria(galeriaId: string) {
  const galeria = await prisma.fotofficeGaleria.findUnique({
    where: { id: galeriaId },
    select: { workspaceId: true, protagonistas: true, proyecto: { select: { clientId: true } } },
  });
  const clientId = galeria?.proyecto?.clientId;
  if (!galeria || !clientId) return null;
  const envio = await prisma.fotofficeCuestionarioEnvio.findFirst({
    where: { workspaceId: galeria.workspaceId, clientId, estado: "RESPONDIDO" },
    orderBy: [{ respondidoEn: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
    select: { respuestas: true },
  });
  if (!envio) return null;
  return { galeria, respuestas: leerRespuestasGuardadas(envio.respuestas) };
}

/**
 * Vuelve a armar los proveedores de la galería con lo que el cliente contestó en el cuestionario
 * (galería → proyecto → cliente → envío respondido más reciente). Sólo borra y recrea las filas
 * `CUESTIONARIO`; las `MANUAL` no se tocan y, si hay una manual del mismo rubro, esa manda.
 */
export async function sincronizarProveedoresDeGaleria(galeriaId: string): Promise<{ agregados: number }> {
  const datos = await respuestasDeLaGaleria(galeriaId);
  if (!datos) return { agregados: 0 };
  const { galeria } = datos;

  const proveedores = proveedoresDesdeRespuestas(datos.respuestas);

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

/**
 * Suma a `protagonistas` las cuentas de la quinceañera o de los novios que vienen del cuestionario
 * (`instagram`, `novia_instagram`, `novio_instagram`). Nunca saca ni cambia las cargadas a mano.
 */
export async function sincronizarProtagonistasDeGaleria(galeriaId: string): Promise<{ agregados: number }> {
  const datos = await respuestasDeLaGaleria(galeriaId);
  if (!datos) return { agregados: 0 };
  const actuales = datos.galeria.protagonistas ?? [];
  const { lista, cambio } = unirProtagonistas(actuales, protagonistasDesdeRespuestas(datos.respuestas));
  if (!cambio) return { agregados: 0 };
  await prisma.fotofficeGaleria.update({ where: { id: galeriaId }, data: { protagonistas: lista } });
  return { agregados: lista.length - actuales.length };
}
