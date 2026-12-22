/**
 * «Ventas del día». Mismos criterios que el informe diario (pagado, sin pruebas, por fecha del
 * pedido), pero sumando en la base. Los montos de ComprameLaFoto son pesos enteros.
 */
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Prisma, PrismaClient } from "@prisma/client";
import { z } from "zod";
import { formatFechaAR, formatPesos } from "../mcp-tools/format";
import type { AdminToolsContext } from "./register-admin-tools";
import { ANNOTATIONS, enUnaLinea, fail, ok } from "./soporte";
import { nombreFotografo, taparDatos } from "./tapar";

const DIA_MS = 86_400_000;
const SEMANA_MS = 7 * DIA_MS;
/** Argentina es UTC-3 todo el año. */
const AR_MS = 3 * 3_600_000;
const PRINCIPALES = 5;

/** El día de Buenos Aires (hoy si no se indica), con `end` excluido. */
export function rangoDelDia(fecha: string | undefined, now: Date): { start: Date; end: Date } {
  const dia = fecha ?? new Date(now.getTime() - AR_MS).toISOString().slice(0, 10);
  const medianoche = new Date(`${dia}T00:00:00Z`);
  // La vuelta a texto descarta los «30 de febrero», que `Date` corre al mes siguiente.
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia) || Number.isNaN(medianoche.getTime()) || !medianoche.toISOString().startsWith(dia)) {
    throw new Error(`«${dia}» no es una fecha válida (usá AAAA-MM-DD).`);
  }
  const start = new Date(medianoche.getTime() + AR_MS);
  return { start, end: new Date(start.getTime() + DIA_MS) };
}

/** Un título escrito por el fotógrafo, sin datos personales y en un renglón. */
export function tituloSeguro(titulo: string): string {
  // Los renglones se juntan antes de tapar: si no, un teléfono partido se rearma después.
  return enUnaLinea(taparDatos(titulo.replace(/\s+/g, " ")), 80);
}

export function fotografoSeguro(u: { id: number; name: string | null; companyName: string | null }): string {
  const junto = (v: string | null) => v?.replace(/\s+/g, " ") ?? null;
  return nombreFotografo({ id: u.id, name: junto(u.name), companyName: junto(u.companyName) });
}

export const enPedidos = (monto: number, n: number) => `${formatPesos(monto)} en ${n} ${n === 1 ? "pedido" : "pedidos"}`;

type Rango = { gte: Date; lt: Date };

const digitalesPagados = (createdAt: Rango) =>
  ({ status: "PAID", isTest: false, currency: "ARS", createdAt }) satisfies Prisma.OrderWhereInput;

/** Lo que no está en pesos no se suma ni se calla: se avisa cuántos pedidos son. */
export const avisoOtraMoneda = (n: number) =>
  n > 0 ? [`Además, ${n} ${n === 1 ? "pedido" : "pedidos"} en otra moneda, fuera de los montos.`] : [];

/**
 * Impresiones pagadas, sin las copias de un pedido digital (etiqueta `ALBUM_ORDER:`): son la misma
 * venta. Prisma no filtra una lista de etiquetas por cómo empiezan, así que no se puede sumar en la
 * base: se descartan acá.
 */
export async function impresionesPagadas(prisma: PrismaClient, where: Prisma.PrintOrderWhereInput) {
  const filas = await prisma.printOrder.findMany({
    where: { ...where, paymentStatus: "PAID" },
    select: { total: true, currency: true, tags: true },
  });
  const propias = filas.filter((f) => !f.tags.some((t) => t.startsWith("ALBUM_ORDER:")));
  const enPesos = propias.filter((f) => f.currency === "ARS");
  return {
    monto: enPesos.reduce((n, f) => n + f.total, 0),
    cantidad: enPesos.length,
    otraMoneda: propias.length - enPesos.length,
  };
}

type Venta = { monto: number; cantidad: number };

const masVendidos = <T extends Venta>(lista: T[]) =>
  [...lista].sort((a, b) => b.monto - a.monto || b.cantidad - a.cantidad).slice(0, PRINCIPALES);

