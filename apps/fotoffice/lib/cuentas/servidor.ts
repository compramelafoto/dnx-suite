import "server-only";
import { prisma, type Prisma } from "@repo/db";
import { decimalArsToMinor } from "@/lib/membership/money";
import { comisionesDelWorkspace } from "@/lib/comisiones/servidor";
import { cobradoEnteroEl } from "@/lib/comisiones/calculo";
import { recordCashMovement } from "@/lib/cash/record-movement";
import { ensureCashCategory } from "@/lib/cash/collection";
import { candadoCuenta, MODULO_CAJA_CUENTA } from "./efectivo-punto";
import { baseDelReparto, efectoDelPago, planDeSincronizacion, saldos, type Anotado, type Esperado } from "./calculo";
import { leerAjustes as leerAjustesConsultas } from "@/lib/consultas/ajustes";
import { comisionDelPedido, leerOrigenVentaEvento, origenVentaEvento, PREFIJO_VENTA_EVENTO } from "./venta-evento";

/**
 * Cuentas corrientes del equipo (spec 2026-12-11-equipo-cuentas-corrientes-design.md).
 *
 * Los movimientos nunca se modifican ni se borran. Lo automático (repartos del punto y comisiones) lo
 * anota `sincronizarCuenta`, que es idempotente y corre bajo un candado por cuenta.
 */

export const TIPOS_MOVIMIENTO = ["SALDO_INICIAL", "AJUSTE", "REPARTO_PUNTO", "COMISION", "SUELDO", "PAGO", "ADELANTO", "CORRECCION"] as const;
export type TipoMovimiento = (typeof TIPOS_MOVIMIENTO)[number];

export const ETIQUETA_TIPO: Record<TipoMovimiento, string> = {
  SALDO_INICIAL: "Saldo inicial",
  AJUSTE: "Ajuste",
  REPARTO_PUNTO: "Trabajo del punto",
  COMISION: "Comisión",
  SUELDO: "Sueldo",
  PAGO: "Pago",
  ADELANTO: "Adelanto",
  CORRECCION: "Corrección",
};

export { MODULO_CAJA_CUENTA };
/** Sin productos elegidos, cuentan para el reparto los de estos códigos (DIG-VHS, DIG-DVD, …). */
const PREFIJO_SKU_GRABACION = "DIG-";

type Tx = Prisma.TransactionClient;

// --- Lectura -------------------------------------------------------------------------------------

export type MovimientoVista = {
  id: string;
  fecha: Date;
  tipo: TipoMovimiento;
  aPagarMinor: number;
  deudaMinor: number;
  descripcion: string;
  cashMovementId: string | null;
  anulaId: string | null;
  anulado: boolean;
};

export type CuentaVista = {
  userId: number;
  nombre: string;
  abiertaDesde: Date;
  activa: boolean;
  aPagarMinor: number;
  deudaMinor: number;
  tieneReparto: boolean;
  ultimoPago: { fecha: Date; montoMinor: number } | null;
};

export async function nombresDeUsuarios(ids: readonly number[]): Promise<Map<number, string>> {
  if (ids.length === 0) return new Map();
  const users = await prisma.user.findMany({ where: { id: { in: [...ids] } }, select: { id: true, name: true, email: true } });
  return new Map(users.map((u) => [u.id, u.name?.trim() || u.email]));
}

export async function leerCuentas(workspaceId: string): Promise<CuentaVista[]> {
  const cuentas = await prisma.fotofficeCuenta.findMany({ where: { workspaceId }, orderBy: { createdAt: "asc" } });
  if (cuentas.length === 0) return [];
  const ids = cuentas.map((c) => c.userId);
  const [movs, repartos, nombres] = await Promise.all([
    prisma.fotofficeCuentaMovimiento.findMany({
      where: { workspaceId, userId: { in: ids } },
      select: { userId: true, aPagarMinor: true, deudaMinor: true, tipo: true, fecha: true, anulaId: true, id: true },
      orderBy: { fecha: "asc" },
    }),
    prisma.fotofficeRepartoPunto.findMany({ where: { workspaceId, userId: { in: ids } }, select: { userId: true } }),
    nombresDeUsuarios(ids),
  ]);
  const conReparto = new Set(repartos.map((r) => r.userId));
  const anulados = new Set(movs.filter((m) => m.anulaId).map((m) => m.anulaId!));
  return cuentas.map((c) => {
    const propios = movs.filter((m) => m.userId === c.userId);
    const pagos = propios.filter((m) => m.tipo === "PAGO" && !anulados.has(m.id));
    const ultimo = pagos.at(-1);
    return {
      userId: c.userId,
      nombre: nombres.get(c.userId) ?? `Usuario ${c.userId}`,
      abiertaDesde: c.abiertaDesde,
      activa: c.activa,
      ...saldos(propios),
      tieneReparto: conReparto.has(c.userId) || propios.some((m) => m.deudaMinor !== 0),
      ultimoPago: ultimo ? { fecha: ultimo.fecha, montoMinor: -(ultimo.aPagarMinor + ultimo.deudaMinor) } : null,
    };
  });
}

