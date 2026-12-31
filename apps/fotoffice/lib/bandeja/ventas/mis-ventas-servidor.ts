import "server-only";
import { prisma, type Prisma } from "@repo/db";
import { normalizarRol } from "@/lib/access/roles";
import { leerAjustes as leerAjustesConsultas } from "@/lib/consultas/ajustes";
import { etiquetaDeUsuario } from "@/lib/listado/acceso";
import { decimalArsToMinor } from "@/lib/membership/money";
import { puedeVerBandeja, type CtxBandeja } from "../acceso";
import { personasDeLaBandeja, type PersonaDeLaBandeja } from "../equipo";
import { clasificarSistema, PREFIJO_LIBERACION, rangoDelMes, resumirVentas, SUFIJO_TOMA, type FilaVentas } from "./mis-ventas";

export type MisVentas = {
  /** `AAAA-MM` del mes mostrado. */
  mes: string;
  /** Dueño y administradores ven a todo el equipo; el resto, sólo su fila. */
  todos: boolean;
  /** Porcentaje de comisión de hoy (el mismo con que se anotan y recalculan las comisiones). */
  pct: number;
  filas: FilaVentas[];
};

type Deps = { ahora?: Date; personas?: (workspaceId: string) => Promise<PersonaDeLaBandeja[]> };

/** Dueño y administradores del workspace. */
export function veTodoElEquipo(role: string | null | undefined): boolean {
  const r = normalizarRol(role);
  return r === "OWNER" || r === "ADMIN";
}

/**
 * Los pedidos de `quien` que tuvieron algún cobro sin anular en [desde, hasta), con su PRIMER cobro
 * de siempre: lo que `resumirVentas` necesita para contar señadas y comisión. También la usa «Mi día».
 */
export async function pedidosVendidos(
  workspaceId: string,
  quien: number | { not: null },
  desde: Date,
  hasta: Date,
): Promise<{ vendedorUserId: number; totalMinor: number; primerCobro: Date | null; cancelado: boolean }[]> {
  // Los pedidos candidatos: los que tuvieron algún cobro sin anular en el mes.
  const cobrosDelMes = (await prisma.fotofficeCobro.findMany({
    where: { workspaceId, voidedAt: null, paidAt: { gte: desde, lt: hasta } },
    select: { pedidoId: true },
  })) as { pedidoId: string }[];
  const candidatos = [...new Set(cobrosDelMes.map((c) => c.pedidoId))];
  if (candidatos.length === 0) return [];
  // `vendedorUserId` es columna nueva (cast por si el cliente de Prisma local está generado sin ella); la migración tiene que estar aplicada antes del deploy.
  const pedidos = (await prisma.fotofficePedido.findMany({
    where: { workspaceId, id: { in: candidatos }, vendedorUserId: quien } as Prisma.FotofficePedidoWhereInput,
    select: { id: true, status: true, totalArs: true, vendedorUserId: true } as Prisma.FotofficePedidoSelect,
  })) as unknown as { id: string; status: string; totalArs: { toString(): string }; vendedorUserId: number | null }[];
  // El primer cobro de cada pedido, mirando TODOS sus cobros sin anular (no sólo los del mes): si la seña
  // entró el mes anterior, el pedido no se cuenta como señado en este.
  const primerCobro = new Map<string, Date>();
  if (pedidos.length > 0) {
    const cobros = (await prisma.fotofficeCobro.findMany({
      where: { workspaceId, voidedAt: null, pedidoId: { in: pedidos.map((p) => p.id) } },
      select: { pedidoId: true, paidAt: true, amountArs: true },
    })) as { pedidoId: string; paidAt: Date; amountArs: { toString(): string } }[];
    for (const c of cobros) {
      // Como `comisionDelPedido`: un cobro en cero no es la seña.
      if (decimalArsToMinor(c.amountArs) <= 0) continue;
      const antes = primerCobro.get(c.pedidoId);
      if (!antes || c.paidAt.getTime() < antes.getTime()) primerCobro.set(c.pedidoId, c.paidAt);
    }
  }

  return pedidos.flatMap((p) =>
    p.vendedorUserId === null
      ? []
      : [{ vendedorUserId: p.vendedorUserId, totalMinor: decimalArsToMinor(p.totalArs), primerCobro: primerCobro.get(p.id) ?? null, cancelado: p.status === "CANCELADO" }],
  );
}

