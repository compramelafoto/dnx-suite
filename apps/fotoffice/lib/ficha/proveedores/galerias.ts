import "server-only";
import { prisma, type Prisma } from "@repo/db";
import { GALLERY_MODULE_KEY } from "@/lib/galerias/acceso";
import { whereCorte, type Proveedor } from "../linea-de-tiempo";
import { filas } from "./comun";

const PREFIJO = "galerias:";

/** Los hechos de una galería que cuentan la historia del cliente (no las visitas repetidas ni los avisos internos). */
export const TIPOS_GALERIA_EN_LINEA = [
  "PUBLICADA",
  "ENTRO",
  "SELECCION_ENVIADA",
  "SELECCION_FINALIZADA",
  "SELECCION_REACTIVADA",
  "ALBUM_REACTIVADO",
  "RONDA_ABIERTA",
  "COMPRA_PAGADA",
];

function titulo(tipo: string, galeria: string, invitado: string | null): string {
  const quien = invitado ?? "El cliente";
  switch (tipo) {
    case "PUBLICADA":
      return `Se publicó la galería ${galeria}`;
    case "ENTRO":
      return `${quien} entró a la galería ${galeria}`;
    case "SELECCION_ENVIADA":
      return `${quien} mandó su elección de ${galeria}`;
    case "SELECCION_FINALIZADA":
      return `Se cerró la elección de ${galeria}`;
    case "SELECCION_REACTIVADA":
    case "ALBUM_REACTIVADO":
      return `Se reabrió la galería ${galeria}`;
    case "RONDA_ABIERTA":
      return `Nueva ronda de fotos en ${galeria}`;
    case "COMPRA_PAGADA":
      return `${quien} compró fotos de ${galeria}`;
    default:
      return `Movimiento en la galería ${galeria}`;
  }
}

/** La actividad de las galerías del cliente: las de sus proyectos y aquellas donde está invitado. */
export const proveedorGalerias: Proveedor = {
  clave: "galerias",
  tipo: "galerias",
  moduloVer: GALLERY_MODULE_KEY,
  async traer(ctx, persona, antesDe, take, opciones) {
    if (!persona.clientId) return [];
    const [propias, invitado] = await Promise.all([
      prisma.fotofficeGaleria.findMany({ where: { workspaceId: ctx.workspaceId, proyecto: { clientId: persona.clientId, workspaceId: ctx.workspaceId } }, select: { id: true } }),
      prisma.fotofficeGaleriaCliente.findMany({ where: { workspaceId: ctx.workspaceId, clientId: persona.clientId }, select: { id: true, galeriaId: true } }),
    ]);
    const idsPropias = propias.map((g) => g.id);
    const deProyectoPropio = new Set(idsPropias);
    // En galerías de proyectos de otra persona sólo cuenta lo que hizo el propio cliente, nunca lo de otros invitados.
    const misAccesos = invitado.filter((i) => !deProyectoPropio.has(i.galeriaId)).map((i) => i.id);
    if (idsPropias.length === 0 && misAccesos.length === 0) return [];
    const eventos = await prisma.fotofficeGaleriaEvento.findMany({
      where: {
        workspaceId: ctx.workspaceId,
        type: { in: TIPOS_GALERIA_EN_LINEA },
        OR: [{ galeriaId: { in: idsPropias } }, { galeriaClienteId: { in: misAccesos } }],
        AND: [whereCorte("createdAt", PREFIJO, antesDe, opciones?.idTope) as Prisma.FotofficeGaleriaEventoWhereInput],
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: filas(take),
      select: { id: true, type: true, createdAt: true, galeriaId: true, galeria: { select: { name: true } }, galeriaCliente: { select: { name: true } } },
    });
    return eventos.map((e) => ({
      id: `${PREFIJO}${e.id}`,
      tipo: "galerias" as const,
      fecha: e.createdAt,
      actor: null,
      titulo: titulo(e.type, e.galeria.name, e.galeriaCliente?.name ?? null),
      enlace: e.galeriaId ? `/galerias/${encodeURIComponent(e.galeriaId)}` : undefined,
    }));
  },
};
