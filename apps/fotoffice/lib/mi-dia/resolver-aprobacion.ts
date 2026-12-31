import "server-only";
import { prisma } from "@repo/db";
import { cambiarBotones, chatDePersona, tokenAgentes } from "../agentes/canal";
import { TEXTO_YA_RESUELTA, type Agente } from "../agentes/catalogo";
import { resolverCobranza } from "../agentes/cobranzas/resolver";
import { espacioDeLosAgentes } from "../agentes/espacio";
import { corregirPropuestaPorId, descartarPropuesta, publicarPropuesta } from "../agentes/periodista/flujo";
import { resolverSaludo } from "../agentes/saludos/resolver";
import { resolverSeguimiento } from "../agentes/seguimiento/resolver";
import { ESTADOS_COMPRA_ABIERTOS, refCompra } from "../agentes/stock/mensaje";
import { resolverCompra } from "../agentes/stock/resolver";
import { refHilo, refModelo } from "../agentes/vendedor/botones";
import { corregirVendedorPorId, procesarBotonVendedor } from "../agentes/vendedor/modelos";
import type { ResolverCobranza, ResolverSaludo } from "../agentes/webhook-agentes";
import type { DepsTelegramApi } from "../telegram/api";
import { aprobacionesDe, type QuienAprueba } from "./aprobaciones";
import { nombreDe } from "./nombre";
import type { ItemAprobacion } from "./vista";

/**
 * Aprobar, corregir o descartar desde «Mi día» lo que preparó un agente. Primero se comprueba que
 * le toque a la persona y que siga pendiente; recién ahí se llama a la misma función que usan los
 * botones de Telegram, y al mensaje de Telegram se le sacan los botones.
 */

export type PedidoAprobacion = {
  agente: Agente;
  tipo: ItemAprobacion["tipo"];
  id: string;
  /** `POSPONER` y `PERDIDA` sólo existen para Seguimiento (paso 3). */
  accion: "APROBAR" | "CORREGIR" | "DESCARTAR" | "POSPONER" | "PERDIDA";
  pedido?: string;
  /** El motivo de pérdida elegido (`PERDIDA`). */
  motivoId?: string;
};

/** `copiar`: el mensaje para mandar por otro lado (un reclamo de cuota a alguien sin WhatsApp). */
export type ResultadoAprobacion = { ok: boolean; texto: string; abrir?: string; copiar?: string };

export type DepsResolver = {
  publicar?: typeof publicarPropuesta;
  descartar?: typeof descartarPropuesta;
  corregirNota?: typeof corregirPropuestaPorId;
  botonVendedor?: typeof procesarBotonVendedor;
  corregirVendedor?: typeof corregirVendedorPorId;
  /** El agente de Saludos (por omisión, `resolverSaludo`). */
  saludo?: ResolverSaludo;
  /** El agente de Cobranzas (por omisión, `resolverCobranza`). */
  cobranza?: ResolverCobranza;
  /** El agente de Seguimiento de consultas (por omisión, `resolverSeguimiento`). */
  seguimiento?: typeof resolverSeguimiento;
  /** La propuesta de compra del agente de Stock (por omisión, `resolverCompra`). */
  compra?: typeof resolverCompra;
  telegram?: DepsTelegramApi;
};

const NO_ES_TUYO = "Esto ya no está a tu cargo.";
const NO_VALIDO = "Los datos no son válidos.";
const FALTA_PEDIDO = "Escribí qué querés cambiar.";

/** Si lo que se quiere resolver ya se resolvió (por Telegram, por otra persona o en otra pestaña). */
async function yaEstabaResuelta(workspaceId: string, tipo: ItemAprobacion["tipo"], id: string): Promise<boolean> {
  if (tipo === "SALUDO") {
    const s = await prisma.fotofficeSaludo.findFirst({ where: { id, workspaceId }, select: { estado: true } });
    return s !== null && s.estado !== "PENDIENTE";
  }
  if (tipo === "COBRANZA") {
    const c = await prisma.fotofficeCobranza.findFirst({ where: { id, workspaceId }, select: { estado: true } });
    return c !== null && c.estado !== "PENDIENTE";
  }
  if (tipo === "SEGUIMIENTO") {
    const s = await prisma.fotofficeSeguimiento.findFirst({ where: { id, workspaceId }, select: { estado: true } });
    return s !== null && s.estado !== "PENDIENTE";
  }
  if (tipo === "COMPRA") {
    const c = await prisma.fotofficePropuestaCompra.findFirst({ where: { id, workspaceId }, select: { estado: true } });
    return c !== null && !(ESTADOS_COMPRA_ABIERTOS as readonly string[]).includes(c.estado);
  }
  // El Periodista y el Vendedor sólo existen en el espacio de los agentes.
  if (workspaceId !== espacioDeLosAgentes()) return false;
  if (tipo === "NOTA") {
    const p = await prisma.fotofficeAgentePropuesta.findFirst({ where: { id, agente: "PERIODISTA", workspaceId }, select: { estado: true } });
    return p?.estado === "PUBLICADA" || p?.estado === "DESCARTADA";
  }
  if (tipo === "MODELO") {
    const m = await prisma.dnxVendedorModelo.findFirst({ where: { id }, select: { estado: true } });
    return m !== null && m.estado !== "PROPUESTO";
  }
  const h = await prisma.dnxVendedorHilo.findFirst({ where: { id }, select: { estado: true } });
  return h !== null && h.estado !== "ESPERA_DANIEL";
}

function refDelMensaje(tipo: ItemAprobacion["tipo"], id: string): string {
  return tipo === "MODELO" ? refModelo(id) : tipo === "RESPUESTA" ? refHilo(id) : tipo === "COMPRA" ? refCompra(id) : id;
}

