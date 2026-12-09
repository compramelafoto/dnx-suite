/**
 * El aviso de «tu laboratorio cambió la lista» (spec 2026-12-07 §5.3): lo que se ve en pantalla y
 * lo que se puede hacer con él. Los costos ya se cargaron al recibir la lista (`recibir.ts`); acá el
 * estudio decide si sube sus precios (conservando su ganancia) o los deja como están.
 *
 * Todo va acotado por `workspaceId`, y el aviso pasa de PENDIENTE a su estado final con una
 * condición de estado: dos clics (o dos pestañas) no pueden aplicarlo dos veces.
 */
import "server-only";
import { prisma, type Prisma } from "@repo/db";
import {
  decimalArsToMinor,
  minorToDecimalString,
} from "@/lib/membership/money";
import { margenValido } from "../precios-proveedor/margen";
import { leerTramos } from "../precios-proveedor/redondeo";
import {
  armarActualizacion,
  resumirCambios,
  type FilaActualizacion,
  type ProductoAfectado,
} from "./precios";
import {
  aplicarCostosDeListaCompartida,
  type CambioCosto,
  type ResumenAvisoLab,
} from "./recibir";

type Tx = Prisma.TransactionClient;
type Resultado<T = object> = ({ ok: true } & T) | { ok: false; error: string };

export type AvisoPendiente = { id: string; texto: string; listaId: string };

const plural = (n: number, uno: string, varios: string) =>
  `${n} ${n === 1 ? uno : varios}`;

// ── Textos ───────────────────────────────────────────────────────────────────────────────

/** El título del aviso. Sin cambios de costo, cuenta lo que haya (nuevos, desaparecidos, lista propia). */
export function tituloAviso(r: ResumenAvisoLab): string {
  const n = r.cambios.length;
  if (n > 0) {
    const pct = Math.abs(r.promedioPct);
    if (r.promedioPct === 0)
      return `${r.proveedorNombre} cambió sus costos en ${plural(n, "producto", "productos")}.`;
    return r.sube
      ? `${r.proveedorNombre} subió ${pct} % promedio en ${plural(n, "producto", "productos")}. Tu ganancia bajó.`
      : `${r.proveedorNombre} bajó ${pct} % promedio en ${plural(n, "producto", "productos")}.`;
  }
  if (r.nuevos > 0)
    return `${r.proveedorNombre}: ${plural(r.nuevos, "producto nuevo", "productos nuevos")} del laboratorio.`;
  if (r.desaparecidos.length > 0)
    return `${r.proveedorNombre}: ${plural(r.desaparecidos.length, "producto ya no está", "productos ya no están")} en la lista del laboratorio.`;
  return `${r.proveedorNombre} publicó una lista nueva.`;
}

// ── Lectura ──────────────────────────────────────────────────────────────────────────────

type AvisoDelGrupo = { id: string; listaId: string; createdAt: Date; resumen: ResumenAvisoLab };

/**
 * Los avisos PENDIENTE de un mismo proveedor cuentan como uno solo: cada uno guarda el costo de
 * su versión, y aplicarlos por separado subiría el precio dos veces. De más viejo a más nuevo.
 */
async function grupoPendiente(
  db: Tx | typeof prisma,
  workspaceId: string,
  proveedorId: string,
): Promise<AvisoDelGrupo[]> {
  const filas = await db.fotofficeAvisoListaLab.findMany({
    where: { workspaceId, proveedorId, estado: "PENDIENTE" },
    select: { id: true, listaId: true, createdAt: true, resumen: true },
  });
  return filas
    .map((f) => ({ id: f.id, listaId: f.listaId, createdAt: f.createdAt, resumen: f.resumen as unknown as ResumenAvisoLab }))
    .sort((x, y) => x.createdAt.getTime() - y.createdAt.getTime());
}

/** Por producto: el costo anterior del aviso más viejo que lo incluye y el nuevo del más reciente. */
function unirCambios(grupo: readonly AvisoDelGrupo[]): CambioCosto[] {
  const porProducto = new Map<string, CambioCosto>();
  for (const a of grupo) {
    for (const c of a.resumen.cambios) {
      const previo = porProducto.get(c.productId);
      porProducto.set(c.productId, previo ? { ...c, costoAntesMinor: previo.costoAntesMinor } : { ...c });
    }
  }
  return [...porProducto.values()];
}

/** El resumen del aviso más reciente del grupo, con los cambios de todos. */
function resumenDelGrupo(grupo: readonly AvisoDelGrupo[]): ResumenAvisoLab {
  return { ...grupo[grupo.length - 1]!.resumen, cambios: unirCambios(grupo) };
}