/**
 * «Mis ventas» del mes (spec §7). Sin "Ver" en la Bandeja: `null`.
 * - Tomadas y liberadas: los SISTEMA «… tomó la consulta» y «Volvió a Disponibles: …», contados a su
 *   `autorUserId` (nunca por el nombre del texto).
 * - Señadas, vendido y comisión: pedidos con `vendedorUserId` cuyo PRIMER cobro sin anular entró en el
 *   mes; la comisión con `comisionDelPedido` y el % de hoy.
 * Quien administra ve a todas las personas que operan la Bandeja (aunque estén en cero) y a cualquiera con
 * movimiento en el mes, tenga o no cuenta corriente.
 */
export async function leerMisVentas(ctx: CtxBandeja, mesPedido: string | undefined, deps: Deps = {}): Promise<MisVentas | null> {
  const yo = ctx.userId;
  if (yo === null || !puedeVerBandeja(ctx)) return null;
  const { mes, desde, hasta } = rangoDelMes(mesPedido, deps.ahora ?? new Date());
  const todos = veTodoElEquipo(ctx.role);
  const { workspaceId } = ctx;
  const quien = todos ? { not: null } : yo;

  const [sistemas, ventas, ajustes, personas] = await Promise.all([
    prisma.fotofficeWaMensaje.findMany({
      where: {
        workspaceId,
        direccion: "SISTEMA",
        autorUserId: quien,
        createdAt: { gte: desde, lt: hasta },
        OR: [{ texto: { contains: SUFIJO_TOMA.trim() } }, { texto: { startsWith: PREFIJO_LIBERACION } }],
      },
      select: { autorUserId: true, texto: true, createdAt: true },
    }) as Promise<{ autorUserId: number | null; texto: string | null; createdAt: Date }[]>,
    pedidosVendidos(workspaceId, quien, desde, hasta),
    leerAjustesConsultas(workspaceId),
    todos ? (deps.personas ?? personasDeLaBandeja)(workspaceId).catch(() => [] as PersonaDeLaBandeja[]) : Promise.resolve([] as PersonaDeLaBandeja[]),
  ]);

  const tomas: { userId: number; fecha: Date }[] = [];
  const liberaciones: { userId: number; fecha: Date }[] = [];
  for (const m of sistemas) {
    if (m.autorUserId === null) continue;
    const tipo = clasificarSistema(m.texto);
    if (tipo === "toma") tomas.push({ userId: m.autorUserId, fecha: m.createdAt });
    else if (tipo === "liberacion") liberaciones.push({ userId: m.autorUserId, fecha: m.createdAt });
  }

  const operan = personas.filter((p) => p.puedeOperar).map((p) => p.userId);
  const incluir = todos ? [...new Set([yo, ...operan])] : [yo];
  const ids = new Set<number>([...incluir, ...tomas.map((t) => t.userId), ...liberaciones.map((l) => l.userId), ...ventas.map((v) => v.vendedorUserId)]);
  const usuarios = (await prisma.user.findMany({ where: { id: { in: [...ids] } }, select: { id: true, name: true, email: true } })) as {
    id: number;
    name: string | null;
    email: string | null;
  }[];
  const nombres = new Map(usuarios.map((u) => [u.id, etiquetaDeUsuario(u)]));

  const filas = resumirVentas({ tomas, liberaciones, pedidos: ventas, pct: ajustes.comisionVentaEventoPct, desde, hasta, nombres, incluir });
  return { mes, todos, pct: ajustes.comisionVentaEventoPct, filas: todos ? filas : filas.filter((f) => f.userId === yo) };
}
