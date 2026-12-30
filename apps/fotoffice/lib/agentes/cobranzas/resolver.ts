import "server-only";
import { prisma } from "@repo/db";
import { tomarDesdeElSistema } from "../../bandeja/acciones";
import { enviarAvisoPorWhatsapp } from "../../bandeja/aviso-sistema";
import { leerConexion } from "../../bandeja/conexion";
import { enviarPlantilla, type Plantilla } from "../../bandeja/plantilla-meta";
import { nombreDe } from "../../mi-dia/nombre";
import { pesosParaBase } from "../../pedidos/plan";
import { aCentavos } from "../../pedidos/plan-cuotas";
import { cambiarBotones, tokenAgentes } from "../canal";
import { TEXTO_YA_RESUELTA } from "../catalogo";
import { responsableDe } from "../responsables";
import { AVISO_SIN_TELEFONO, textoParaEnviar } from "./mensaje";
import { contextoDeCobranza, destinoDeCobranzas, mandarCobranza, plantillasAprobadas, type DepsCobranzas } from "./preparar";
import { redactorDeCobranzas } from "./redactor";

/**
 * Aprobar, corregir o descartar un reclamo de cuota (desde los botones de Telegram, una respuesta al
 * mensaje o «Mi día»). Es el ÚNICO lugar desde el que se le manda algo al cliente: al aprobar sale
 * por la Bandeja (texto con la ventana de 24 h abierta, plantilla de Meta fuera de ella) y la
 * conversación queda tomada por quien aprobó (si aprobó Daniel desde Telegram, por la responsable de
 * Cobranzas). Sin WhatsApp no sale nada: se devuelve el texto para copiar. Nunca lanza por un
 * reclamo ya resuelto: lo dice.
 */

/** Como Saludos: después de 5 correcciones, se aprueba o se descarta. */
export const MAX_CORRECCIONES_COBRANZA = 5;
const TIEMPO_DE_CORRECCION_MS = 90_000;

export const TEXTOS_COBRANZA = {
  noExiste: "No encontré ese reclamo.",
  pagada: "Ya está paga, no se mandó nada.",
  cancelado: "El pedido se canceló: no se mandó nada.",
  enviado: "✅ Enviado por WhatsApp desde el número del estudio.",
  enviadoPlantilla: "✅ Enviado por WhatsApp con el texto aprobado por Meta.",
  llamado: "📞 Anotado: ya llamaste.",
  sinTelefono: AVISO_SIN_TELEFONO,
  fallo: "WhatsApp no aceptó el mensaje. Quedó pendiente para reintentar.",
  sinPlantillas: "Pasaron más de 24 horas desde que el cliente escribió y las plantillas todavía no están aprobadas: queda pendiente.",
  sinDatos: "Faltan los datos para transferir en Configuración → Presupuestos.",
  descartado: "❌ Descartado: este paso no se manda.",
  faltaPedido: "Escribí qué querés cambiar.",
  noSeCorrige: "Este reclamo sale con el texto fijo de Meta: no se puede corregir. Aprobalo o descartalo.",
  tope: `Este reclamo ya se corrigió ${MAX_CORRECCIONES_COBRANZA} veces (es el tope). Aprobalo o descartalo.`,
  corregido: "✏️ Listo, ya está la versión nueva.",
  cambio: "El reclamo cambió mientras tanto: revisalo y aprobalo de nuevo.",
} as const;

export type ResultadoResolverCobranza = { ok: boolean; texto: string; copiar?: string };

export type DepsResolverCobranza = DepsCobranzas & {
  /** El chat que escribió (Telegram): ahí va la versión corregida. Si no, al de quien responde por Cobranzas. */
  chat?: { token: string; chatId: string };
  /** Desde «Mi día»: a dónde va la versión corregida (el Telegram de quien corrige; null, sólo «Mi día»). */
  destino?: () => Promise<{ token: string; chatId: string } | null>;
  ahora?: () => Date;
  /** Las pruebas pasan envíos falsos: nunca se llama a WhatsApp ni a Meta de verdad. */
  enviarTexto?: typeof enviarAvisoPorWhatsapp;
  enviarPlantilla?: typeof enviarPlantilla;
};

type Contexto = NonNullable<Awaited<ReturnType<typeof contextoDeCobranza>>>;

const no = (texto: string): ResultadoResolverCobranza => ({ ok: false, texto });
const si = (texto: string): ResultadoResolverCobranza => ({ ok: true, texto });

