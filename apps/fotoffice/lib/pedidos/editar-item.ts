import "server-only";
import { randomUUID } from "node:crypto";
import { prisma, type Prisma } from "@repo/db";
import { diaEnBuenosAires } from "@/lib/presupuestos/estados";
import { lockStockRows } from "@/lib/sales/stock-lock";
import { applyStockMovement } from "@/lib/sales/variant-stock";
import { MENSAJES_PEDIDO, puedeGestionarPedidos, type CtxPedidos } from "./acceso";
import { cuotasDeCargo } from "./cargos-puro";
import { esEstadoPedido, OPCIONES_TRANSACCION_PEDIDO } from "./constantes";
import { imputadoPorCuota } from "./estado";
import { cerrarTrabajosDelPedido, devolverStockApartado, posicionesEntregadas } from "./pedidos";
import { bloquearPedido, fechaParaBase, pesosDeBase, pesosParaBase, planesDe } from "./plan";
import { aCentavos, desdeCentavos, tieneHastaDosDecimales } from "./plan-cuotas";
import { pesosPedido } from "./pantalla";
import { esRenglonEditable, renglonDe, repartirBaja, totalesConRenglon, type Renglon } from "./editar-item-puro";

/**
 * Editar los renglones de un pedido ya tomado (pedido de Daniel, 18/12/2026, para Sabi y Cami en
 * atención al público). El caso: un señor deja VHS a digitalizar y un pendrive de 64 GB, paga la
 * mitad de todo, y en el medio decide llevarse uno de 128 GB. En vez de anular y rehacer el pedido:
 *
 * - «Cambiar» la cantidad o el precio de un renglón (`cambiarItemDelPedido`);
 * - «Quitar» un renglón (`quitarItemDelPedido`);
 * - «Cambiar por otro producto»: quitar uno y agregar otro en la misma operación
 *   (`agregarItemAlPedido` con `reemplaza`, en `./agregar-item.ts`).
 *
 * En los tres, el total del pedido se recalcula solo y el plan de cuotas se acomoda: lo cobrado
 * (la seña) queda donde está y el saldo es el total nuevo menos lo cobrado (`ajustarPlanPorDiferencia`).
 *
 * Al quitar un renglón:
 * - no se puede si su trabajo ya se entregó o si tiene videos grabados;
 * - su trabajo se cierra (queda en el historial, como al cancelar un pedido) y se suelta del renglón;
 * - vuelve el stock que apartó (y los insumos que gastó), como al cancelar un pedido;
 * - los renglones de abajo suben un lugar, así que los trabajos y las citas de esos renglones
 *   (`pedidoItemIndex`) se corren uno para arriba;
 * - sus citas de la agenda quedan, sueltas del renglón: se avisa para revisarlas.
 *
 * Al cambiar la cantidad, si el renglón apartó stock, se aparta o se devuelve la diferencia (un
 * movimiento `PEDIDO` más con la misma nota `item:<id>`, así la cancelación devuelve el neto). Los
 * insumos de la receta y las cuentas a pagar no se recalculan: eso se revisa a mano.
 *
 * Todo con el candado del pedido. CANCELADO no se edita; COMPLETADO sí y sigue COMPLETADO.
 * Nunca loguea datos personales.
 */

type Tx = Prisma.TransactionClient;

export type ResultadoEditarItem =
  | { ok: true; totalArs: number; diferenciaArs: number; citasSueltas: number }
  | { ok: false; error: string };

export const MENSAJES_EDITAR = {
  noEsta: "Ese renglón ya no está en el pedido. Volvé a abrirlo.",
  noEditable: "Ese renglón no se puede cambiar desde acá.",
  cantidad: "La cantidad tiene que ser un número entero mayor que cero.",
  precio: "El precio no es válido.",
  sinCambios: "No cambiaste nada.",
  entregado: "Ese renglón ya se entregó: no se puede quitar.",
  conVideos: "Ese renglón ya tiene videos grabados: no se puede quitar.",
  ultimo: "Es el único renglón del pedido. Si el cliente no se lleva nada, cancelá el pedido.",
} as const;

