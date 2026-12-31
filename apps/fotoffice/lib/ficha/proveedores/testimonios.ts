import "server-only";
import { prisma, type Prisma } from "@repo/db";
import { WEBSITE_MODULE_KEY } from "@/lib/website/constants";
import { whereCorte, type Proveedor } from "../linea-de-tiempo";
import { filas } from "./comun";

const PREFIJO_INV = "testimonios:inv:";
const PREFIJO_TES = "testimonios:tes:";

const CANAL: Record<string, string> = { EMAIL: "Por correo", WHATSAPP: "Por WhatsApp", ENLACE: "Con un enlace" };

/** Los testimonios del cliente: cuándo se le pidió y cuándo lo dejó. */
export const proveedorTestimonios: Proveedor = {
  clave: "testimonios",
  tipo: "testimonios",
  moduloVer: WEBSITE_MODULE_KEY,
  async traer(ctx, persona, antesDe, take, opciones) {
    if (!persona.clientId) return [];
    const [invitaciones, testimonios] = await Promise.all([
      prisma.fotofficeTestimonioInvitacion.findMany({
        where: { workspaceId: ctx.workspaceId, clientId: persona.clientId, AND: [whereCorte("enviadaAt", PREFIJO_INV, antesDe, opciones?.idTope) as Prisma.FotofficeTestimonioInvitacionWhereInput] },
        orderBy: [{ enviadaAt: "desc" }, { id: "desc" }],
        take: filas(take),
        select: { id: true, enviadaAt: true, canal: true },
      }),
      prisma.fotofficeTestimonio.findMany({
        where: { workspaceId: ctx.workspaceId, clientId: persona.clientId, AND: [whereCorte("createdAt", PREFIJO_TES, antesDe, opciones?.idTope) as Prisma.FotofficeTestimonioWhereInput] },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: filas(take),
        select: { id: true, createdAt: true, calificacion: true },
      }),
    ]);
    return [
      ...invitaciones.map((i) => ({
        id: `${PREFIJO_INV}${i.id}`,
        tipo: "testimonios" as const,
        fecha: i.enviadaAt,
        actor: null,
        titulo: "Se le pidió un testimonio",
        ...(i.canal && CANAL[i.canal] ? { detalle: CANAL[i.canal] } : {}),
      })),
      ...testimonios.map((t) => ({
        id: `${PREFIJO_TES}${t.id}`,
        tipo: "testimonios" as const,
        fecha: t.createdAt,
        actor: null,
        titulo: "Dejó un testimonio",
        ...(t.calificacion ? { detalle: "★".repeat(Math.max(1, Math.min(5, t.calificacion))) } : {}),
      })),
    ];
  },
};