export async function resolverCobranza(
  id: string,
  accion: "APROBAR" | "CORREGIR" | "DESCARTAR",
  d: { userId: number | null; pedido?: string },
  deps: DepsResolverCobranza = {},
): Promise<ResultadoResolverCobranza> {
  const ahora = (deps.ahora ?? (() => new Date()))();
  if (accion === "DESCARTAR") return descartar(id, d.userId, ahora);
  const ctx = await contextoDeCobranza(id, ahora);
  if (!ctx) return no(TEXTOS_COBRANZA.noExiste);
  if (ctx.fila.estado !== "PENDIENTE") return no(TEXTO_YA_RESUELTA);
  // A un pedido cancelado no se le reclama nada: el reclamo se cierra sin mandar ni redactar.
  if (ctx.cancelado) {
    const r = await prisma.fotofficeCobranza.updateMany({ where: { id, estado: "PENDIENTE" }, data: { estado: "DESCARTADA", resueltaEn: ahora, resueltaPor: d.userId } });
    return r.count === 0 ? no(TEXTO_YA_RESUELTA) : si(TEXTOS_COBRANZA.cancelado);
  }
  return accion === "APROBAR" ? aprobar(ctx, d.userId, deps, ahora) : corregir(ctx, d.pedido ?? "", deps);
}

async function descartar(id: string, userId: number | null, ahora: Date): Promise<ResultadoResolverCobranza> {
  const f = await prisma.fotofficeCobranza.findUnique({ where: { id }, select: { estado: true } });
  if (!f) return no(TEXTOS_COBRANZA.noExiste);
  const r = await prisma.fotofficeCobranza.updateMany({ where: { id, estado: "PENDIENTE" }, data: { estado: "DESCARTADA", resueltaEn: ahora, resueltaPor: userId } });
  return r.count === 0 ? no(TEXTO_YA_RESUELTA) : si(TEXTOS_COBRANZA.descartado);
}

/** Si la fila no se pudo tocar: o la resolvió otra persona, o cambió (una corrección) mientras tanto. */
async function cambioOResuelta(id: string): Promise<ResultadoResolverCobranza> {
  const f = await prisma.fotofficeCobranza.findUnique({ where: { id }, select: { estado: true } });
  return no(f?.estado === "PENDIENTE" ? TEXTOS_COBRANZA.cambio : TEXTO_YA_RESUELTA);
}

async function aprobar(leido: Contexto, userId: number | null, deps: DepsResolverCobranza, ahora: Date): Promise<ResultadoResolverCobranza> {
  let ctx = leido;
  const { id, workspaceId } = ctx.fila;

  // 1. Se pide lo que se debe hoy: si ya se pagó todo, no sale nada; si hubo un pago parcial, el saldo nuevo.
  if (ctx.saldoArs <= 0) {
    const r = await prisma.fotofficeCobranza.updateMany({ where: { id, estado: "PENDIENTE" }, data: { estado: "PAGADA", resueltaEn: ahora } });
    return r.count === 0 ? cambioOResuelta(id) : si(TEXTOS_COBRANZA.pagada);
  }
  if (aCentavos(ctx.saldoArs) !== aCentavos(ctx.fila.montoArs)) {
    const r = await prisma.fotofficeCobranza.updateMany({
      where: { id, estado: "PENDIENTE", correcciones: ctx.fila.correcciones },
      data: { montoArs: pesosParaBase(ctx.saldoArs) },
    });
    if (r.count === 0) return cambioOResuelta(id);
    const releido = await contextoDeCobranza(id, ahora);
    if (!releido) return no(TEXTOS_COBRANZA.noExiste);
    if (releido.fila.estado !== "PENDIENTE") return no(TEXTO_YA_RESUELTA);
    ctx = releido;
  }
  const { fila, waId, ventanaAbierta, transferencia, plantilla } = ctx;

  // 2. Se marca ENVIADA ANTES de mandar (con la versión leída): dos aprobaciones a la vez no mandan dos mensajes.
  const marcar = async (): Promise<boolean> =>
    (await prisma.fotofficeCobranza.updateMany({
      where: { id, estado: "PENDIENTE", correcciones: fila.correcciones },
      data: { estado: "ENVIADA", via: null, error: null, resueltaEn: ahora, resueltaPor: userId },
    })).count > 0;
  /** El envío no salió: vuelve a PENDIENTE (con el código del error, si hubo). */
  const devolver = (error: string | null) =>
    prisma.fotofficeCobranza.updateMany({ where: { id, estado: "ENVIADA" }, data: { estado: "PENDIENTE", error, via: null, resueltaEn: null, resueltaPor: null } });

  // 3. El llamado: sólo se anota.
  if (fila.paso === 3) return (await marcar()) ? si(TEXTOS_COBRANZA.llamado) : cambioOResuelta(id);

  if (!transferencia.alias && !transferencia.cbuCvu) return no(TEXTOS_COBRANZA.sinDatos);
  const conTexto = ventanaAbierta && fila.texto !== "";
  const conPlantillas = deps.plantillasAprobadas ?? plantillasAprobadas();
  if (waId && !conTexto && !conPlantillas) return no(TEXTOS_COBRANZA.sinPlantillas);
  if (!(await marcar())) return cambioOResuelta(id);

  // 4. Sin WhatsApp: el mensaje para copiar y mandar por otro lado (nunca la plantilla de Meta).
  if (!waId) return { ok: true, texto: TEXTOS_COBRANZA.sinTelefono, copiar: textoParaEnviar(fila.texto, fila.montoArs, transferencia) };

  // 5. Con la ventana abierta, el texto por la Bandeja.
  if (conTexto) {
    const salida = await (deps.enviarTexto ?? enviarAvisoPorWhatsapp)(workspaceId, waId, textoParaEnviar(fila.texto, fila.montoArs, transferencia), { autor: "Cobranzas" });
    if (salida === "ENVIADO") {
      await anotarVia(id, "TEXTO");
      await tomarElChat(workspaceId, waId, userId);
      return si(TEXTOS_COBRANZA.enviado);
    }
    if (salida !== "VENTANA_CERRADA") {
      await devolver(salida);
      return no(TEXTOS_COBRANZA.fallo);
    }
    // La ventana se cerró entre la propuesta y la aprobación: sale con la plantilla, si se puede.
    if (!conPlantillas) {
      await devolver(null);
      return no(TEXTOS_COBRANZA.sinPlantillas);
    }
  }

  // 6. Fuera de la ventana, la plantilla de Meta.
  const r = await mandarPlantilla(workspaceId, waId, plantilla!, deps, ahora);
  if (!r.ok) {
    await devolver(r.codigo);
    return no(TEXTOS_COBRANZA.fallo);
  }
  await anotarVia(id, "PLANTILLA");
  await tomarElChat(workspaceId, waId, userId);
  return si(TEXTOS_COBRANZA.enviadoPlantilla);
}