/** Les saca los botones a los mensajes de Telegram anotados. Si falla, lo resuelto queda resuelto. */
async function sacarBotones(workspaceId: string, p: PedidoAprobacion, telegram: DepsTelegramApi): Promise<void> {
  try {
    const token = tokenAgentes();
    if (!token) return;
    const mensajes = await prisma.fotofficeAgenteMensaje.findMany({
      where: { workspaceId, agente: p.agente, refId: refDelMensaje(p.tipo, p.id) },
      select: { chatId: true, messageId: true },
    });
    for (const m of mensajes) await cambiarBotones(token, m.chatId, String(m.messageId), null, telegram);
  } catch (e) {
    console.error("[mi-dia] no se pudieron sacar los botones de Telegram", e);
  }
}

async function ejecutar(ctx: QuienAprueba, p: PedidoAprobacion, pedido: string, deps: DepsResolver): Promise<ResultadoAprobacion> {
  const { id } = p;
  const { workspaceId, userId } = ctx;
  // La versión corregida vuelve a quien corrige (su Telegram, o sólo «Mi día»), no a la responsable:
  // quien corrige puede ser el respaldo, con lo vencido o lo que no tiene responsable.
  const destino = () => chatDePersona(workspaceId, userId);
  if (p.tipo === "SEGUIMIENTO") {
    const chat = p.accion === "CORREGIR" ? await destino() : null;
    return (deps.seguimiento ?? resolverSeguimiento)(
      id,
      p.accion,
      { userId, pedido: p.accion === "CORREGIR" ? pedido : undefined, motivoId: p.motivoId },
      chat ? { chat } : {},
    );
  }
  // Los demás agentes no tienen «posponer» ni «perdida» (`resolverAprobacion` ya lo rechazó).
  const accion = p.accion as "APROBAR" | "CORREGIR" | "DESCARTAR";
  switch (p.tipo) {
    case "NOTA":
      if (accion === "CORREGIR") return (deps.corregirNota ?? corregirPropuestaPorId)(id, pedido, { destino });
      return accion === "APROBAR" ? (deps.publicar ?? publicarPropuesta)(id) : (deps.descartar ?? descartarPropuesta)(id);
    case "MODELO":
    case "RESPUESTA": {
      const esModelo = p.tipo === "MODELO";
      if (accion === "CORREGIR") return (deps.corregirVendedor ?? corregirVendedorPorId)(esModelo ? "MODELO" : "HILO", id, pedido, { destino });
      if (esModelo && accion === "APROBAR") {
        return (deps.botonVendedor ?? procesarBotonVendedor)({ accion: "APROBAR", id, aprobadoPor: await nombreDe(workspaceId, userId) });
      }
      // En una respuesta, aprobar es «Enviar» y descartar es «Lo contesto yo».
      const boton = accion === "APROBAR" ? "ENVIAR" : esModelo ? "DESCARTAR" : "YO";
      return (deps.botonVendedor ?? procesarBotonVendedor)({ accion: boton, id });
    }
    case "SALUDO":
      if (accion === "CORREGIR") return (deps.saludo ?? resolverSaludo)(id, accion, { userId, pedido }, { destino });
      return (deps.saludo ?? resolverSaludo)(id, accion, { userId, pedido: undefined });
    case "COBRANZA":
      if (accion === "CORREGIR") return (deps.cobranza ?? resolverCobranza)(id, accion, { userId, pedido }, { destino });
      return (deps.cobranza ?? resolverCobranza)(id, accion, { userId, pedido: undefined });
    case "COMPRA":
      // Quién la ve ya lo decidió `aprobacionesDe` (la de Daniel, sólo el dueño y los administradores);
      // aprobar y corregir desde `PENDIENTE_SABI` los rechaza `resolverCompra`.
      // `esAdmin`: si descarta la responsable de Stock (no Daniel), a Daniel le llega el aviso.
      return (deps.compra ?? resolverCompra)(
        id,
        accion,
        { userId, workspaceId, esAdmin: ctx.esAdmin === true, ...(accion === "CORREGIR" ? { nota: pedido } : {}) },
        { telegram: deps.telegram },
      );
  }
}

export async function resolverAprobacion(
  ctx: QuienAprueba,
  p: PedidoAprobacion,
  ahora: Date,
  deps: DepsResolver = {},
): Promise<ResultadoAprobacion> {
  if (p.tipo !== "SEGUIMIENTO" && (p.accion === "POSPONER" || p.accion === "PERDIDA")) return { ok: false, texto: NO_VALIDO };
  const pendientes = await aprobacionesDe(ctx, ahora);
  const item = pendientes.find((i) => i.agente === p.agente && i.tipo === p.tipo && i.id === p.id);
  if (!item) {
    const resuelta = await yaEstabaResuelta(ctx.workspaceId, p.tipo, p.id);
    return { ok: false, texto: resuelta ? TEXTO_YA_RESUELTA : NO_ES_TUYO };
  }
  // La compra aprobada sigue a la vista para marcar lo pedido, pero ya no se aprueba ni se descarta.
  if (item.compra?.estado === "APROBADA") return { ok: false, texto: TEXTO_YA_RESUELTA };
  const pedido = p.pedido?.trim() ?? "";
  if (p.accion === "CORREGIR" && !pedido) return { ok: false, texto: FALTA_PEDIDO };

  const r = await ejecutar(ctx, p, pedido, deps);
  // Al corregir, los botones viejos los saca la corrección, que además manda la versión nueva. La
  // compra los saca sola, en cualquier caso.
  if (r.ok && p.accion !== "CORREGIR" && p.tipo !== "COMPRA") await sacarBotones(ctx.workspaceId, p, deps.telegram ?? {});
  return r;
}
