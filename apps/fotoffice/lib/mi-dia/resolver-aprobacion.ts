import "server-only";
import { prisma } from "@repo/db";
import { tokenAgentes, cambiarBotones } from "../agentes/canal";
import { TEXTO_YA_RESUELTA, type Agente } from "../agentes/catalogo";
import { espacioDeLosAgentes } from "../agentes/espacio";
import { corregirPropuestaPorId, descartarPropuesta, publicarPropuesta } from "../agentes/periodista/flujo";
import { refHilo, refModelo } from "../agentes/vendedor/botones";
import { corregirVendedorPorId, procesarBotonVendedor } from "../agentes/vendedor/modelos";
import type { ResolverSaludo } from "../agentes/webhook-agentes";
import type { DepsTelegramApi } from "../telegram/api";
import { aprobacionesDe, type QuienAprueba } from "./aprobaciones";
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
  accion: "APROBAR" | "CORREGIR" | "DESCARTAR";
  pedido?: string;
};

export type ResultadoAprobacion = { ok: boolean; texto: string; abrir?: string };

export type DepsResolver = {
  publicar?: typeof publicarPropuesta;
  descartar?: typeof descartarPropuesta;
  corregirNota?: typeof corregirPropuestaPorId;
  botonVendedor?: typeof procesarBotonVendedor;
  corregirVendedor?: typeof corregirVendedorPorId;
  /** El agente de Saludos (llega en una tarea posterior: se inyecta). */
  saludo?: ResolverSaludo;
  telegram?: DepsTelegramApi;
};

const NO_ES_TUYO = "Esto ya no está a tu cargo.";
const FALTA_PEDIDO = "Escribí qué querés cambiar.";
const SIN_SALUDOS = "Todavía no disponible.";

/** Si lo que se quiere resolver ya se resolvió (por Telegram, por otra persona o en otra pestaña). */
async function yaEstabaResuelta(workspaceId: string, tipo: ItemAprobacion["tipo"], id: string): Promise<boolean> {
  if (tipo === "SALUDO") {
    const s = await prisma.fotofficeSaludo.findFirst({ where: { id, workspaceId }, select: { estado: true } });
    return s !== null && s.estado !== "PENDIENTE";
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
  return tipo === "MODELO" ? refModelo(id) : tipo === "RESPUESTA" ? refHilo(id) : id;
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

async function ejecutar(userId: number, p: PedidoAprobacion, pedido: string, deps: DepsResolver): Promise<ResultadoAprobacion> {
  const { id, accion } = p;
  switch (p.tipo) {
    case "NOTA":
      if (accion === "CORREGIR") return (deps.corregirNota ?? corregirPropuestaPorId)(id, pedido);
      return accion === "APROBAR" ? (deps.publicar ?? publicarPropuesta)(id) : (deps.descartar ?? descartarPropuesta)(id);
    case "MODELO":
    case "RESPUESTA": {
      const esModelo = p.tipo === "MODELO";
      if (accion === "CORREGIR") return (deps.corregirVendedor ?? corregirVendedorPorId)(esModelo ? "MODELO" : "HILO", id, pedido);
      // En una respuesta, aprobar es «Enviar» y descartar es «Lo contesto yo».
      const boton = accion === "APROBAR" ? (esModelo ? "APROBAR" : "ENVIAR") : esModelo ? "DESCARTAR" : "YO";
      return (deps.botonVendedor ?? procesarBotonVendedor)({ accion: boton, id });
    }
    case "SALUDO":
      if (!deps.saludo) return { ok: false, texto: SIN_SALUDOS };
      return deps.saludo(id, accion, { userId, pedido: accion === "CORREGIR" ? pedido : undefined });
  }
}

export async function resolverAprobacion(
  ctx: QuienAprueba,
  p: PedidoAprobacion,
  ahora: Date,
  deps: DepsResolver = {},
): Promise<ResultadoAprobacion> {
  const pendientes = await aprobacionesDe(ctx, ahora);
  if (!pendientes.some((i) => i.agente === p.agente && i.tipo === p.tipo && i.id === p.id)) {
    const resuelta = await yaEstabaResuelta(ctx.workspaceId, p.tipo, p.id);
    return { ok: false, texto: resuelta ? TEXTO_YA_RESUELTA : NO_ES_TUYO };
  }
  const pedido = p.pedido?.trim() ?? "";
  if (p.accion === "CORREGIR" && !pedido) return { ok: false, texto: FALTA_PEDIDO };

  const r = await ejecutar(ctx.userId, p, pedido, deps);
  // Al corregir, los botones viejos los saca la corrección, que además manda la versión nueva.
  if (r.ok && p.accion !== "CORREGIR") await sacarBotones(ctx.workspaceId, p, deps.telegram ?? {});
  return r;
}