export async function leerMovimientos(workspaceId: string, userId: number): Promise<MovimientoVista[]> {
  const movs = await prisma.fotofficeCuentaMovimiento.findMany({
    where: { workspaceId, userId },
    orderBy: [{ fecha: "desc" }, { createdAt: "desc" }],
  });
  const anulados = new Set(movs.filter((m) => m.anulaId).map((m) => m.anulaId!));
  return movs.map((m) => ({
    id: m.id,
    fecha: m.fecha,
    tipo: m.tipo as TipoMovimiento,
    aPagarMinor: m.aPagarMinor,
    deudaMinor: m.deudaMinor,
    descripcion: m.descripcion,
    cashMovementId: m.cashMovementId,
    anulaId: m.anulaId,
    anulado: anulados.has(m.id),
  }));
}

// --- Lo que debería estar anotado ----------------------------------------------------------------

async function productosDelPunto(workspaceId: string, puntoId: string): Promise<Set<string>> {
  const elegidos = await prisma.fotofficeRepartoPuntoProducto.findMany({ where: { workspaceId, puntoId }, select: { productId: true } });
  if (elegidos.length > 0) return new Set(elegidos.map((e) => e.productId));
  const filas = await prisma.product.findMany({
    where: { workspaceId, sku: { startsWith: PREFIJO_SKU_GRABACION, mode: "insensitive" } },
    select: { id: true },
  });
  return new Set(filas.map((f) => f.id));
}

const pesos = (minor: number) =>
  new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 }).format(minor / 100);

async function repartosEsperados(workspaceId: string, userId: number, abiertaDesde: Date): Promise<Esperado[]> {
  const reglas = await prisma.fotofficeRepartoPunto.findMany({ where: { workspaceId, userId, activa: true } });
  const out: Esperado[] = [];
  for (const regla of reglas) {
    const porcentaje = Number(regla.porcentaje.toString());
    const corte = new Date(Math.max(abiertaDesde.getTime(), regla.desde.getTime()));
    const productos = await productosDelPunto(workspaceId, regla.puntoId);
    const pedidos = await prisma.fotofficePedido.findMany({
      where: { workspaceId, puntoRecepcionId: regla.puntoId, status: { not: "CANCELADO" } },
      select: {
        id: true,
        number: true,
        items: true,
        totalArs: true,
        cobros: { where: { voidedAt: null }, select: { amountArs: true, paidAt: true } },
      },
    });
    for (const p of pedidos) {
      const totalMinor = decimalArsToMinor(p.totalArs);
      if (totalMinor <= 0) continue;
      const ganado = cobradoEnteroEl(totalMinor, p.cobros.map((c) => ({ montoMinor: decimalArsToMinor(c.amountArs), fecha: c.paidAt })));
      if (!ganado || ganado < corte) continue;
      const { renglones, baseMinor } = baseDelReparto(p.items, productos, totalMinor);
      if (baseMinor <= 0) continue;
      const detalle = renglones.map((r) => `${r.cantidad} × ${r.nombre}`).join(" + ");
      out.push({
        origenRef: `reparto:${p.id}`,
        fecha: ganado,
        tipo: "REPARTO_PUNTO",
        descripcion: `Pedido ${p.number} · ${detalle} · base ${pesos(baseMinor)} · ${porcentaje} %`,
        reparto: { baseMinor, porcentaje },
      });
    }
  }
  return out;
}

async function comisionesEsperadas(workspaceId: string, userId: number, abiertaDesde: Date): Promise<Esperado[]> {
  const { comisiones } = await comisionesDelWorkspace(workspaceId, userId);
  return comisiones
    .filter((c) => c.vendedorId === userId && c.ganadaEl !== null && c.ganadaEl >= abiertaDesde && c.comisionMinor > 0)
    .map((c) => ({
      origenRef: `comision:${c.origen}:${c.id}`,
      fecha: c.ganadaEl!,
      tipo: "COMISION" as const,
      descripcion: `${c.origen === "PEDIDO" ? "Pedido" : "Venta"} ${c.numero} · ${c.descripcion} · base ${pesos(c.baseMinor)}`,
      comisionMinor: c.comisionMinor,
    }));
}

/** Los cobros sin anular de esos pedidos, en centavos, agrupados por pedido. */
async function cobrosSinAnular(workspaceId: string, pedidoIds: readonly string[]): Promise<Map<string, { montoMinor: number; fecha: Date }[]>> {
  const out = new Map<string, { montoMinor: number; fecha: Date }[]>();
  if (pedidoIds.length === 0) return out;
  const cobros = await prisma.fotofficeCobro.findMany({
    where: { workspaceId, pedidoId: { in: [...pedidoIds] }, voidedAt: null },
    select: { pedidoId: true, amountArs: true, paidAt: true },
  });
  for (const c of cobros) {
    const lista = out.get(c.pedidoId) ?? [];
    lista.push({ montoMinor: decimalArsToMinor(c.amountArs), fecha: c.paidAt });
    out.set(c.pedidoId, lista);
  }
  return out;
}