async function principales(prisma: PrismaClient, porAlbum: Array<Venta & { albumId: number }>): Promise<string[]> {
  if (porAlbum.length === 0) return [];
  const albumes = await prisma.album.findMany({
    where: { id: { in: porAlbum.map((a) => a.albumId) } },
    select: { id: true, title: true, userId: true },
  });
  const porId = new Map(albumes.map((a) => [a.id, a]));

  const porFotografo = new Map<number, Venta & { userId: number }>();
  for (const v of porAlbum) {
    const userId = porId.get(v.albumId)?.userId;
    if (userId === undefined) continue;
    const suma = porFotografo.get(userId) ?? { userId, monto: 0, cantidad: 0 };
    suma.monto += v.monto;
    suma.cantidad += v.cantidad;
    porFotografo.set(userId, suma);
  }
  const fotografos = masVendidos([...porFotografo.values()]);
  const usuarios = await prisma.user.findMany({
    where: { id: { in: fotografos.map((f) => f.userId) } },
    select: { id: true, name: true, companyName: true },
  });
  const usuarioPorId = new Map(usuarios.map((u) => [u.id, u]));

  return [
    "",
    "Principales fotógrafos (digitales):",
    ...fotografos.map((f, i) => {
      const u = usuarioPorId.get(f.userId) ?? { id: f.userId, name: null, companyName: null };
      return `${i + 1}. ${fotografoSeguro(u)} · ${enPedidos(f.monto, f.cantidad)}`;
    }),
    "",
    "Principales álbumes (digitales):",
    ...masVendidos(porAlbum).map(
      (a, i) => `${i + 1}. #${a.albumId} ${tituloSeguro(porId.get(a.albumId)?.title ?? "")} · ${enPedidos(a.monto, a.cantidad)}`,
    ),
  ];
}

export function registrarVentas(tool: McpServer["registerTool"], ctx: AdminToolsContext): void {
  const { prisma, now } = ctx;

  tool(
    "ventas_del_dia",
    {
      title: "Ventas del día",
      description:
        "Ventas pagadas de un día de Argentina (hoy si no se indica): monto y cantidad de pedidos digitales y, aparte, de impresiones (no se suman entre sí), comparación con el mismo día de la semana anterior (si es hoy, hasta la misma hora) y los 5 fotógrafos y álbumes que más vendieron en digital. Sin pedidos de prueba ni impagos.",
      inputSchema: { fecha: z.string().optional().describe("AAAA-MM-DD; sin esto, hoy") },
      annotations: ANNOTATIONS,
    },
    async ({ fecha }) => {
      const n = now();
      let dia: { start: Date; end: Date };
      try {
        dia = rangoDelDia(fecha, n);
      } catch (err) {
        return fail((err as Error).message);
      }
      if (dia.start > n) return fail("Ese día todavía no llegó.");
      const esHoy = n < dia.end;
      const actual = { gte: dia.start, lt: dia.end };
      const anterior = {
        gte: new Date(dia.start.getTime() - SEMANA_MS),
        lt: new Date((esHoy ? n : dia.end).getTime() - SEMANA_MS),
      };

      const [grupos, antes, otraMoneda, impresiones, impresionesAntes] = await Promise.all([
        prisma.order.groupBy({
          by: ["albumId"],
          where: digitalesPagados(actual),
          _sum: { totalCents: true },
          _count: { _all: true },
        }),
        prisma.order.aggregate({ where: digitalesPagados(anterior), _sum: { totalCents: true }, _count: { _all: true } }),
        prisma.order.count({ where: { ...digitalesPagados(actual), currency: { not: "ARS" } } }),
        impresionesPagadas(prisma, { createdAt: actual }),
        impresionesPagadas(prisma, { createdAt: anterior }),
      ]);

      const porAlbum = grupos.map((g) => ({ albumId: g.albumId, monto: g._sum.totalCents ?? 0, cantidad: g._count._all }));
      const monto = porAlbum.reduce((t, a) => t + a.monto, 0);
      const cantidad = porAlbum.reduce((t, a) => t + a.cantidad, 0);
      const fechaLarga = dia.start.toISOString().slice(0, 10).split("-").reverse().join("/");

      return ok(
        [
          `Ventas del ${fechaLarga}${esHoy ? ` (hoy, hasta las ${formatFechaAR(n).split(" ")[1]})` : ""}.`,
          `Digitales: ${enPedidos(monto, cantidad)}.`,
          `Impresiones: ${enPedidos(impresiones.monto, impresiones.cantidad)}.`,
          `Hace una semana${esHoy ? ", hasta la misma hora" : ""}: digitales ${enPedidos(antes._sum.totalCents ?? 0, antes._count._all)}; impresiones ${enPedidos(impresionesAntes.monto, impresionesAntes.cantidad)}.`,
          ...avisoOtraMoneda(otraMoneda + impresiones.otraMoneda),
          ...(await principales(prisma, porAlbum)),
        ].join("\n"),
      );
    },
  );
}
