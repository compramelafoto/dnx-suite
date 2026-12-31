import "server-only";
import { prisma } from "@repo/db";
import { leerAjustesCobro } from "@/lib/cobro-ajustes/ajustes";
import { datosTransferenciaPublicos, type DatosTransferencia } from "@/lib/cobro-ajustes/datos";
import { resolverTokenGaleria } from "@/lib/galerias/publico";
import type { CtxPedidos } from "@/lib/pedidos/acceso";
import { ORDERS_MODULE_KEY } from "@/lib/pedidos/acceso";
import { esperarTransferencia, esperasAbiertas } from "@/lib/pedidos/espera-pago";
import { imputadoPorCuota } from "@/lib/pedidos/estado";
import type { DatosPedidoManual, ResultadoAlta } from "@/lib/pedidos/pedidos";
import { pesosDeBase, planesDe } from "@/lib/pedidos/plan";
import { aCentavos, desdeCentavos } from "@/lib/pedidos/plan-cuotas";
import { diaEnBuenosAires } from "@/lib/presupuestos/estados";
import type { DatosAvisoEstudio } from "./aviso-estudio";
import {
  claveDelPedidoOferta,
  datosDelPedido,
  esFormaDePago,
  ofertaDelWorkspace,
  ofertaVigente,
  tipoDeFiesta,
  type TipoFiesta,
  type FormaDePagoOferta,
  type OfertaFotolibro,
} from "./oferta";

/**
 * El pedido del fotolibro de la fiesta desde la galería del cliente (`/galeria/<token>/fotolibro`), sin sesión:
 * el token de la galería es la llave y el workspace sale del slug. Nada de lo que manda el navegador se cree:
 * el cliente, el precio, el descuento y las cuotas salen del token y de la oferta del servidor (`./oferta.ts`).
 *
 * - El pedido se da de alta con `crearPedidoManual`, a nombre del dueño (como el bot de WhatsApp), con la
 *   clave de alta de la galería-cliente: un doble clic, volver a entrar o cambiar de forma de pago después
 *   devuelven el MISMO pedido.
 * - El pago de la cuota que toca se deja anotado como transferencia esperada (`esperarTransferencia`, el mismo
 *   «Pagar por transferencia» del enlace del pedido), con el monto único si la organización lo usa.
 *
 * Nunca loguea datos personales.
 */

export const MENSAJES_OFERTA = {
  noDisponible: "Esta propuesta ya no está disponible.",
  vencida: "La promoción terminó. Escribinos y vemos cómo ayudarte.",
  forma: "Elegí una forma de pago.",
  fallo: "No pudimos tomar tu pedido. Probá de nuevo en un rato o escribinos.",
  demasiados: "Hiciste muchos intentos seguidos. Esperá unos minutos y probá de nuevo.",
} as const;

export type ClienteDeLaOferta = {
  galeriaClienteId: string;
  galeriaNombre: string;
  galeriaNumero: string;
  galeriaOwnerUserId: number | null;
  clientId: string | null;
  nombre: string | null;
  email: string | null;
  telefono: string | null;
};

/** El cliente de la galería dueño del token (galería publicada, enlace no anulado). null si el token no sirve. */
export async function resolverClienteDeOferta(workspaceId: string, token: unknown): Promise<ClienteDeLaOferta | null> {
  const r = await resolverTokenGaleria(workspaceId, token);
  if (!r.ok) return null;
  const gc = await prisma.fotofficeGaleriaCliente.findFirst({
    where: { id: r.cliente.id, workspaceId },
    select: { clientId: true, name: true, email: true, phone: true },
  });
  if (!gc) return null;
  return {
    galeriaClienteId: r.cliente.id,
    galeriaNombre: r.galeria.name,
    galeriaNumero: r.galeria.number,
    galeriaOwnerUserId: r.galeria.ownerUserId ?? null,
    clientId: gc.clientId ?? null,
    nombre: gc.name?.trim() || null,
    email: gc.email?.trim() || null,
    telefono: gc.phone?.trim() || null,
  };
}