/** Por dónde salió. El mensaje ya llegó (y la fila ya está ENVIADA): si esto falla, el envío igual cuenta. */
async function anotarVia(id: string, via: "TEXTO" | "PLANTILLA"): Promise<void> {
  try {
    await prisma.fotofficeCobranza.update({ where: { id }, data: { via } });
  } catch (e) {
    console.error("[cobranzas] se mandó pero no se pudo anotar por dónde", { via, error: e instanceof Error ? e.name : "?" });
  }
}

/**
 * La plantilla, y el mensaje en el chat de la Bandeja (si hay) como en el aviso de pedido listo.
 * Sólo cuenta si salió de verdad: en modo simulado no llegó nada. Nunca lanza. Lo que pase al
 * guardarla en el chat no cambia el resultado: si Meta la aceptó, salió (reintentar la mandaría dos veces).
 */
async function mandarPlantilla(
  workspaceId: string,
  waId: string,
  plantilla: Plantilla,
  deps: DepsResolverCobranza,
  ahora: Date,
): Promise<{ ok: true } | { ok: false; codigo: string }> {
  let r: Awaited<ReturnType<typeof enviarPlantilla>>;
  try {
    const conexion = await leerConexion(workspaceId);
    r = await (deps.enviarPlantilla ?? enviarPlantilla)(conexion, waId, plantilla);
  } catch (e) {
    console.error("[cobranzas] falló la plantilla", { error: e instanceof Error ? e.name : "?" });
    return { ok: false, codigo: "INTERNO" };
  }
  await guardarPlantillaEnElChat(workspaceId, waId, plantilla, r, ahora);
  if (!r.ok) {
    console.warn("[cobranzas] la plantilla no salió", { codigo: r.codigo });
    return { ok: false, codigo: r.codigo };
  }
  return r.simulado ? { ok: false, codigo: "SIMULADO" } : { ok: true };
}

/** El mensaje de la plantilla en el chat de la Bandeja, si hay chat. Nunca lanza. */
async function guardarPlantillaEnElChat(
  workspaceId: string,
  waId: string,
  plantilla: Plantilla,
  r: Awaited<ReturnType<typeof enviarPlantilla>>,
  ahora: Date,
): Promise<void> {
  try {
    const chat = await prisma.fotofficeWaChat.findFirst({ where: { workspaceId, canal: "WHATSAPP", waId }, select: { id: true } });
    if (!chat) return;
    await prisma.fotofficeWaMensaje.create({
      data: {
        workspaceId, chatId: chat.id, direccion: "SALIENTE", autor: "BOT", autorLabel: "Cobranzas", tipo: "PLANTILLA",
        texto: `Plantilla «${plantilla.nombre}» (${plantilla.cuerpo.join(" · ")})`, estadoEnvio: r.ok ? (r.simulado ? "SIMULADO" : "ENVIADO") : "FALLO",
        waMessageId: r.ok && !r.simulado ? r.waMessageId : null, errorCodigo: r.ok ? null : r.codigo, createdAt: ahora,
      },
    });
  } catch (e) {
    console.error("[cobranzas] no se pudo guardar la plantilla en el chat", { error: e instanceof Error ? e.name : "?" });
  }
}

