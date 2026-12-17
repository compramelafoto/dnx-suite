import "server-only";
import { prisma } from "@repo/db";
import { isModuleEnabledForWorkspace } from "@/lib/modules/gating";
import { EQUIPO_MODULE_KEY } from "./constantes";
import { diaYMinuto, medianocheArgentina, sumarDias } from "./fechas";
import { llegadaDelDia, type Llegada, type MarcaDeEncendido } from "./ingreso";

/**
 * Anota la llegada de hoy: la primera entrada al panel y, si viene, la marca del acceso directo
 * de Windows. Sólo para quien tiene ficha activa en Equipo y con el módulo encendido. Nunca lanza:
 * se llama después de mandar la página y un error no puede tocar el panel.
 */
export async function anotarIngreso(p: {
  workspaceId: string;
  userId: number;
  ahora: Date;
  marca: MarcaDeEncendido | null;
}): Promise<void> {
  try {
    const fecha = diaYMinuto(p.ahora).fecha;
    const clave = { workspaceId_userId_fecha: { workspaceId: p.workspaceId, userId: p.userId, fecha } };
    const existente = await prisma.fotofficeEquipoIngreso.findUnique({ where: clave, select: { windowsAt: true } });
    // Ya anotado hoy y sin nada nuevo que sumar: la consulta más barata posible.
    if (existente && (existente.windowsAt || !p.marca)) return;
    if (!(await isModuleEnabledForWorkspace(p.workspaceId, EQUIPO_MODULE_KEY))) return;
    const ficha = await prisma.fotofficeEquipoFicha.findUnique({
      where: { workspaceId_userId: { workspaceId: p.workspaceId, userId: p.userId } },
      select: { activa: true },
    });
    if (!ficha?.activa) return;

    if (existente) {
      // Entró al panel antes de que corriera el acceso directo (o desde otra computadora):
      // se suma la hora de Windows sin tocar la primera entrada.
      await prisma.fotofficeEquipoIngreso.update({
        where: clave,
        data: { windowsAt: p.marca!.windowsAt, paginaAt: p.marca!.paginaAt },
      });
      return;
    }
    await prisma.fotofficeEquipoIngreso.create({
      data: {
        workspaceId: p.workspaceId,
        userId: p.userId,
        fecha,
        panelAt: p.ahora,
        windowsAt: p.marca?.windowsAt ?? null,
        paginaAt: p.marca?.paginaAt ?? null,
      },
    });
  } catch (e) {
    // Dos pestañas a la vez chocan con el índice único: la otra ya la anotó.
    if ((e as { code?: string })?.code === "P2002") return;
    console.error("[equipo] no se pudo anotar la llegada", e);
  }
}

/**
 * Las llegadas de esas personas en el rango, por `userId|fecha`. La hora de inicio de sesión es
 * la primera sesión que abrió ese día (si después cerró sesión, esa sesión ya no está).
 */
export async function llegadasDe(
  workspaceId: string,
  userIds: readonly number[],
  desde: string,
  hasta: string,
): Promise<Map<string, Llegada>> {
  const resultado = new Map<string, Llegada>();
  if (userIds.length === 0) return resultado;
  const ids = [...userIds];
  const [ingresos, sesiones] = await Promise.all([
    prisma.fotofficeEquipoIngreso.findMany({
      where: { workspaceId, userId: { in: ids }, fecha: { gte: desde, lte: hasta } },
      select: { userId: true, fecha: true, panelAt: true, windowsAt: true, paginaAt: true },
    }),
    prisma.userSession.findMany({
      where: { userId: { in: ids }, createdAt: { gte: medianocheArgentina(desde), lt: medianocheArgentina(sumarDias(hasta, 1)) } },
      select: { userId: true, createdAt: true },
      orderBy: { createdAt: "asc" },
    }),
  ]);

  const primeraSesion = new Map<string, Date>();
  for (const s of sesiones) {
    const clave = `${s.userId}|${diaYMinuto(s.createdAt).fecha}`;
    if (!primeraSesion.has(clave)) primeraSesion.set(clave, s.createdAt);
  }
  const claves = new Set([...ingresos.map((i) => `${i.userId}|${i.fecha}`), ...primeraSesion.keys()]);
  for (const clave of claves) {
    const fecha = clave.split("|")[1];
    const i = ingresos.find((x) => `${x.userId}|${x.fecha}` === clave);
    resultado.set(
      clave,
      llegadaDelDia(fecha, { windowsAt: i?.windowsAt, paginaAt: i?.paginaAt, panelAt: i?.panelAt, sesionAt: primeraSesion.get(clave) }),
    );
  }
  return resultado;
}