export async function avisosPendientes(
  workspaceId: string,
): Promise<AvisoPendiente[]> {
  const filas = await prisma.fotofficeAvisoListaLab.findMany({
    where: { workspaceId, estado: "PENDIENTE" },
    select: { id: true, proveedorId: true, listaId: true, createdAt: true, resumen: true },
  });
  // Uno por proveedor: el más reciente.
  const masReciente = new Map<string, (typeof filas)[number]>();
  for (const f of filas) {
    const previo = masReciente.get(f.proveedorId);
    if (!previo || f.createdAt.getTime() >= previo.createdAt.getTime()) masReciente.set(f.proveedorId, f);
  }
  return [...masReciente.values()]
    .sort((x, y) => y.createdAt.getTime() - x.createdAt.getTime())
    .map((a) => ({
      id: a.id,
      listaId: a.listaId,
      texto: tituloAviso(a.resumen as unknown as ResumenAvisoLab),
    }));
}

/**
 * Los productos del aviso con su precio nuevo. Parte de la ganancia que el estudio tiene HOY (precio
 * actual contra el costo anterior que guardó el aviso) y del costo que el producto tiene ahora.
 */
async function filasDelAviso(
  db: Tx | typeof prisma,
  workspaceId: string,
  resumen: ResumenAvisoLab,
): Promise<FilaActualizacion[]> {
  const ids = resumen.cambios.map((c) => c.productId);
  const [regla, productos] = await Promise.all([
    db.fotofficeReglaPrecios.findUnique({
      where: { workspaceId },
      select: { redondeo: true },
    }),
    db.product.findMany({
      where: { workspaceId, isActive: true, id: { in: ids } },
      select: {
        id: true,
        name: true,
        costArs: true,
        priceArs: true,
        marginPct: true,
      },
    }),
  ]);
  const porId = new Map(productos.map((p) => [p.id, p]));
  const afectados: ProductoAfectado[] = [];
  for (const c of resumen.cambios) {
    const p = porId.get(c.productId);
    if (!p) continue;
    afectados.push({
      productId: p.id,
      nombre: p.name,
      precioMinor: decimalArsToMinor(p.priceArs),
      costoAntesMinor: c.costoAntesMinor,
      costoNuevoMinor:
        p.costArs === null ? c.costoNuevoMinor : decimalArsToMinor(p.costArs),
      precioAMano: p.marginPct === null,
    });
  }
  return armarActualizacion(afectados, leerTramos(regla?.redondeo ?? null));
}

export type AvisoConVistaPrevia = {
  id: string;
  listaId: string;
  estado: string;
  resumen: ResumenAvisoLab;
  titulo: string;
  filas: FilaActualizacion[];
};

export async function leerAviso(
  workspaceId: string,
  avisoId: string,
): Promise<AvisoConVistaPrevia | null> {
  const a = await prisma.fotofficeAvisoListaLab.findFirst({
    where: { id: avisoId, workspaceId },
    select: { id: true, proveedorId: true, listaId: true, estado: true, resumen: true },
  });
  if (!a) return null;
  if (a.estado !== "PENDIENTE") {
    const resumen = a.resumen as unknown as ResumenAvisoLab;
    return { id: a.id, listaId: a.listaId, estado: a.estado, resumen, titulo: tituloAviso(resumen), filas: [] };
  }
  // Un enlace viejo muestra lo mismo que el más reciente: textos del último, cambios de todos.
  const grupo = await grupoPendiente(prisma, workspaceId, a.proveedorId);
  const ultimo = grupo[grupo.length - 1] ?? { id: a.id, listaId: a.listaId, createdAt: new Date(), resumen: a.resumen as unknown as ResumenAvisoLab };
  const resumen = grupo.length > 0 ? resumenDelGrupo(grupo) : ultimo.resumen;
  return {
    id: a.id,
    listaId: ultimo.listaId,
    estado: a.estado,
    resumen,
    titulo: tituloAviso(ultimo.resumen),
    filas: await filasDelAviso(prisma, workspaceId, resumen),
  };
}

// ── Resolver ─────────────────────────────────────────────────────────────────────────────

class YaResuelto extends Error {}

const YA_RESUELTO = "Este aviso ya se resolvió.";

export async function actualizarPreciosDelAviso(
  workspaceId: string,
  avisoId: string,
  productIds: string[],
  userId: number,
): Promise<{ ok: true; actualizados: number } | { ok: false; error: string }> {
  const elegidos = new Set(productIds);
  if (elegidos.size === 0)
    return { ok: false, error: "Elegí al menos un producto." };
  try {
    return await prisma.$transaction(async (tx) => {
      const a = await tx.fotofficeAvisoListaLab.findFirst({
        where: { id: avisoId, workspaceId },
        select: { estado: true, proveedorId: true },
      });
      if (!a) return { ok: false as const, error: "Ese aviso no existe." };
      if (a.estado !== "PENDIENTE")
        return { ok: false as const, error: YA_RESUELTO };
      const grupo = await grupoPendiente(tx, workspaceId, a.proveedorId);

      // Se reservan todos los avisos del proveedor primero: de dos clics simultáneos, sólo uno sigue.
      const reservado = await tx.fotofficeAvisoListaLab.updateMany({
        where: { id: { in: grupo.map((g) => g.id) }, workspaceId, estado: "PENDIENTE" },
        data: {
          estado: "ACTUALIZADO",
          resueltoAt: new Date(),
          resueltoPorUserId: userId,
        },
      });
      if (grupo.length === 0 || reservado.count !== grupo.length) throw new YaResuelto();

      const filas = (
        await filasDelAviso(
          tx,
          workspaceId,
          resumenDelGrupo(grupo),
        )
      ).filter((f) => elegidos.has(f.productId));
      for (const f of filas) {
        const data: Prisma.ProductUpdateInput = {
          priceArs: minorToDecimalString(f.precioNuevoMinor),
        };
        // Un producto de precio a mano sigue a mano: se escribe el precio que eligió, no un margen.
        if (f.motivo !== "A_MANO" && margenValido(f.gananciaPct))
          data.marginPct = f.gananciaPct.toFixed(2);
        await tx.product.update({ where: { id: f.productId }, data });
      }
      return { ok: true as const, actualizados: filas.length };
    });
  } catch (e) {
    if (e instanceof YaResuelto) return { ok: false, error: YA_RESUELTO };
    throw e;
  }
}

