/**
 * QR único de entrega: lógica del servicio sin Prisma ni `server-only`, con la base y las acciones
 * inyectadas para poder probarla. `servicio.ts` la conecta con la base real.
 */
import { notaDelEquipo } from "@/lib/equipo/reglas";
import { accionesPermitidas, type Accion, type Actor, type TipoDePedido } from "./reglas";
import type { PedidoDelSobre } from "./resolver";

export type EventoDeEntrega = "EN_ESCUELA" | "LISTO" | "ENTREGADO" | "RECIBIDO";

/** Lo mínimo que se necesita de la base (dentro de una transacción). */
export type DbDeEventos = {
  existeEvento(tipo: TipoDePedido, pedidoId: number, evento: EventoDeEntrega): Promise<boolean>;
  crearEvento(d: { tipo: TipoDePedido; pedidoId: number; evento: EventoDeEntrega; userId: number | null; nota: string | null; dispositivoId: number | null }): Promise<void>;
  /** Pasa el pedido escolar a «Para entregar» (marca impreso). */
  moverAParaEntregar(p: PedidoDelSobre): Promise<void>;
  /** Corre `fn` en una transacción: todo o nada. */
  transaccion<T>(fn: (db: DbDeEventos) => Promise<T>): Promise<T>;
};

/** Id del pedido según el tipo: printOrderId, itemTiendaId u orderCanjeId. */
export function idDelPedido(p: PedidoDelSobre): number | null {
  const i = p.interno;
  return p.tipo === "COMUN" ? i.printOrderId : p.tipo === "ESCOLAR_TIENDA" ? i.itemTiendaId : i.orderCanjeId;
}

/** No toca nada si ya hay `EN_ESCUELA`. `mover` sólo se respeta si el pedido no está entregado ni cancelado. */
export async function registrarEnEscuelaCon(
  db: DbDeEventos,
  p: PedidoDelSobre,
  userId: number,
  mover: boolean,
): Promise<{ registrado: boolean }> {
  const id = idDelPedido(p);
  if (id == null || p.tipo === "COMUN") return { registrado: false };
  return db.transaccion(async (tx) => {
    if (await tx.existeEvento(p.tipo, id, "EN_ESCUELA")) return { registrado: false };
    await tx.crearEvento({ tipo: p.tipo, pedidoId: id, evento: "EN_ESCUELA", userId, nota: null, dispositivoId: null });
    const vivo = p.reglas.paso !== "ENTREGADO" && p.reglas.paso !== "CANCELADO";
    if (mover && vivo) await tx.moverAParaEntregar(p);
    return { registrado: true };
  });
}

export type AccionesReales = {
  /** Común: «Listo para retirar» (con aviso al cliente). */
  listoComun(printOrderId: number, quien: { userId?: number; nota: string }): Promise<void>;
  entregadoComun(printOrderId: number, quien: { userId?: number; nota: string }): Promise<void>;
  /** Escolar: marca LISTO o ENTREGADO; false si el paso no lo permite. Nunca avisa a la familia. */
  marcarEscolar(p: PedidoDelSobre, accion: "LISTO" | "ENTREGADO"): Promise<boolean>;
  crearEvento: DbDeEventos["crearEvento"];
};

function notaComun(actor: Actor, accion: Accion, dispositivo: { nombre: string } | null): string {
  if (actor === "EQUIPO" && dispositivo && accion === "LISTO") return notaDelEquipo(dispositivo.nombre);
  if (accion === "RECIBIDO") return "Confirmado por el cliente";
  if (accion === "LISTO") return "Listo para retirar (QR del sobre, fotógrafo)";
  return actor === "LAB" ? "Entregado por el laboratorio (QR del sobre)" : "Entregado por el fotógrafo (QR del sobre)";
}

export async function ejecutarAccionCon(
  a: AccionesReales,
  p: PedidoDelSobre,
  actor: Actor,
  accion: Accion,
  userId: number | null,
  dispositivo: { id: number; nombre: string } | null = null,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!accionesPermitidas(actor, p.reglas).includes(accion)) {
    return { ok: false, error: "No podés hacer eso con este pedido." };
  }
  const id = idDelPedido(p);
  if (id == null) return { ok: false, error: "No encontramos ese pedido." };
  let nota: string | null = null;
  try {
    if (p.tipo === "COMUN") {
      nota = notaComun(actor, accion, dispositivo);
      const quien = { userId: userId ?? undefined, nota };
      if (accion === "LISTO") await a.listoComun(id, quien);
      else await a.entregadoComun(id, quien);
    } else {
      // Escolar: sin dispositivo la nota sigue nula; con celular del equipo queda quién fue.
      if (actor === "EQUIPO" && dispositivo && accion === "LISTO") nota = notaDelEquipo(dispositivo.nombre);
      const hecho = await a.marcarEscolar(p, accion === "LISTO" ? "LISTO" : "ENTREGADO");
      if (!hecho) return { ok: false, error: `El pedido está en «${p.textoDelEstado}»: no se puede marcar así.` };
    }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "No se pudo completar la acción." };
  }
  // El historial es complementario: la acción ya está hecha, así que si no se puede guardar
  // (tabla sin migrar, corte de base) no se la hace fallar: reintentar daría «No podés hacer eso».
  try {
    await a.crearEvento({ tipo: p.tipo, pedidoId: id, evento: accion, userId, nota, dispositivoId: dispositivo?.id ?? null });
  } catch (err) {
    console.warn("[entrega-qr] no se pudo guardar el evento del historial", err);
  }
  return { ok: true };
}