export class CorteEditar extends Error {
  constructor(readonly mensaje: string) {
    super(mensaje);
  }
}

const ID = /^[A-Za-z0-9_-]{1,64}$/;
type Objeto = Record<string, unknown>;
const esObjeto = (v: unknown): v is Objeto => typeof v === "object" && v !== null && !Array.isArray(v);

/** El pedido tal como lo necesitan las ediciones. */
export type PedidoParaEditar = { id: string; status: string; items: unknown; totals: unknown; totalArs: { toString(): string } };

export async function leerPedidoParaEditar(tx: Tx, workspaceId: string, pedidoId: string): Promise<PedidoParaEditar> {
  await bloquearPedido(tx, pedidoId);
  const p = await tx.fotofficePedido.findFirst({
    where: { id: pedidoId, workspaceId },
    select: { id: true, status: true, items: true, totals: true, totalArs: true },
  });
  if (!p || !esEstadoPedido(p.status)) throw new CorteEditar(MENSAJES_PEDIDO.noExiste);
  if (p.status === "CANCELADO") throw new CorteEditar(MENSAJES_PEDIDO.cancelado);
  return p;
}

/** El renglón guardado (con todos sus campos, también los que no se muestran) y su posición. */
function renglonGuardado(items: unknown, itemId: string): { indice: number; item: Objeto } {
  const lista = Array.isArray(items) ? items : [];
  const indice = lista.findIndex((x) => esObjeto(x) && x.id === itemId);
  if (indice < 0) throw new CorteEditar(MENSAJES_EDITAR.noEsta);
  const item = lista[indice] as Objeto;
  if (!esRenglonEditable(item)) throw new CorteEditar(MENSAJES_EDITAR.noEditable);
  return { indice, item };
}

/** El neto que el pedido tiene guardado para el renglón; si no está, se calcula. */
function renglonActual(totals: unknown, item: Objeto): Renglon {
  const guardado = esObjeto(totals) && esObjeto(totals.renglones) ? totals.renglones[item.id as string] : undefined;
  if (esObjeto(guardado) && typeof guardado.neto === "number") {
    return {
      bruto: typeof guardado.bruto === "number" ? guardado.bruto : guardado.neto,
      descuento: typeof guardado.descuento === "number" ? guardado.descuento : 0,
      neto: guardado.neto,
    };
  }
  return renglonDe(item as never);
}

/**
 * Acomoda el plan de cuotas a un cambio del total de `deltaArs` (ya escrito o por escribir):
 * - sube: una cuota nueva por la diferencia, que vence hoy (como un cargo o un renglón agregado);
 * - baja: achica las cuotas sin cobrar, de la última a la primera (`repartirBaja`). Si lo cobrado
 *   ya pasa el total nuevo, corta con un mensaje claro: primero hay que anular un cobro.
 */
export async function ajustarPlanPorDiferencia(
  tx: Tx,
  d: { workspaceId: string; pedidoId: string; items: unknown; deltaArs: number; totalNuevoArs: number; ahora: Date },
): Promise<void> {
  const delta = aCentavos(d.deltaArs);
  if (delta === 0) return;
  if (delta > 0) {
    const ultima = await tx.fotofficePedidoCuota.findFirst({
      where: { workspaceId: d.workspaceId, pedidoId: d.pedidoId },
      orderBy: [{ position: "desc" }],
      select: { position: true },
    });
    await tx.fotofficePedidoCuota.create({
      data: {
        id: randomUUID(),
        workspaceId: d.workspaceId,
        pedidoId: d.pedidoId,
        position: (ultima?.position ?? 0) + 1,
        dueDate: fechaParaBase(diaEnBuenosAires(d.ahora)),
        amountArs: pesosParaBase(desdeCentavos(delta)),
        suggestedMethod: null,
      },
      select: { id: true },
    });
    return;
  }

  const plan = (await planesDe(d.workspaceId, [d.pedidoId], tx)).get(d.pedidoId)!;
  const imputado = imputadoPorCuota(plan.imputaciones);
  const conImputaciones = new Set(plan.imputaciones.map((i) => i.cuotaId));
  const cambios = repartirBaja(
    plan.cuotas.map((c) => ({
      id: c.id,
      position: c.position,
      montoMinor: aCentavos(c.amountArs),
      imputadoMinor: imputado.get(c.id) ?? 0,
      conImputaciones: conImputaciones.has(c.id),
    })),
    -delta,
    cuotasDeCargo(d.items),
  );
  if (cambios === null) {
    let cobrado = 0;
    for (const v of imputado.values()) cobrado += v;
    throw new CorteEditar(
      `Ya se cobraron ${pesosPedido(desdeCentavos(cobrado))} y el pedido quedaría en ${pesosPedido(d.totalNuevoArs)}. ` +
        "Primero anulá el cobro (o devolvé la diferencia) y después hacé el cambio.",
    );
  }
  for (const c of cambios) {
    if ("borrar" in c) {
      await tx.fotofficePedidoCuota.deleteMany({ where: { workspaceId: d.workspaceId, pedidoId: d.pedidoId, id: c.id } });
    } else {
      await tx.fotofficePedidoCuota.update({ where: { id: c.id }, data: { amountArs: pesosParaBase(desdeCentavos(c.montoMinor)) }, select: { id: true } });
    }
  }
}