/**
 * Después de un envío que salió: si hay chat, queda de quien aprobó (con el bot en pausa). Si aprobó
 * Daniel desde Telegram (sin usuario), queda de la responsable de Cobranzas y la nota dice «Daniel»;
 * sin responsable, sólo la nota. Si falla, el envío igual cuenta.
 */
async function tomarElChat(workspaceId: string, waId: string, userId: number | null): Promise<void> {
  try {
    const chat = await prisma.fotofficeWaChat.findFirst({ where: { workspaceId, canal: "WHATSAPP", waId }, select: { id: true } });
    if (!chat) return;
    const enviadoPor = userId === null ? "Daniel" : await nombreDe(workspaceId, userId);
    const queda = userId ?? (await responsableDe(workspaceId, "COBRANZAS")).userId;
    const quien = queda === null ? null : { userId: queda, nombre: queda === userId ? enviadoPor : await nombreDe(workspaceId, queda) };
    await tomarDesdeElSistema(workspaceId, chat.id, quien, enviadoPor);
  } catch {
    console.error("[cobranzas] no se pudo tomar el chat después del envío");
  }
}

async function corregir(ctx: Contexto, pedidoCrudo: string, deps: DepsResolverCobranza): Promise<ResultadoResolverCobranza> {
  const { fila, entrada } = ctx;
  // Fuera de la ventana (o sin texto) sale la plantilla, que tiene el texto fijo de Meta. Sin
  // WhatsApp el texto se copia: se corrige como con la ventana abierta.
  if (!entrada || fila.texto === "" || (!ctx.ventanaAbierta && ctx.waId !== null)) return no(TEXTOS_COBRANZA.noSeCorrige);
  if (fila.correcciones >= MAX_CORRECCIONES_COBRANZA) return no(TEXTOS_COBRANZA.tope);
  const pedido = pedidoCrudo.trim().slice(0, 1000);
  if (!pedido) return no(TEXTOS_COBRANZA.faltaPedido);

  const redactar = deps.redactar ?? redactorDeCobranzas(deps.claude);
  const r = await redactar({ ...entrada, anterior: { texto: fila.texto, pedido } }, (deps.claude?.ahora ?? Date.now)() + TIEMPO_DE_CORRECCION_MS);
  if (!r.ok) return no(`No pude reescribir el reclamo (${r.motivo}). Probá de nuevo en un rato.`);

  const correcciones = fila.correcciones + 1;
  const u = await prisma.fotofficeCobranza.updateMany({
    where: { id: fila.id, estado: "PENDIENTE", correcciones: fila.correcciones },
    data: { texto: r.texto, correcciones, correccionesPedidas: [...fila.correccionesPedidas, pedido] },
  });
  if (u.count === 0) return cambioOResuelta(fila.id);

  await sacarBotonesViejos(fila.workspaceId, fila.id, deps);
  const destino = deps.chat ?? (deps.destino ? await deps.destino() : await destinoDeCobranzas(fila.workspaceId));
  const datos = { ...ctx.datos, contenido: textoParaEnviar(r.texto, fila.montoArs, ctx.transferencia), version: correcciones };
  await mandarCobranza({ ...fila, texto: r.texto, correcciones }, datos, destino, deps.telegram);
  return si(TEXTOS_COBRANZA.corregido);
}

/** A las versiones anteriores ya mandadas se les sacan los botones. Si falla, la corrección queda. */
async function sacarBotonesViejos(workspaceId: string, id: string, deps: DepsResolverCobranza): Promise<void> {
  try {
    const token = deps.chat?.token ?? tokenAgentes();
    if (!token) return;
    const mensajes = await prisma.fotofficeAgenteMensaje.findMany({
      where: { workspaceId, agente: "COBRANZAS", refId: id },
      select: { chatId: true, messageId: true },
    });
    for (const m of mensajes) await cambiarBotones(token, m.chatId, String(m.messageId), null, deps.telegram);
  } catch {
    console.error("[cobranzas] no se pudieron sacar los botones de la versión anterior");
  }
}