/** El pedido con su vendedor/a: `vendedorUserId` es columna nueva (cast por si el cliente de Prisma local está generado sin ella; la migración tiene que estar aplicada antes del deploy). */
type PedidoVentaEvento = { id: string; number: string; status: string; totalArs: { toString(): string }; vendedorUserId: number | null };
const SELECT_VENTA_EVENTO = { id: true, number: true, status: true, totalArs: true, vendedorUserId: true } as Prisma.FotofficePedidoSelect;

/** Los pedidos con una comisión `venta-evento:` vigente (su último movimiento es un ANOTAR) en la cuenta de esta persona. */
async function pedidosConVentaEventoVigente(workspaceId: string, userId: number): Promise<string[]> {
  const movs = await prisma.fotofficeCuentaMovimiento.findMany({
    where: { workspaceId, userId, origenRef: { startsWith: PREFIJO_VENTA_EVENTO } },
    select: { origenRef: true, aPagarMinor: true, deudaMinor: true, huella: true, tipo: true },
    orderBy: [{ fecha: "asc" }, { createdAt: "asc" }],
  });
  const ids = new Set<string>();
  for (const a of anotadosPorOrigen(movs)) {
    const r = a.huella !== null ? leerOrigenVentaEvento(a.origenRef) : null;
    if (r && r.userId === userId) ids.add(r.pedidoId);
  }
  return [...ids];
}

/**
 * Comisiones por venta de evento (spec 2026-12-21-bandeja-ventas-eventos-design.md §6): sólo con las
 * consultas de eventos en modo DISPONIBLES. El total y los cobros se pasan a centavos como en los repartos
 * (`decimalArsToMinor`: `totalArs` y `amountArs` son pesos con dos decimales).
 */
async function ventasEventoEsperadas(workspaceId: string, userId: number, abiertaDesde: Date): Promise<Esperado[]> {
  const ajustes = await leerAjustesConsultas(workspaceId);
  const pct = ajustes.comisionVentaEventoPct;
  const encendido = ajustes.consultasEventos === "DISPONIBLES";
  // Con el modo apagado no se anotan ventas nuevas, pero los pedidos que esta persona YA tiene anotados
  // (vigentes) siguen generando candidato: si cambia el %, el total o los cobros, lo corregido se vuelve
  // a anotar con el importe nuevo en vez de quedar en cero (decisión 1 de la ronda de arreglos).
  const yaAnotados = encendido ? null : await pedidosConVentaEventoVigente(workspaceId, userId);
  if (yaAnotados !== null && yaAnotados.length === 0) return [];
  const pedidos = (await prisma.fotofficePedido.findMany({
    where: {
      workspaceId,
      vendedorUserId: userId,
      status: { not: "CANCELADO" },
      ...(yaAnotados !== null ? { id: { in: yaAnotados } } : {}),
    } as Prisma.FotofficePedidoWhereInput,
    select: SELECT_VENTA_EVENTO,
  })) as unknown as PedidoVentaEvento[];
  const cobros = await cobrosSinAnular(workspaceId, pedidos.map((p) => p.id));
  const out: Esperado[] = [];
  for (const p of pedidos) {
    const totalMinor = decimalArsToMinor(p.totalArs);
    const ganada = comisionDelPedido({ totalMinor, cobros: cobros.get(p.id) ?? [], cancelado: p.status === "CANCELADO" }, pct);
    if (!ganada || ganada.fecha < abiertaDesde) continue;
    out.push({
      origenRef: origenVentaEvento(p.id, userId, ganada.comisionMinor),
      fecha: ganada.fecha,
      tipo: "COMISION",
      descripcion: `Venta de evento · Pedido ${p.number} · ${pct} % de ${pesos(totalMinor)}`,
      comisionMinor: ganada.comisionMinor,
    });
  }
  return out;
}

/**
 * Los orígenes `venta-evento:` que siguen valiendo: el pedido existe, sigue siendo de esa persona y su
 * comisión de hoy (con el % de hoy) es la misma que la anotada.
 *
 * EXCEPCIÓN DELIBERADA al principio «lo anotado no se recalcula» (spec §6), sólo para este prefijo: el
 * origen lleva la persona y el importe, así que si cambia el vendedor/a, el total o el porcentaje, lo
 * anotado se corrige y se anota lo nuevo. Que un cambio de % recalcule también las comisiones ya ganadas
 * es intencional (decisión 3 del registro de la tarea). En cambio, el modo (RESPONSABLE/DISPONIBLES) NO
 * se mira acá: apagar las consultas disponibles no revierte lo ya ganado (decisión 2); el modo sólo decide
 * si se anotan comisiones nuevas.
 */