/** Escribe ítems, totales y total del pedido. */
async function guardarPedido(tx: Tx, pedidoId: string, items: unknown[], totals: Objeto, totalArs: number): Promise<void> {
  await tx.fotofficePedido.update({
    where: { id: pedidoId },
    data: {
      items: items as unknown as Prisma.InputJsonValue,
      totals: totals as Prisma.InputJsonValue,
      totalArs: pesosParaBase(totalArs),
    },
    select: { id: true },
  });
}

/**
 * Quita el renglón `itemId` dentro de la transacción: devuelve su stock, cierra sus trabajos, corre
 * los índices de los de abajo. NO escribe el pedido ni el plan: devuelve los ítems y totales nuevos
 * para que quien llama los guarde (así «Cambiar por otro producto» escribe una sola vez).
 */
export async function quitarRenglonEnTx(
  tx: Tx,
  ctx: CtxPedidos,
  p: PedidoParaEditar,
  itemId: string,
): Promise<{ items: unknown[]; totals: Objeto; renglon: Renglon; nombre: string; citasSueltas: number }> {
  const { workspaceId } = ctx;
  const { indice, item } = renglonGuardado(p.items, itemId);
  const actuales = p.items as unknown[];

  if ((await posicionesEntregadas(tx, workspaceId, p.id)).has(indice)) throw new CorteEditar(MENSAJES_EDITAR.entregado);
  const trabajos = await tx.fotofficeProyecto.findMany({ where: { workspaceId, pedidoId: p.id, pedidoItemIndex: indice }, select: { id: true } });
  if (trabajos.length > 0) {
    const videos = await tx.digitalizacionGrabacion.count({ where: { workspaceId, proyectoId: { in: trabajos.map((t) => t.id) } } });
    if (videos > 0) throw new CorteEditar(MENSAJES_EDITAR.conVideos);
  }

  const nombre = typeof item.nombre === "string" ? item.nombre : "el renglón";
  // El stock, ANTES de tocar los ítems y los índices: `devolverStockApartado` los lee.
  await devolverStockApartado(tx, { workspaceId, pedidoId: p.id, createdByUserId: ctx.userId, soloItemId: itemId });
  await cerrarTrabajosDelPedido(tx, {
    workspaceId,
    pedidoId: p.id,
    motivo: "Se quitó del pedido",
    soloPosicion: indice,
    nota: `Se quitó «${nombre}» del pedido.`,
  });

  // Se sueltan del renglón (quedan en el historial del pedido) y los de abajo suben uno, en orden
  // ascendente: el lugar de arriba ya quedó libre y los únicos (pedido, índice, …) no chocan.
  await tx.fotofficeProyecto.updateMany({ where: { workspaceId, pedidoId: p.id, pedidoItemIndex: indice }, data: { pedidoItemIndex: null } });
  const citas = await tx.fotofficeCita.updateMany({ where: { workspaceId, pedidoId: p.id, pedidoItemIndex: indice }, data: { pedidoItemIndex: null } });
  for (let i = indice + 1; i < actuales.length; i++) {
    await tx.fotofficeProyecto.updateMany({ where: { workspaceId, pedidoId: p.id, pedidoItemIndex: i }, data: { pedidoItemIndex: i - 1 } });
    await tx.fotofficeCita.updateMany({ where: { workspaceId, pedidoId: p.id, pedidoItemIndex: i }, data: { pedidoItemIndex: i - 1 } });
  }

  const renglon = renglonActual(p.totals, item);
  const seccion = typeof item.seccion === "string" ? item.seccion : null;
  return {
    items: actuales.filter((_, j) => j !== indice),
    totals: totalesConRenglon(p.totals, itemId, seccion, renglon, null),
    renglon,
    nombre,
    citasSueltas: citas.count,
  };
}

