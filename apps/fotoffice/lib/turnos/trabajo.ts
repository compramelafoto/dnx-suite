import "server-only";
import { prisma, type Prisma } from "@repo/db";
import { resolverClaveDeEnlace } from "@/lib/presupuestos/enlace";
import { origenPublico } from "./correos";
import { proyectoDelToken, tokenDelTrabajo, ultimoDiaParaLaCita } from "./trabajo-puro";

/**
 * El trabajo detrás de un enlace de Turnos: el cliente reserva la cita de SU trabajo (la sesión),
 * la cita queda unida al trabajo y las tareas «desde la cita» de «Mi día» cuentan desde ese día.
 * Ver `trabajo-puro.ts` para el token y el tope de fecha.
 */

export type TrabajoDelTurno = {
  proyectoId: string;
  pedidoId: string | null;
  /** Último día permitido para la cita (null: sin tope). */
  tope: string | null;
  /** La cita activa que el trabajo ya tiene (no anulada), si hay. */
  citaActiva: { id: string; startAt: Date } | null;
};

type Lector = Pick<Prisma.TransactionClient, "fotofficeProyecto" | "fotofficeStageTaskTemplate" | "fotofficeCita">;

/** Lo que hace falta del trabajo para reservar: su pedido, el tope y si ya tiene cita. Null si no es del negocio o está suspendido. */
export async function datosDelTrabajo(cliente: Lector, workspaceId: string, proyectoId: string): Promise<TrabajoDelTurno | null> {
  const p = await cliente.fotofficeProyecto.findFirst({
    where: { id: proyectoId, workspaceId, suspendedAt: null },
    select: { id: true, pedidoId: true, eventDate: true, circuitId: true },
  });
  if (!p) return null;
  const [modelos, cita] = await Promise.all([
    p.circuitId
      ? cliente.fotofficeStageTaskTemplate.findMany({
          where: { ancla: "CITA", stage: { circuitId: p.circuitId, archivedAt: null } },
          select: { days: true },
        })
      : Promise.resolve([] as { days: number }[]),
    cliente.fotofficeCita.findFirst({
      where: { workspaceId, proyectoId: p.id, status: { not: "ANULADA" } },
      select: { id: true, startAt: true },
      orderBy: [{ startAt: "asc" }, { id: "asc" }],
    }),
  ]);
  const eventDate = p.eventDate ? (p.eventDate as Date).toISOString().slice(0, 10) : null;
  return {
    proyectoId: p.id as string,
    pedidoId: (p.pedidoId as string | null) ?? null,
    tope: ultimoDiaParaLaCita(eventDate, modelos.map((m) => m.days as number)),
    citaActiva: cita ? { id: cita.id as string, startAt: cita.startAt as Date } : null,
  };
}

/** El trabajo de un enlace de Turnos, o null si el token no es válido o el trabajo no es del negocio. */
export async function trabajoDelEnlace(workspaceId: string, token: unknown): Promise<TrabajoDelTurno | null> {
  const clave = resolverClaveDeEnlace();
  if (!clave) return null;
  const proyectoId = proyectoDelToken(token, clave);
  return proyectoId ? datosDelTrabajo(prisma, workspaceId, proyectoId) : null;
}

/** La dirección de Turnos para mandarle al cliente de este trabajo, o null si no hay cómo armarla. */
export async function enlaceDeTurnosDelTrabajo(workspaceId: string, proyectoId: string): Promise<string | null> {
  const clave = resolverClaveDeEnlace();
  if (!clave) return null;
  const branding = await prisma.fotofficeWorkspaceBranding.findUnique({ where: { workspaceId }, select: { publicSlug: true } });
  const slug = (branding?.publicSlug as string | null | undefined)?.trim();
  if (!slug) return null;
  return `${origenPublico()}/w/${encodeURIComponent(slug)}/turnos?trabajo=${encodeURIComponent(tokenDelTrabajo(proyectoId, clave))}`;
}

/** ¿El circuito del trabajo tiene tareas que cuentan desde la cita? (para mostrar el enlace en la ficha). */
export async function trabajoUsaCita(workspaceId: string, proyectoId: string): Promise<boolean> {
  const p = await prisma.fotofficeProyecto.findFirst({ where: { id: proyectoId, workspaceId }, select: { circuitId: true } });
  if (!p?.circuitId) return false;
  const n = await prisma.fotofficeStageTaskTemplate.count({ where: { ancla: "CITA", stage: { circuitId: p.circuitId as string, archivedAt: null } } });
  return n > 0;
}