async function ventasEventoValidas(workspaceId: string, origenes: readonly string[]): Promise<Set<string>> {
  const refs = origenes.map((o) => ({ o, r: leerOrigenVentaEvento(o) })).filter((x) => x.r !== null);
  if (refs.length === 0) return new Set();
  const ids = [...new Set(refs.map((x) => x.r!.pedidoId))];
  const [pedidos, cobros, ajustes] = await Promise.all([
    prisma.fotofficePedido.findMany({ where: { workspaceId, id: { in: ids } }, select: SELECT_VENTA_EVENTO }) as unknown as Promise<PedidoVentaEvento[]>,
    cobrosSinAnular(workspaceId, ids),
    leerAjustesConsultas(workspaceId),
  ]);
  const porId = new Map(pedidos.map((p) => [p.id, p]));
  const validos = new Set<string>();
  for (const { o, r } of refs) {
    const p = porId.get(r!.pedidoId);
    if (!p || p.vendedorUserId !== r!.userId) continue;
    const ganada = comisionDelPedido(
      { totalMinor: decimalArsToMinor(p.totalArs), cobros: cobros.get(p.id) ?? [], cancelado: p.status === "CANCELADO" },
      ajustes.comisionVentaEventoPct,
    );
    if (ganada?.comisionMinor === r!.comisionMinor) validos.add(o);
  }
  return validos;
}

/**
 * Los orígenes anotados cuyo pedido sigue sin cancelar y cobrado entero, o cuya venta sigue completa.
 * Lo ya ganado no depende de las reglas de hoy: solo de que el trabajo siga existiendo y pagado.
 * Excepción: las ventas de eventos (`venta-evento:`), ver `ventasEventoValidas`.
 */
async function origenesValidos(workspaceId: string, origenes: readonly string[]): Promise<Set<string>> {
  const pedidoIds = new Set<string>();
  const ventaIds = new Set<string>();
  for (const o of origenes) {
    if (o.startsWith("reparto:")) pedidoIds.add(o.slice("reparto:".length));
    else if (o.startsWith("comision:PEDIDO:")) pedidoIds.add(o.slice("comision:PEDIDO:".length));
    else if (o.startsWith("comision:VENTA:")) ventaIds.add(o.slice("comision:VENTA:".length));
  }
  const [pedidos, cobrosPorPedido, ventas] = await Promise.all([
    pedidoIds.size === 0
      ? []
      : (prisma.fotofficePedido.findMany({
          where: { workspaceId, id: { in: [...pedidoIds] } },
          select: SELECT_VENTA_EVENTO,
        }) as unknown as Promise<PedidoVentaEvento[]>),
    cobrosSinAnular(workspaceId, [...pedidoIds]),
    ventaIds.size === 0
      ? []
      : prisma.sale.findMany({ where: { workspaceId, id: { in: [...ventaIds] }, status: "COMPLETADA", voidedAt: null }, select: { id: true } }),
  ]);
  const pedidosOk = new Set(
    pedidos
      .filter((p) => {
        const total = decimalArsToMinor(p.totalArs);
        return p.status !== "CANCELADO" && total > 0 && cobradoEnteroEl(total, cobrosPorPedido.get(p.id) ?? []) !== null;
      })
      .map((p) => p.id),
  );
  // Un pedido con vendedor/a es una venta de evento: su comisión es la `venta-evento:`. Si ya tenía
  // anotada la de fotolibros (`comision:PEDIDO:`) y después se le asignó vendedor/a, esa se corrige
  // para no pagar dos veces el mismo pedido.
  const pedidosConVendedor = new Set(pedidos.filter((p) => p.vendedorUserId !== null && p.vendedorUserId !== undefined).map((p) => p.id));
  const ventasOk = new Set(ventas.map((v) => v.id));
  const ventasEventoOk = await ventasEventoValidas(workspaceId, origenes.filter((o) => o.startsWith(PREFIJO_VENTA_EVENTO)));
  return new Set(
    origenes.filter((o) => {
      if (o.startsWith(PREFIJO_VENTA_EVENTO)) return ventasEventoOk.has(o);
      if (o.startsWith("reparto:")) return pedidosOk.has(o.slice(8));
      if (o.startsWith("comision:PEDIDO:")) return pedidosOk.has(o.slice(16)) && !pedidosConVendedor.has(o.slice(16));
      if (o.startsWith("comision:VENTA:")) return ventasOk.has(o.slice(15));
      return true;
    }),
  );
}

// --- Sincronización ------------------------------------------------------------------------------

async function candado(tx: Tx, workspaceId: string, userId: number) {
  await candadoCuenta(tx, workspaceId, userId);
}

const MOTIVO_VENTA_EVENTO = "el pedido se canceló, se anularon sus cobros o cambió el vendedor/a, el total o el porcentaje";