/** El tipo de fiesta del cliente según sus pedidos de cobertura (`tipoDeFiesta`). Sin contacto, «FIESTA». */
export async function fiestaDelCliente(workspaceId: string, clientId: string | null): Promise<TipoFiesta> {
  if (!clientId) return "FIESTA";
  const pedidos = await prisma.fotofficePedido.findMany({
    where: { workspaceId, clientId },
    orderBy: { createdAt: "desc" },
    take: 50,
    select: { status: true, items: true },
  });
  return tipoDeFiesta(pedidos);
}

export type CuotaOferta = { posicion: number; vence: string; importe: number; pagada: boolean };

export type EstadoPedidoOferta = {
  numero: string;
  forma: FormaDePagoOferta;
  total: number;
  cancelado: boolean;
  cuotas: CuotaOferta[];
  /** La primera cuota con saldo: lo que hay que transferir ahora. null si ya está todo pago (o cancelado). */
  proxima: { posicion: number; vence: string; saldo: number; aTransferir: number | null } | null;
};

/** Lo que ve el cliente después de confirmar. */
export type VistaPedidoOferta = {
  estado: EstadoPedidoOferta;
  transferencia: DatosTransferencia | null;
  enlacePedido: string | null;
};

/** El pedido de la oferta de este cliente de galería, si ya existe. */
export async function estadoDelPedidoOferta(workspaceId: string, galeriaClienteId: string): Promise<{ pedidoId: string; estado: EstadoPedidoOferta; cuotaProximaId: string | null } | null> {
  const p = await prisma.fotofficePedido.findFirst({
    where: { workspaceId, altaKey: claveDelPedidoOferta(galeriaClienteId) },
    select: { id: true, number: true, status: true, totalArs: true, paymentOption: true },
  });
  if (!p) return null;
  const [planes, esperas] = await Promise.all([planesDe(workspaceId, [p.id]), esperasAbiertas(workspaceId, p.id)]);
  const plan = planes.get(p.id) ?? { cuotas: [], imputaciones: [] };
  const imputado = imputadoPorCuota(plan.imputaciones);
  const cancelado = p.status === "CANCELADO";
  const cuotas = plan.cuotas.map((c) => {
    const saldo = aCentavos(c.amountArs) - (imputado.get(c.id) ?? 0);
    return { id: c.id, posicion: c.position, vence: c.dueDate, importe: c.amountArs, saldo: desdeCentavos(Math.max(0, saldo)), pagada: saldo <= 0 };
  });
  const prox = cancelado ? undefined : cuotas.find((c) => !c.pagada);
  const tipo = (p.paymentOption as { tipo?: unknown } | null)?.tipo;
  return {
    pedidoId: p.id,
    cuotaProximaId: prox?.id ?? null,
    estado: {
      numero: p.number,
      forma: tipo === "CONTADO" ? "UN_PAGO" : "CUOTAS",
      total: pesosDeBase(p.totalArs),
      cancelado,
      cuotas: cuotas.map(({ posicion, vence, importe, pagada }) => ({ posicion, vence, importe, pagada })),
      proxima: prox ? { posicion: prox.posicion, vence: prox.vence, saldo: prox.saldo, aTransferir: esperas.get(prox.id) ?? null } : null,
    },
  };
}

export type DepsOferta = {
  ahora?: () => Date;
  ofertas?: Readonly<Record<string, OfertaFotolibro>>;
  moduloEncendido?: (workspaceId: string) => Promise<boolean>;
  ctxDelDuenio?: (workspaceId: string) => Promise<CtxPedidos | null>;
  /** El contacto del pedido: el de la galería-cliente o uno buscado/creado por correo o teléfono. */
  cliente?: (workspaceId: string, c: ClienteDeLaOferta) => Promise<string>;
  crear?: (ctx: CtxPedidos, datos: DatosPedidoManual) => Promise<ResultadoAlta>;
  enlace?: (workspaceId: string, pedidoId: string) => Promise<string | null>;
  /** Aviso interno al estudio de un pedido NUEVO. */
  avisarEstudio?: (d: DatosAvisoEstudio) => Promise<unknown>;
  /**
   * Cómo se corre el aviso sin demorar la respuesta al cliente: la acción pasa `after`. Por omisión, se
   * lanza sin esperarlo. Si falla, la confirmación no se entera.
   */
  programar?: (tarea: () => Promise<unknown>) => void;
};

