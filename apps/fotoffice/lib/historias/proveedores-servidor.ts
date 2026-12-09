import "server-only";
import { prisma } from "@repo/db";
import { leerRespuestasGuardadas } from "@/lib/cuestionarios/tipos";
import {
  fechaFiestaDesdeRespuestas,
  nacimientoDesdeRespuestas,
  nombreHistoriaDesdeRespuestas,
  protagonistasACompletar,
  protagonistasDesdeRespuestas,
} from "./preparacion";
import { esTipoEvento } from "./panel";
import { adivinarTipoEvento } from "./tipo-evento";
import { proveedoresDesdeRespuestas, RUBROS } from "./proveedores";
import { borrarDedicatoriasPendientes } from "./sacar";

/** Respuestas del cuestionario más reciente que contestó el cliente del proyecto de la galería. */
async function respuestasDeLaGaleria(galeriaId: string) {
  const galeria = await prisma.fotofficeGaleria.findUnique({
    where: { id: galeriaId },
    select: {
      workspaceId: true, name: true, tipoEvento: true, nombreHistoria: true, fechaFestejo: true,
      protagonistas: true, fechaNacimiento: true, proyecto: { select: { clientId: true } },
    },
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
 * Completa `protagonistas` con las cuentas de la quinceañera o de los novios del cuestionario
 * (`instagram`, `novia_instagram`, `novio_instagram`), sólo si la galería no tiene ninguno: lo que
 * Daniel cargó, editó o sacó a mano nunca se vuelve a pisar.
 */
export async function sincronizarProtagonistasDeGaleria(galeriaId: string): Promise<{ agregados: number }> {
  const datos = await respuestasDeLaGaleria(galeriaId);
  if (!datos) return { agregados: 0 };
  const lista = protagonistasACompletar(datos.galeria.protagonistas ?? [], protagonistasDesdeRespuestas(datos.respuestas));
  if (!lista) return { agregados: 0 };
  await prisma.fotofficeGaleria.update({ where: { id: galeriaId }, data: { protagonistas: lista } });
  return { agregados: lista.length };
}

/**
 * Completa la fecha de nacimiento de la quinceañera con la del cuestionario (`fecha_nacimiento`),
 * sólo si la galería no tiene una: la cargada a mano nunca se pisa. Los saludos de cumpleaños que
 * estaban pendientes se borran para que la preparación los vuelva a armar en el día del cumpleaños.
 */
export async function sincronizarNacimientoDeGaleria(galeriaId: string): Promise<{ agregados: number }> {
  const datos = await respuestasDeLaGaleria(galeriaId);
  if (!datos || datos.galeria.fechaNacimiento) return { agregados: 0 };
  const nacimiento = nacimientoDesdeRespuestas(datos.respuestas);
  if (!nacimiento) return { agregados: 0 };
  await prisma.$transaction(async (tx) => {
    await tx.fotofficeGaleria.update({ where: { id: galeriaId }, data: { fechaNacimiento: new Date(`${nacimiento}T00:00:00Z`) } });
    await borrarDedicatoriasPendientes(tx, galeriaId);
  });
  return { agregados: 1 };
}

/**
 * Completa con el cuestionario el nombre de la historia («XV Sofi», «Boda de Natali y David»:
 * sólo nombres de pila) y la fecha de la fiesta, cada uno sólo si la galería no lo tiene: lo
 * cargado a mano o leído de las fotos nunca se pisa. Con fecha nueva se borran las dedicatorias
 * pendientes para que la preparación las vuelva a armar.
 */
export async function sincronizarNombreYFechaDeGaleria(galeriaId: string): Promise<{ nombre: boolean; fecha: boolean }> {
  const datos = await respuestasDeLaGaleria(galeriaId);
  if (!datos) return { nombre: false, fecha: false };
  const g = datos.galeria;
  const tipo = esTipoEvento(g.tipoEvento) ? g.tipoEvento : adivinarTipoEvento(g.name);
  const nombre = (g.nombreHistoria ?? "").trim() ? null : nombreHistoriaDesdeRespuestas(datos.respuestas, tipo);
  const fecha = g.fechaFestejo ? null : fechaFiestaDesdeRespuestas(datos.respuestas, tipo);
  if (!nombre && !fecha) return { nombre: false, fecha: false };
  await prisma.$transaction(async (tx) => {
    await tx.fotofficeGaleria.update({
      where: { id: galeriaId },
      data: {
        ...(nombre ? { nombreHistoria: nombre } : {}),
        // Sin fechasLeidasEn: el panel la muestra como cargada a mano.
        ...(fecha ? { fechaFestejo: new Date(`${fecha}T00:00:00Z`), fechasLeidasEn: null, fechasRevisar: false } : {}),
      },
    });
    if (fecha) await borrarDedicatoriasPendientes(tx, galeriaId);
  });
  return { nombre: !!nombre, fecha: !!fecha };
}