function falla(donde: string, e: unknown): void {
  const err = e as { code?: unknown } | null;
  console.error(`[pedidos] ${donde} falló`, { codigo: typeof err?.code === "string" ? err.code : null });
}

// --- Quitar ------------------------------------------------------------------------------------

export async function quitarItemDelPedido(
  ctx: CtxPedidos,
  datos: { pedidoId: unknown; itemId: unknown },
  ahora: Date = new Date(),
): Promise<ResultadoEditarItem> {
  if (!puedeGestionarPedidos(ctx) || ctx.userId === null) return { ok: false, error: MENSAJES_PEDIDO.sinPermiso };
  if (!datos || typeof datos !== "object") return { ok: false, error: MENSAJES_PEDIDO.datosInvalidos };
  const { pedidoId, itemId } = datos;
  if (typeof pedidoId !== "string" || !ID.test(pedidoId)) return { ok: false, error: MENSAJES_PEDIDO.noExiste };
  if (typeof itemId !== "string" || itemId.length === 0 || itemId.length > 120) return { ok: false, error: MENSAJES_EDITAR.noEsta };
  const { workspaceId } = ctx;
  try {
    return await prisma.$transaction(async (tx): Promise<ResultadoEditarItem> => {
      const p = await leerPedidoParaEditar(tx, workspaceId, pedidoId);
      const quedan = (Array.isArray(p.items) ? p.items : []).filter((x) => esRenglonEditable(x) && (x as Objeto).id !== itemId);
      if (quedan.length === 0) throw new CorteEditar(MENSAJES_EDITAR.ultimo);
      const q = await quitarRenglonEnTx(tx, ctx, p, itemId);
      const delta = -q.renglon.neto;
      const total = desdeCentavos(aCentavos(pesosDeBase(p.totalArs)) + aCentavos(delta));
      await ajustarPlanPorDiferencia(tx, { workspaceId, pedidoId, items: q.items, deltaArs: delta, totalNuevoArs: total, ahora });
      await guardarPedido(tx, pedidoId, q.items, q.totals, total);
      return { ok: true, totalArs: total, diferenciaArs: delta, citasSueltas: q.citasSueltas };
    }, OPCIONES_TRANSACCION_PEDIDO);
  } catch (e) {
    if (e instanceof CorteEditar) return { ok: false, error: e.mensaje };
    falla("quitarItemDelPedido", e);
    return { ok: false, error: MENSAJES_PEDIDO.fallo };
  }
}

// --- Cambiar cantidad o precio -----------------------------------------------------------------