const POR_OMISION: Required<Omit<DepsOferta, "ahora" | "ofertas">> = {
  avisarEstudio: async (d) => {
    const { avisarEstudioPedidoOferta } = await import("./aviso-estudio");
    return avisarEstudioPedidoOferta(d);
  },
  programar: (tarea) => {
    void tarea().catch(() => undefined);
  },
  moduloEncendido: async (workspaceId) => {
    const { isModuleEnabledForWorkspace } = await import("@/lib/modules/gating");
    return isModuleEnabledForWorkspace(workspaceId, ORDERS_MODULE_KEY);
  },
  ctxDelDuenio: async (workspaceId) => {
    const { contextoDelDuenio } = await import("@/lib/pedidos/whatsapp-servidor");
    return contextoDelDuenio(workspaceId, "Galería: fotolibro");
  },
  cliente: async (workspaceId, c) => {
    if (c.clientId) {
      const ya = await prisma.client.findFirst({ where: { id: c.clientId, workspaceId }, select: { id: true } });
      if (ya) return ya.id;
    }
    const { findOrCreateClient } = await import("@/lib/clients/find-or-create");
    const [primero, ...resto] = (c.nombre ?? "").split(/\s+/).filter(Boolean);
    const r = await prisma.$transaction((tx) =>
      findOrCreateClient(tx, { workspaceId, email: c.email, phone: c.telefono, firstName: primero ?? "Cliente de la galería", lastName: resto.join(" ") || null }),
    );
    // La galería queda atada al contacto (sólo si no tenía uno).
    await prisma.fotofficeGaleriaCliente.updateMany({ where: { id: c.galeriaClienteId, workspaceId, clientId: null }, data: { clientId: r.id } });
    return r.id;
  },
  crear: async (ctx, datos) => {
    const { crearPedidoManual } = await import("@/lib/pedidos/pedidos");
    return crearPedidoManual(ctx, datos);
  },
  enlace: async (workspaceId, pedidoId) => {
    const { enlaceDelPedidoDelSistema } = await import("@/lib/pedidos/enlace");
    const r = await enlaceDelPedidoDelSistema(workspaceId, pedidoId);
    return r.ok ? r.url : null;
  },
};

/** Datos para transferir de la organización (los mismos del enlace del pedido); null si no cargó alias ni CBU. */
export async function transferenciaDelEstudio(workspaceId: string): Promise<DatosTransferencia | null> {
  return datosTransferenciaPublicos(await leerAjustesCobro(workspaceId));
}

/** Lo que muestra la página para un pedido que ya existe (lectura; el enlace del pedido se rearma igual). */
export async function vistaDelPedidoOferta(workspaceId: string, galeriaClienteId: string, deps: DepsOferta = {}): Promise<VistaPedidoOferta | null> {
  const ya = await estadoDelPedidoOferta(workspaceId, galeriaClienteId);
  if (!ya) return null;
  const enlace = deps.enlace ?? POR_OMISION.enlace;
  const [transferencia, enlacePedido] = await Promise.all([transferenciaDelEstudio(workspaceId), enlace(workspaceId, ya.pedidoId).catch(() => null)]);
  return { estado: ya.estado, transferencia, enlacePedido };
}

export type ResultadoConfirmar = ({ ok: true; nuevo: boolean; pedidoId: string } & VistaPedidoOferta) | { ok: false; error: string };

/** Lo que vuelve al navegador (sin el id interno del pedido). */
export type ResultadoConfirmarPublico = ({ ok: true; nuevo: boolean } & VistaPedidoOferta) | { ok: false; error: string };

/**
 * «Quiero mi fotolibro». Si el cliente ya tiene el pedido (con cualquier forma de pago), no se crea otro: se
 * devuelve el que está. Si no, se crea con la forma elegida. En los dos casos, la cuota que toca queda
 * esperando la transferencia (una sola espera abierta por cuota: repetir no suma nada).
 */