/** Lo anotado automáticamente, neto por origen, con la huella del último ANOTAR si sigue vigente. */
function anotadosPorOrigen(
  movs: readonly { origenRef: string | null; aPagarMinor: number; deudaMinor: number; huella: string | null; tipo: string }[],
): Anotado[] {
  const mapa = new Map<string, Anotado>();
  for (const m of movs) {
    if (!m.origenRef) continue;
    const a = mapa.get(m.origenRef) ?? { origenRef: m.origenRef, aPagarMinor: 0, deudaMinor: 0, huella: null };
    a.aPagarMinor += m.aPagarMinor;
    a.deudaMinor += m.deudaMinor;
    a.huella = m.tipo === "CORRECCION" ? null : m.huella;
    mapa.set(m.origenRef, a);
  }
  return [...mapa.values()];
}

/**
 * Deja la cuenta al día: anota los repartos y comisiones que faltan, corrige lo que ya no corresponde y
 * los pagos cuyo egreso se anuló en la Caja. Devuelve cuántos movimientos anotó.
 */
export async function sincronizarCuenta(workspaceId: string, userId: number): Promise<number> {
  const cuenta = await prisma.fotofficeCuenta.findUnique({ where: { workspaceId_userId: { workspaceId, userId } } });
  if (!cuenta || !cuenta.activa) return 0;
  const candidatos = [
    ...(await repartosEsperados(workspaceId, userId, cuenta.abiertaDesde)),
    ...(await comisionesEsperadas(workspaceId, userId, cuenta.abiertaDesde)),
    ...(await ventasEventoEsperadas(workspaceId, userId, cuenta.abiertaDesde)),
  ];
  const conOrigen = await prisma.fotofficeCuentaMovimiento.findMany({
    where: { workspaceId, userId, origenRef: { not: null } },
    select: { origenRef: true },
    distinct: ["origenRef"],
  });
  const siguenValidos = await origenesValidos(workspaceId, conOrigen.map((m) => m.origenRef!));

  return prisma.$transaction(
    async (tx) => {
      await candado(tx, workspaceId, userId);
      const movs = await tx.fotofficeCuentaMovimiento.findMany({
        where: { workspaceId, userId },
        orderBy: [{ fecha: "asc" }, { createdAt: "asc" }],
      });
      const ahora = new Date();
      let anotados = 0;

      // Pagos y adelantos cuyo egreso se anuló en la Caja.
      const conEgreso = movs.filter((m) => m.cashMovementId && (m.tipo === "PAGO" || m.tipo === "ADELANTO"));
      const yaCorregidos = new Set(movs.filter((m) => m.anulaId).map((m) => m.anulaId!));
      if (conEgreso.length > 0) {
        const reversos = await tx.cashMovement.findMany({
          where: { workspaceId, reversesMovementId: { in: conEgreso.map((m) => m.cashMovementId!) } },
          select: { reversesMovementId: true },
        });
        const anuladosEnCaja = new Set(reversos.map((r) => r.reversesMovementId));
        for (const m of conEgreso) {
          if (!anuladosEnCaja.has(m.cashMovementId) || yaCorregidos.has(m.id)) continue;
          await tx.fotofficeCuentaMovimiento.create({
            data: {
              workspaceId,
              userId,
              fecha: ahora,
              tipo: "CORRECCION",
              aPagarMinor: -m.aPagarMinor,
              deudaMinor: -m.deudaMinor,
              descripcion: `Corrección: el egreso de «${m.descripcion}» se anuló en la Caja`,
              anulaId: m.id,
            },
          });
          anotados++;
        }
      }

      const deudaActual = saldos(movs).deudaMinor;
      const pasos = planDeSincronizacion(candidatos, siguenValidos, anotadosPorOrigen(movs), deudaActual);
      for (const paso of pasos) {
        if (paso.accion === "CORREGIR") {
          const ultimo = [...movs].reverse().find((m) => m.origenRef === paso.origenRef && m.tipo !== "CORRECCION");
          await tx.fotofficeCuentaMovimiento.create({
            data: {
              workspaceId,
              userId,
              fecha: ahora,
              tipo: "CORRECCION",
              aPagarMinor: paso.efecto.aPagarMinor,
              deudaMinor: paso.efecto.deudaMinor,
              descripcion: `Corrección (${paso.origenRef.startsWith(PREFIJO_VENTA_EVENTO) ? MOTIVO_VENTA_EVENTO : paso.motivo}): ${ultimo?.descripcion ?? paso.origenRef}`,
              origenRef: paso.origenRef,
              anulaId: ultimo?.id ?? null,
            },
          });
        } else {
          const e = paso.esperado;
          let descripcion = e.descripcion;
          if (e.tipo === "REPARTO_PUNTO" && paso.efecto.deudaMinor !== 0) {
            descripcion +=
              paso.efecto.deudaMinor < 0
                ? ` · +${pesos(-paso.efecto.deudaMinor)} a cuenta de lo que le debe el estudio`
                : ` · ${pesos(paso.efecto.deudaMinor)} retenidos a cuenta de su deuda`;
          }
          await tx.fotofficeCuentaMovimiento.create({
            data: {
              workspaceId,
              userId,
              fecha: e.fecha,
              tipo: e.tipo,
              aPagarMinor: paso.efecto.aPagarMinor,
              deudaMinor: paso.efecto.deudaMinor,
              descripcion,
              origenRef: e.origenRef,
              huella: paso.huella,
            },
          });
        }
        anotados++;
      }
      return anotados;
    },
    { timeout: 20_000 },
  );
}