export async function cambiarItemDelPedido(
  ctx: CtxPedidos,
  datos: { pedidoId: unknown; itemId: unknown; cantidad: unknown; precioUnitario: unknown },
  ahora: Date = new Date(),
): Promise<ResultadoEditarItem> {
  if (!puedeGestionarPedidos(ctx) || ctx.userId === null) return { ok: false, error: MENSAJES_PEDIDO.sinPermiso };
  if (!datos || typeof datos !== "object") return { ok: false, error: MENSAJES_PEDIDO.datosInvalidos };
  const { pedidoId, itemId, cantidad, precioUnitario } = datos;
  if (typeof pedidoId !== "string" || !ID.test(pedidoId)) return { ok: false, error: MENSAJES_PEDIDO.noExiste };
  if (typeof itemId !== "string" || itemId.length === 0 || itemId.length > 120) return { ok: false, error: MENSAJES_EDITAR.noEsta };
  if (typeof cantidad !== "number" || !Number.isInteger(cantidad) || cantidad < 1 || cantidad > 100_000) return { ok: false, error: MENSAJES_EDITAR.cantidad };
  if (typeof precioUnitario !== "number" || !Number.isFinite(precioUnitario) || precioUnitario < 0 || !tieneHastaDosDecimales(precioUnitario) || precioUnitario > 1_000_000_000) {
    return { ok: false, error: MENSAJES_EDITAR.precio };
  }
  const { workspaceId } = ctx;
  try {
    return await prisma.$transaction(async (tx): Promise<ResultadoEditarItem> => {
      const p = await leerPedidoParaEditar(tx, workspaceId, pedidoId);
      const { indice, item } = renglonGuardado(p.items, itemId);
      const cantidadAntes = typeof item.cantidad === "number" ? item.cantidad : 1;
      if (cantidadAntes === cantidad && aCentavos(Number(item.precioUnitario)) === aCentavos(precioUnitario)) {
        throw new CorteEditar(MENSAJES_EDITAR.sinCambios);
      }
      const nuevo: Objeto = { ...item, cantidad, precioUnitario: desdeCentavos(aCentavos(precioUnitario)) };
      const antes = renglonActual(p.totals, item);
      const despues = renglonDe(nuevo as never);
      const delta = desdeCentavos(aCentavos(despues.neto) - aCentavos(antes.neto));
      const total = desdeCentavos(aCentavos(pesosDeBase(p.totalArs)) + aCentavos(delta));
      const items = (p.items as unknown[]).map((x, j) => (j === indice ? nuevo : x));
      const seccion = typeof item.seccion === "string" ? item.seccion : null;

      await ajustarPlanPorDiferencia(tx, { workspaceId, pedidoId, items, deltaArs: delta, totalNuevoArs: total, ahora });
      await guardarPedido(tx, pedidoId, items, totalesConRenglon(p.totals, itemId, seccion, antes, despues), total);
      if (cantidad !== cantidadAntes) await ajustarStockApartado(tx, ctx, pedidoId, itemId, cantidad - cantidadAntes);
      return { ok: true, totalArs: total, diferenciaArs: delta, citasSueltas: 0 };
    }, OPCIONES_TRANSACCION_PEDIDO);
  } catch (e) {
    if (e instanceof CorteEditar) return { ok: false, error: e.mensaje };
    falla("cambiarItemDelPedido", e);
    return { ok: false, error: MENSAJES_PEDIDO.fallo };
  }
}

/**
 * Si el renglón apartó stock (y no se devolvió), aparta (`diferencia` > 0) o devuelve (< 0) la
 * diferencia con otro movimiento `PEDIDO` de la misma nota: la cancelación devuelve la suma.
 */
async function ajustarStockApartado(tx: Tx, ctx: CtxPedidos, pedidoId: string, itemId: string, diferencia: number): Promise<void> {
  const { workspaceId } = ctx;
  const nota = `item:${itemId}`;
  const movs = await tx.stockMovement.findMany({
    where: { workspaceId, sourceModule: "pedidos", sourceRef: pedidoId, note: nota, reason: { in: ["PEDIDO", "DEVOLUCION"] } },
    select: { productId: true, variantId: true, reason: true },
  });
  if (movs.some((m) => m.reason === "DEVOLUCION")) return;
  const primero = movs.find((m) => m.reason === "PEDIDO");
  if (!primero) return;
  await lockStockRows(tx, { workspaceId, productIds: [primero.productId], variantIds: primero.variantId ? [primero.variantId] : [] });
  await applyStockMovement(tx, {
    workspaceId,
    productId: primero.productId,
    variantId: primero.variantId,
    qty: -diferencia,
    reason: "PEDIDO",
    sourceModule: "pedidos",
    sourceRef: pedidoId,
    note: nota,
    unitCostArs: null,
    createdByUserId: ctx.userId,
  });
}