export async function dejarAvisoAsi(
  workspaceId: string,
  avisoId: string,
  userId: number,
): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const a = await tx.fotofficeAvisoListaLab.findFirst({
      where: { id: avisoId, workspaceId, estado: "PENDIENTE" },
      select: { proveedorId: true },
    });
    if (!a) return false;
    const grupo = await grupoPendiente(tx, workspaceId, a.proveedorId);
    const r = await tx.fotofficeAvisoListaLab.updateMany({
      where: { id: { in: grupo.map((g) => g.id) }, workspaceId, estado: "PENDIENTE" },
      data: { estado: "DEJADO", resueltoAt: new Date(), resueltoPorUserId: userId },
    });
    return grupo.length > 0 && r.count === grupo.length;
  });
}

/**
 * «Usar la lista compartida»: el estudio tenía una lista propia más nueva y la compartida no pisó
 * sus costos. Los aplica ahora (sin tocar precios) y vuelve a armar el aviso con lo que cambió.
 */
export async function usarListaCompartida(
  workspaceId: string,
  avisoId: string,
): Promise<Resultado<{ cambios: number }>> {
  try {
    return await prisma.$transaction(async (tx) => {
      const a = await tx.fotofficeAvisoListaLab.findFirst({
        where: { id: avisoId, workspaceId },
        select: {
          estado: true,
          resumen: true,
          proveedorId: true,
          listaId: true,
        },
      });
      if (!a) return { ok: false as const, error: "Ese aviso no existe." };
      if (a.estado !== "PENDIENTE")
        return { ok: false as const, error: YA_RESUELTO };
      const resumen = a.resumen as unknown as ResumenAvisoLab;
      if (!resumen.privadaManda)
        return {
          ok: false as const,
          error: "Este aviso no tiene una lista propia más nueva.",
        };

      const lista = await tx.fotofficeListaProveedor.findFirst({
        where: { id: a.listaId, workspaceId },
        select: { labVersion: true },
      });
      if (lista?.labVersion == null)
        return {
          ok: false as const,
          error: "No encontramos la lista del laboratorio.",
        };
      const masNueva = await tx.fotofficeListaProveedor.findFirst({
        where: {
          proveedorId: a.proveedorId,
          workspaceId,
          origen: "COMPARTIDA",
          labVersion: { gt: lista.labVersion },
        },
        select: { id: true },
      });
      if (masNueva)
        return {
          ok: false as const,
          error:
            "El laboratorio ya publicó una lista más nueva. Usá el aviso más reciente.",
        };

      const cambios = await aplicarCostosDeListaCompartida(
        tx,
        workspaceId,
        a.proveedorId,
        a.listaId,
      );
      // Desde ahora esta lista compartida cuenta como la última aplicada: la próxima versión del
      // laboratorio ya no queda frenada por la lista privada.
      await tx.fotofficeListaProveedor.updateMany({
        where: { id: a.listaId, workspaceId },
        data: { aplicadaAt: new Date() },
      });
      const { promedioPct, sube } = resumirCambios(cambios);
      const nuevo: ResumenAvisoLab = {
        ...resumen,
        cambios,
        promedioPct,
        sube,
        privadaManda: false,
      };
      const nadaQueContar =
        cambios.length === 0 &&
        nuevo.nuevos === 0 &&
        nuevo.desaparecidos.length === 0;
      const r = await tx.fotofficeAvisoListaLab.updateMany({
        where: { id: avisoId, workspaceId, estado: "PENDIENTE" },
        data: nadaQueContar
          ? {
              resumen: nuevo as unknown as Prisma.InputJsonValue,
              estado: "DEJADO",
              resueltoAt: new Date(),
            }
          : { resumen: nuevo as unknown as Prisma.InputJsonValue },
      });
      if (r.count !== 1) throw new YaResuelto();
      return { ok: true as const, cambios: cambios.length };
    });
  } catch (e) {
    if (e instanceof YaResuelto) return { ok: false, error: YA_RESUELTO };
    throw e;
  }
}