/** Sincroniza todas las cuentas activas del workspace. Nunca lanza: lo usa el cobro de pedidos. */
export async function sincronizarCuentasDelWorkspace(workspaceId: string): Promise<void> {
  try {
    const cuentas = await prisma.fotofficeCuenta.findMany({ where: { workspaceId, activa: true }, select: { userId: true } });
    for (const c of cuentas) await sincronizarCuenta(workspaceId, c.userId);
  } catch (e) {
    console.error("[cuentas] no se pudo sincronizar", workspaceId, e);
  }
}

/** Para el final de un cobro: solo si el workspace tiene cuentas; nunca rompe el cobro. */
export async function sincronizarDespuesDeCobro(workspaceId: string): Promise<void> {
  try {
    const hay = await prisma.fotofficeCuenta.count({ where: { workspaceId, activa: true } });
    if (hay > 0) await sincronizarCuentasDelWorkspace(workspaceId);
  } catch (e) {
    console.error("[cuentas] sincronización después del cobro", e);
  }
}

// --- Acciones del dueño --------------------------------------------------------------------------

export type Resultado = { ok: true } | { ok: false; error: string };

export async function abrirCuenta(workspaceId: string, userId: number, abiertaDesde: Date): Promise<Resultado> {
  const miembro = await prisma.workspaceMembership.findUnique({ where: { userId_workspaceId: { userId, workspaceId } }, select: { id: true } });
  if (!miembro) return { ok: false, error: "Esa persona no es parte del equipo de este espacio." };
  await prisma.fotofficeCuenta.upsert({
    where: { workspaceId_userId: { workspaceId, userId } },
    create: { workspaceId, userId, abiertaDesde },
    update: { activa: true },
  });
  return { ok: true };
}

export async function anotarManual(input: {
  workspaceId: string;
  userId: number;
  tipo: "SALDO_INICIAL" | "AJUSTE";
  aPagarMinor: number;
  deudaMinor: number;
  descripcion: string;
  fecha: Date;
  autorId: number;
}): Promise<Resultado> {
  if (input.aPagarMinor === 0 && input.deudaMinor === 0) return { ok: false, error: "Poné un importe distinto de cero." };
  if (!input.descripcion.trim()) return { ok: false, error: "Escribí una nota que explique el movimiento." };
  const cuenta = await prisma.fotofficeCuenta.findUnique({ where: { workspaceId_userId: { workspaceId: input.workspaceId, userId: input.userId } } });
  if (!cuenta) return { ok: false, error: "Esa persona no tiene cuenta abierta." };
  await prisma.fotofficeCuentaMovimiento.create({
    data: {
      workspaceId: input.workspaceId,
      userId: input.userId,
      fecha: input.fecha,
      tipo: input.tipo,
      aPagarMinor: input.aPagarMinor,
      deudaMinor: input.deudaMinor,
      descripcion: input.descripcion.trim(),
      createdByUserId: input.autorId,
    },
  });
  return { ok: true };
}

/** Anula un movimiento manual (saldo inicial o ajuste) anotando su contrapartida. */
export async function anularManual(workspaceId: string, movimientoId: string, motivo: string, autorId: number): Promise<Resultado> {
  if (!motivo.trim()) return { ok: false, error: "Escribí por qué se anula." };
  const m = await prisma.fotofficeCuentaMovimiento.findFirst({ where: { id: movimientoId, workspaceId } });
  if (!m) return { ok: false, error: "No encontramos ese movimiento." };
  if (m.tipo !== "SALDO_INICIAL" && m.tipo !== "AJUSTE") {
    return { ok: false, error: "Solo se anulan acá el saldo inicial y los ajustes. Un pago se anula desde la Caja." };
  }
  return prisma.$transaction(async (tx) => {
    await candado(tx, workspaceId, m.userId);
    const ya = await tx.fotofficeCuentaMovimiento.findFirst({ where: { workspaceId, anulaId: m.id }, select: { id: true } });
    if (ya) return { ok: false as const, error: "Ese movimiento ya está anulado." };
    await tx.fotofficeCuentaMovimiento.create({
      data: {
        workspaceId,
        userId: m.userId,
        fecha: new Date(),
        tipo: "CORRECCION",
        aPagarMinor: -m.aPagarMinor,
        deudaMinor: -m.deudaMinor,
        descripcion: `Anulación de «${m.descripcion}»: ${motivo.trim()}`,
        anulaId: m.id,
        createdByUserId: autorId,
      },
    });
    return { ok: true as const };
  });
}