export async function confirmarFotolibro(workspaceId: string, token: unknown, forma: unknown, deps: DepsOferta = {}): Promise<ResultadoConfirmar> {
  const d = { ...POR_OMISION, ...deps };
  try {
    const oferta = ofertaDelWorkspace(workspaceId, deps.ofertas);
    if (!oferta) return { ok: false, error: MENSAJES_OFERTA.noDisponible };
    const c = await resolverClienteDeOferta(workspaceId, token);
    if (!c) return { ok: false, error: MENSAJES_OFERTA.noDisponible };

    let pedidoId: string;
    let nuevo = false;
    const ya = await estadoDelPedidoOferta(workspaceId, c.galeriaClienteId);
    if (ya) {
      pedidoId = ya.pedidoId;
    } else {
      const hoy = diaEnBuenosAires((deps.ahora ?? (() => new Date()))());
      if (!ofertaVigente(oferta, hoy)) return { ok: false, error: MENSAJES_OFERTA.vencida };
      if (!esFormaDePago(forma)) return { ok: false, error: MENSAJES_OFERTA.forma };
      if (!(await d.moduloEncendido(workspaceId))) return { ok: false, error: MENSAJES_OFERTA.noDisponible };
      const ctx = await d.ctxDelDuenio(workspaceId);
      if (!ctx) return { ok: false, error: MENSAJES_OFERTA.fallo };
      const clientId = await d.cliente(workspaceId, c);
      const p = datosDelPedido(oferta, forma, hoy, await fiestaDelCliente(workspaceId, clientId));
      const alta = await d.crear(ctx, {
        clientId,
        items: p.items,
        descuento: p.descuento,
        opcion: p.opcion,
        plan: p.plan,
        eventLabel: `${oferta.textos.etiquetaPedido} · ${c.galeriaNombre}`.slice(0, 200),
        checklist: null,
        clave: claveDelPedidoOferta(c.galeriaClienteId),
      });
      if (!alta.ok) {
        console.warn("[fotolibro-oferta] no se pudo crear el pedido", { codigo: "ALTA" });
        return { ok: false, error: MENSAJES_OFERTA.fallo };
      }
      pedidoId = alta.pedidoId;
      nuevo = !alta.repetido;
    }

    // La cuota que toca queda esperando la transferencia (si la organización tiene datos para transferir).
    const antes = await estadoDelPedidoOferta(workspaceId, c.galeriaClienteId);
    if (antes?.cuotaProximaId && antes.estado.proxima?.aTransferir === null) {
      await esperarTransferencia({ workspaceId, pedidoId, cuotaId: antes.cuotaProximaId });
    }
    const vista = await vistaDelPedidoOferta(workspaceId, c.galeriaClienteId, { enlace: d.enlace });
    if (!vista) return { ok: false, error: MENSAJES_OFERTA.fallo };
    if (nuevo) {
      const e = vista.estado;
      const aviso: DatosAvisoEstudio = {
        workspaceId,
        pedidoId,
        numero: e.numero,
        galeria: { numero: c.galeriaNumero, nombre: c.galeriaNombre, ownerUserId: c.galeriaOwnerUserId },
        cliente: { nombre: c.nombre, email: c.email, telefono: c.telefono },
        forma: e.forma,
        cuotas: e.cuotas.length,
        total: e.total,
        primeraTransferencia: e.proxima ? (e.proxima.aTransferir ?? e.proxima.saldo) : null,
      };
      try {
        d.programar(() => d.avisarEstudio(aviso));
      } catch {
        console.warn("[fotolibro-oferta] no se pudo programar el aviso al estudio", { codigo: "PROGRAMAR" });
      }
    }
    return { ok: true, nuevo, pedidoId, ...vista };
  } catch (e) {
    console.error("[fotolibro-oferta] falló la confirmación", { codigo: (e as { code?: unknown } | null)?.code ?? "desconocido" });
    return { ok: false, error: MENSAJES_OFERTA.fallo };
  }
}