/**
 * Lo que un pago o adelanto mueve en la cuenta, con el candado ya tomado. Un pago cubre el saldo a pagar y
 * lo que sobra baja la deuda pactada; un adelanto es a cuenta de trabajos futuros y no toca la deuda.
 */
async function efectoEnLaCuenta(tx: Tx, e: { workspaceId: string; userId: number; tipo: "PAGO" | "ADELANTO"; montoMinor: number }) {
  if (e.tipo === "ADELANTO") return { aPagarMinor: -e.montoMinor, deudaMinor: 0, aclaracion: "" };
  const movs = await tx.fotofficeCuentaMovimiento.findMany({
    where: { workspaceId: e.workspaceId, userId: e.userId },
    select: { aPagarMinor: true, deudaMinor: true },
  });
  const efecto = efectoDelPago(e.montoMinor, saldos(movs));
  return { ...efecto, aclaracion: efecto.deudaMinor < 0 ? ` · ${pesos(-efecto.deudaMinor)} a cuenta de la deuda pactada` : "" };
}

/** Pago o adelanto: egreso en la Caja (categoría «Sueldos») y movimiento en la cuenta, juntos. */
export async function registrarPago(input: {
  workspaceId: string;
  userId: number;
  tipo: "PAGO" | "ADELANTO";
  montoMinor: number;
  accountId: string;
  paymentMethod: string;
  nota: string;
  autorId: number;
}): Promise<Resultado> {
  if (!Number.isInteger(input.montoMinor) || input.montoMinor <= 0) return { ok: false, error: "El importe tiene que ser mayor que cero." };
  const [cuenta, caja] = await Promise.all([
    prisma.fotofficeCuenta.findUnique({ where: { workspaceId_userId: { workspaceId: input.workspaceId, userId: input.userId } } }),
    prisma.cashAccount.findFirst({ where: { id: input.accountId, workspaceId: input.workspaceId, isActive: true }, select: { id: true } }),
  ]);
  if (!cuenta) return { ok: false, error: "Esa persona no tiene cuenta abierta." };
  if (!caja) return { ok: false, error: "Elegí una caja válida." };
  const nombre = (await nombresDeUsuarios([input.userId])).get(input.userId) ?? `Usuario ${input.userId}`;
  const etiqueta = input.tipo === "PAGO" ? "Pago" : "Adelanto";
  const descripcion = `${etiqueta} a ${nombre}${input.nota.trim() ? ` · ${input.nota.trim()}` : ""}`;
  const ahora = new Date();

  await prisma.$transaction(async (tx) => {
    await candado(tx, input.workspaceId, input.userId);
    const { aclaracion, ...efecto } = await efectoEnLaCuenta(tx, input);
    const mov = await tx.fotofficeCuentaMovimiento.create({
      data: {
        workspaceId: input.workspaceId,
        userId: input.userId,
        fecha: ahora,
        tipo: input.tipo,
        ...efecto,
        descripcion: `${descripcion}${aclaracion}`,
        createdByUserId: input.autorId,
      },
    });
    const categoryId = await ensureCashCategory(tx, input.workspaceId, "Sueldos", "EGRESO");
    const egreso = await recordCashMovement(tx, {
      workspaceId: input.workspaceId,
      accountId: input.accountId,
      kind: "EGRESO",
      amountMinor: input.montoMinor,
      occurredAt: ahora,
      description: descripcion,
      sourceModule: MODULO_CAJA_CUENTA,
      sourceRef: mov.id,
      categoryId,
      paymentMethod: input.paymentMethod,
      createdByUserId: input.autorId,
    });
    await tx.fotofficeCuentaMovimiento.update({ where: { id: mov.id }, data: { cashMovementId: egreso.id } });
  });
  return { ok: true };
}

export type EgresoVinculable = { id: string; fecha: Date; montoMinor: number; descripcion: string; caja: string };

/** Egresos de «Sueldos» de los últimos 90 días que no están unidos a ninguna cuenta ni anulados. */
export async function egresosVinculables(workspaceId: string): Promise<EgresoVinculable[]> {
  const desde = new Date(Date.now() - 90 * 86_400_000);
  const egresos = await prisma.cashMovement.findMany({
    where: { workspaceId, kind: "EGRESO", occurredAt: { gte: desde }, category: { name: "Sueldos" }, reversesMovementId: null },
    select: { id: true, occurredAt: true, amountArs: true, description: true, account: { select: { name: true } } },
    orderBy: { occurredAt: "desc" },
    take: 200,
  });
  if (egresos.length === 0) return [];
  const ids = egresos.map((e) => e.id);
  const [vinculados, reversos] = await Promise.all([
    prisma.fotofficeCuentaMovimiento.findMany({ where: { cashMovementId: { in: ids } }, select: { cashMovementId: true } }),
    prisma.cashMovement.findMany({ where: { reversesMovementId: { in: ids } }, select: { reversesMovementId: true } }),
  ]);
  const fuera = new Set([...vinculados.map((v) => v.cashMovementId), ...reversos.map((r) => r.reversesMovementId)]);
  return egresos
    .filter((e) => !fuera.has(e.id))
    .map((e) => ({ id: e.id, fecha: e.occurredAt, montoMinor: decimalArsToMinor(e.amountArs), descripcion: e.description, caja: e.account.name }));
}

export async function vincularEgreso(input: {
  workspaceId: string;
  userId: number;
  cashMovementId: string;
  tipo: "PAGO" | "ADELANTO";
  autorId: number;
}): Promise<Resultado> {
  const cuenta = await prisma.fotofficeCuenta.findUnique({ where: { workspaceId_userId: { workspaceId: input.workspaceId, userId: input.userId } } });
  if (!cuenta) return { ok: false, error: "Esa persona no tiene cuenta abierta." };
  const elegible = (await egresosVinculables(input.workspaceId)).find((e) => e.id === input.cashMovementId);
  if (!elegible) return { ok: false, error: "Ese egreso ya está vinculado, anulado o no es de «Sueldos»." };
  await prisma.$transaction(async (tx) => {
    await candado(tx, input.workspaceId, input.userId);
    const { aclaracion, ...efecto } = await efectoEnLaCuenta(tx, { ...input, montoMinor: elegible.montoMinor });
    await tx.fotofficeCuentaMovimiento.create({
      data: {
        workspaceId: input.workspaceId,
        userId: input.userId,
        fecha: elegible.fecha,
        tipo: input.tipo,
        ...efecto,
        descripcion: `${input.tipo === "PAGO" ? "Pago" : "Adelanto"} (egreso de Caja): ${elegible.descripcion}${aclaracion}`,
        cashMovementId: elegible.id,
        createdByUserId: input.autorId,
      },
    });
  });
  return { ok: true };
}

// --- Reparto de los puntos -----------------------------------------------------------------------

export type RepartoVista = { puntoId: string; puntoNombre: string; userId: number | null; porcentaje: number; desde: Date | null; activa: boolean };

export async function leerRepartos(workspaceId: string): Promise<RepartoVista[]> {
  const [puntos, repartos] = await Promise.all([
    prisma.fotofficePuntoRecepcion.findMany({ where: { workspaceId }, select: { id: true, nombre: true }, orderBy: { nombre: "asc" } }),
    prisma.fotofficeRepartoPunto.findMany({ where: { workspaceId } }),
  ]);
  return puntos.map((p) => {
    const r = repartos.find((x) => x.puntoId === p.id);
    return {
      puntoId: p.id,
      puntoNombre: p.nombre,
      userId: r?.userId ?? null,
      porcentaje: r ? Number(r.porcentaje.toString()) : 50,
      desde: r?.desde ?? null,
      activa: r?.activa ?? false,
    };
  });
}

export async function guardarReparto(input: { workspaceId: string; puntoId: string; userId: number; porcentaje: number; activa: boolean }): Promise<Resultado> {
  if (!(input.porcentaje > 0 && input.porcentaje <= 100)) return { ok: false, error: "El porcentaje va de 1 a 100." };
  const punto = await prisma.fotofficePuntoRecepcion.findFirst({ where: { id: input.puntoId, workspaceId: input.workspaceId }, select: { id: true } });
  if (!punto) return { ok: false, error: "No encontramos ese punto." };
  const cuenta = await prisma.fotofficeCuenta.findUnique({ where: { workspaceId_userId: { workspaceId: input.workspaceId, userId: input.userId } } });
  if (!cuenta) return { ok: false, error: "Primero abrile una cuenta a esa persona." };
  const antes = await prisma.fotofficeRepartoPunto.findUnique({ where: { workspaceId_puntoId: { workspaceId: input.workspaceId, puntoId: input.puntoId } } });
  // Otra persona, o volver a encender: rige desde ahora (lo de antes no se le anota a nadie de nuevo).
  const reinicia = !antes || antes.userId !== input.userId || (!antes.activa && input.activa);
  await prisma.fotofficeRepartoPunto.upsert({
    where: { workspaceId_puntoId: { workspaceId: input.workspaceId, puntoId: input.puntoId } },
    create: { workspaceId: input.workspaceId, puntoId: input.puntoId, userId: input.userId, porcentaje: input.porcentaje, activa: input.activa },
    update: { userId: input.userId, porcentaje: input.porcentaje, activa: input.activa, ...(reinicia ? { desde: new Date() } : {}) },
  });
  return { ok: true };
}
