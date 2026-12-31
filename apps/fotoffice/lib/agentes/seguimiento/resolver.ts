import "server-only";
import { prisma } from "@repo/db";
import { normalizarRol } from "../../access/roles";
import { apagarPlazoAlEnviar, escribirSistema, pausarDesdeElSistema } from "../../bandeja/acciones";
import { enviarAvisoPorWhatsapp } from "../../bandeja/aviso-sistema";
import { leerConexion } from "../../bandeja/conexion";
import { enviarPlantilla, type Plantilla } from "../../bandeja/plantilla-meta";
import { contextoDeSistema } from "../../circuitos/acceso";
import { ESTADOS_CAPTACION, SALIDAS } from "../../circuitos/constantes";
import { engancharConsultas } from "../../circuitos/eventos";
import { cerrar } from "../../circuitos/recorridos";
import { puedeSerDuena } from "../../consultas/duena";
import { estaVencida } from "../../mi-dia/aprobaciones-puro";
import { nombreDe } from "../../mi-dia/nombre";
import { leerAjustes } from "../../presupuestos/ajustes";
import { esEstadoPresupuesto } from "../../presupuestos/constantes";
import { puedePasar, textoDeFecha, vencimientoDesde } from "../../presupuestos/estados";
import { enviarCorreoDeSeguimiento } from "../../presupuestos/seguimiento";
import { chatDePersona, responsableVigente, sacarBotonesAnotados } from "../canal";
import { TEXTO_YA_RESUELTA } from "../catalogo";
import { listaDeTextos } from "../saludos/preparar";
import { textoParaEnviar } from "./mensaje";
import { contextoDeSeguimiento, mandarSeguimiento, plantilla2Aprobada, quienTieneLaConsulta, type DepsAgenteSeguimiento } from "./preparar";
import { redactorDeSeguimiento } from "./redactor";

/**
 * Lo que pasa cuando la dueña aprieta un botón de un seguimiento (Telegram, una respuesta al mensaje o
 * «Mi día»): aprobar, corregir, descartar, posponer o marcar perdida. Es el ÚNICO lugar desde el que
 * el agente le manda algo al cliente: al aprobar sale por la Bandeja (texto con la ventana de 24 h
 * abierta, plantilla de Meta fuera de ella), por correo si no tiene WhatsApp o, sin los dos, lo manda
 * la dueña a mano y aprobar sólo lo anota. Si el presupuesto venció, primero se renueva. Nunca lanza por una
 * propuesta ya resuelta: lo dice. Una consulta sin dueña la resuelve la responsable del agente; si
 * mientras tanto alguien la tomó, la propuesta ya no vale (no sale nada).
 */

export const MAX_CORRECCIONES_SEGUIMIENTO = 5;
const TIEMPO_DE_CORRECCION_MS = 90_000;

export const TEXTOS_SEGUIMIENTO = {
  noExiste: "No encontré ese seguimiento.",
  noEsTuya: "Este seguimiento ahora es de otra persona.",
  /** `<nombre>` lo reemplaza el resolver con el nombre del cliente. */
  yaContesto: "Ya no hace falta: <nombre> ya contestó.",
  yaNoAbierta: "Ya no hace falta: la consulta ya no está abierta.",
  enviado: "✅ Enviado por WhatsApp desde el número del estudio.",
  enviadoPlantilla: "✅ Enviado por WhatsApp con el texto aprobado por Meta.",
  renovadoYEnviado: "🔁 Renovado 15 días y enviado.",
  porCorreo: "✉️ No tiene WhatsApp: salió por correo.",
  anotadoAMano: "✅ Listo, quedó anotado como enviado a mano.",
  fallo: "WhatsApp no aceptó el mensaje. Quedó pendiente para reintentar.",
  sinPlantilla2:
    "Pasaron más de 24 horas desde que el cliente escribió y la plantilla del segundo seguimiento todavía no está aprobada: queda pendiente.",
  descartado: "❌ Descartado: este paso no se manda.",
  pospuesto: "🗓 Listo: te lo vuelvo a preguntar en 7 días.",
  perdida: "Marcada como perdida.",
  faltaMotivo: "Elegí el motivo de la pérdida.",
  faltaPedido: "Escribí qué querés cambiar.",
  noSeCorrige: "Este seguimiento sale con el texto fijo de Meta: no se puede corregir. Aprobalo o descartalo.",
  tope: `Este seguimiento ya se corrigió ${MAX_CORRECCIONES_SEGUIMIENTO} veces (es el tope). Aprobalo o descartalo.`,
  corregido: "✏️ Listo, ya está la versión nueva.",
  // Fuera de la lista del plan: casos que el plan no nombra.
  falloCorreo: "El correo no salió. Quedó pendiente para reintentar.",
  cambio: "El seguimiento cambió mientras tanto: revisalo y aprobalo de nuevo.",
  soloPaso3: "Esto sólo se puede hacer cuando se pregunta si la damos por perdida.",
  pasoSinEnvio: "Este paso no manda nada: elegí «Seguir 7 días más», marcala como perdida o descartala.",
  noSeCerro: "No pude cerrar la consulta. Probá de nuevo o cerrala desde Consultas.",
  correoApagado: "El correo automático está apagado: copiá el mensaje y mandalo por otro lado.",
  /** Se suma a la respuesta cuando no sale solo y el presupuesto se renovó. */
  quedoRenovado: "El presupuesto quedó renovado 15 días.",
  /** Consulta sin dueña que alguien tomó antes de resolver la propuesta. */
  yaTomada: "Ya no hace falta: alguien del equipo ya tomó la consulta. Desde mañana los seguimientos le llegan a ella.",
  /** La nota del chat al mandar el seguimiento de una consulta sin dueña (el bot no se pausa). */
  notaSinDuena: (enviadoPor: string) => `Seguimiento enviado por ${enviadoPor} (consulta sin dueña: sigue disponible para tomar)`,
} as const;

export type AccionSeguimiento = "APROBAR" | "CORREGIR" | "DESCARTAR" | "POSPONER" | "PERDIDA";
export type ResultadoResolverSeguimiento = { ok: boolean; texto: string; copiar?: string };

export type DepsResolverSeguimiento = DepsAgenteSeguimiento & {
  /** El chat que escribió (Telegram): ahí va la versión corregida. Si no, al Telegram de la dueña. */
  chat?: { token: string; chatId: string };
  ahora?: () => Date;
  /** Las pruebas pasan envíos falsos: nunca se llama a WhatsApp, a Meta ni al correo de verdad. */
  enviarTexto?: typeof enviarAvisoPorWhatsapp;
  enviarPlantilla?: typeof enviarPlantilla;
  enviarCorreo?: typeof enviarCorreoDeSeguimiento;
  /** Por omisión, `engancharConsultas` (le crea el recorrido a la consulta que no lo tiene). */
  enganchar?: (workspaceId: string) => Promise<unknown>;
};

type Contexto = NonNullable<Awaited<ReturnType<typeof contextoDeSeguimiento>>>;
type Via = "TEXTO" | "PLANTILLA" | "CORREO" | "COPIA";

const no = (texto: string): ResultadoResolverSeguimiento => ({ ok: false, texto });
const si = (texto: string): ResultadoResolverSeguimiento => ({ ok: true, texto });

export async function resolverSeguimiento(
  id: string,
  accion: AccionSeguimiento,
  d: { userId: number | null; pedido?: string; motivoId?: string },
  deps: DepsResolverSeguimiento = {},
): Promise<ResultadoResolverSeguimiento> {
  const ahora = (deps.ahora ?? (() => new Date()))();
  const f = await prisma.fotofficeSeguimiento.findUnique({
    where: { id },
    select: { workspaceId: true, consultaLeadId: true, duenaUserId: true, paso: true, estado: true, venceEn: true },
  });
  if (!f) return no(TEXTOS_SEGUIMIENTO.noExiste);
  if (f.estado !== "PENDIENTE") return no(TEXTO_YA_RESUELTA);
  const quien = await quienTieneLaConsulta(f.workspaceId, f.consultaLeadId, f.duenaUserId);
  const deLaResponsable = quien.sinDuena || quien.tomada;
  if (!(await puedeResolver(f.workspaceId, f.duenaUserId, d.userId, estaVencida(f.venceEn, ahora), deLaResponsable))) return no(TEXTOS_SEGUIMIENTO.noEsTuya);
  // Alguien la tomó mientras tanto: esta propuesta ya no vale (la dueña nueva recibe las suyas).
  if (quien.tomada) return yaTomada(id, ahora);
  const resuelta = { resueltaEn: ahora, resueltaPor: d.userId };

  switch (accion) {
    case "DESCARTAR":
      return descartar(id, f.workspaceId, f.duenaUserId, resuelta, ahora);
    case "POSPONER":
      if (f.paso !== 3) return no(TEXTOS_SEGUIMIENTO.soloPaso3);
      return cerrarFila(id, "POSPUESTA", resuelta, TEXTOS_SEGUIMIENTO.pospuesto);
    case "PERDIDA":
      if (f.paso !== 3) return no(TEXTOS_SEGUIMIENTO.soloPaso3);
      return marcarPerdida(id, f.workspaceId, d, resuelta, deps);
    case "CORREGIR":
    case "APROBAR": {
      const ctx = await contextoDeSeguimiento(id, ahora);
      if (!ctx) return no(TEXTOS_SEGUIMIENTO.noExiste);
      if (ctx.fila.estado !== "PENDIENTE") return no(TEXTO_YA_RESUELTA);
      return accion === "APROBAR" ? aprobar(ctx, d.userId, deps, ahora) : corregir(ctx, d.pedido ?? "", deps);
    }
  }
}

/**
 * La dueña (mientras siga pudiendo serlo: del equipo y con permiso), el dueño o un administrador del
 * espacio, Daniel desde su Telegram (`null`) y, si ya está vencida, el respaldo de «Mi día» (que la ve en su pantalla).
 * Si la consulta no tiene dueña (`sinDuena`), en vez de la dueña resuelve la responsable vigente del agente.
 */
async function puedeResolver(workspaceId: string, duenaUserId: number, userId: number | null, vencida: boolean, sinDuena: boolean): Promise<boolean> {
  if (userId === null) return true;
  if (sinDuena) {
    if (userId === (await responsableVigente(workspaceId, "SEGUIMIENTO"))) return true;
  } else if (userId === duenaUserId && (await puedeSerDuena(workspaceId, userId))) return true;
  if (vencida) {
    const ajustes = await prisma.fotofficeMiDiaAjustes.findUnique({ where: { workspaceId }, select: { respaldoUserId: true } });
    if (ajustes?.respaldoUserId === userId) return true;
  }
  const m = await prisma.workspaceMembership.findFirst({ where: { workspaceId, userId }, select: { role: true } });
  const rol = normalizarRol(m?.role);
  return rol === "OWNER" || rol === "ADMIN";
}

/** La consulta sin dueña ya la tomó alguien: la propuesta se cierra sin mandar nada. */
async function yaTomada(id: string, ahora: Date): Promise<ResultadoResolverSeguimiento> {
  const r = await cerrarFila(id, "YA_NO_HACE_FALTA", { resueltaEn: ahora, resueltaPor: null }, TEXTOS_SEGUIMIENTO.yaTomada);
  return r.ok ? no(TEXTOS_SEGUIMIENTO.yaTomada) : r;
}

/** PENDIENTE → `estado`. Si no se pudo, ya la resolvió otra persona. */
async function cerrarFila(id: string, estado: string, resuelta: { resueltaEn: Date; resueltaPor: number | null }, texto: string): Promise<ResultadoResolverSeguimiento> {
  const r = await prisma.fotofficeSeguimiento.updateMany({ where: { id, estado: "PENDIENTE" }, data: { estado, ...resuelta } });
  return r.count === 0 ? no(TEXTO_YA_RESUELTA) : si(texto);
}

/** El chat de WhatsApp del cliente de la consulta (si hay). */
async function chatDelCliente(workspaceId: string, waId: string | null): Promise<string | null> {
  if (!waId) return null;
  const chat = await prisma.fotofficeWaChat.findFirst({ where: { workspaceId, canal: "WHATSAPP", waId }, select: { id: true } });
  return chat?.id ?? null;
}

async function descartar(
  id: string,
  workspaceId: string,
  duenaUserId: number,
  resuelta: { resueltaEn: Date; resueltaPor: number | null },
  ahora: Date,
): Promise<ResultadoResolverSeguimiento> {
  const r = await cerrarFila(id, "DESCARTADA", resuelta, TEXTOS_SEGUIMIENTO.descartado);
  if (!r.ok) return r;
  // La dueña decidió no escribir: el plazo de 24 h de su chat ya no corre. Si falla, el descarte queda.
  try {
    const ctx = await contextoDeSeguimiento(id, ahora);
    const chatId = await chatDelCliente(workspaceId, ctx?.waId ?? null);
    if (chatId) await apagarPlazoAlEnviar(workspaceId, chatId, duenaUserId);
  } catch {
    console.error("[seguimiento] no se pudo apagar el plazo del chat al descartar");
  }
  return r;
}

/**
 * Perdida (sólo paso 3). Si la consulta ya no está abierta, ya no hace falta. Si no, se reclama la
 * fila y se cierra el recorrido de venta abierto de la consulta con el fracaso y ese motivo (el motor
 * pasa la consulta a LOST y deja el paso en su historial). Sin recorrido, se engancha la consulta al
 * circuito y se vuelve a buscar. Nunca queda la fila PERDIDA con la consulta abierta: si no se pudo
 * cerrar, la fila vuelve a PENDIENTE.
 */
async function marcarPerdida(
  id: string,
  workspaceId: string,
  d: { userId: number | null; motivoId?: string },
  resuelta: { resueltaEn: Date; resueltaPor: number | null },
  deps: DepsResolverSeguimiento,
): Promise<ResultadoResolverSeguimiento> {
  const motivoId = d.motivoId?.trim();
  if (!motivoId) return no(TEXTOS_SEGUIMIENTO.faltaMotivo);
  const fila = await prisma.fotofficeSeguimiento.findUnique({ where: { id }, select: { consultaLeadId: true } });
  if (!fila) return no(TEXTOS_SEGUIMIENTO.noExiste);
  const leadId = fila.consultaLeadId;

  const lead = await prisma.serviceSalesLead.findFirst({ where: { id: leadId, workspaceId }, select: { status: true } });
  if (!lead || !(ESTADOS_CAPTACION as readonly string[]).includes(lead.status)) {
    return cerrarFila(id, "YA_NO_HACE_FALTA", { resueltaEn: resuelta.resueltaEn, resueltaPor: null }, TEXTOS_SEGUIMIENTO.yaNoAbierta);
  }

  // Se reclama ANTES de cerrar el recorrido: dos «perdida» a la vez no cierran dos veces.
  const reclamada = await prisma.fotofficeSeguimiento.updateMany({ where: { id, estado: "PENDIENTE" }, data: { estado: "PERDIDA", ...resuelta } });
  if (reclamada.count === 0) return no(TEXTO_YA_RESUELTA);
  const devolver = async (texto: string) => {
    await prisma.fotofficeSeguimiento.updateMany({ where: { id, estado: "PERDIDA" }, data: { estado: "PENDIENTE", resueltaEn: null, resueltaPor: null } });
    return no(texto);
  };

  try {
    let recorrido = await recorridoDeVenta(workspaceId, leadId);
    if (!recorrido) {
      await (deps.enganchar ?? engancharConsultas)(workspaceId);
      recorrido = await recorridoDeVenta(workspaceId, leadId);
    }
    if (!recorrido) return devolver(TEXTOS_SEGUIMIENTO.noSeCerro);
    const quien = d.userId === null ? "Daniel" : await nombreDe(workspaceId, d.userId).catch(() => "alguien del equipo");
    const r = await cerrar(contextoDeSistema(workspaceId), recorrido.id, SALIDAS.VENTA.fracaso, motivoId, `Marcada como perdida por ${quien} desde el seguimiento de consultas`);
    if (!r.ok) return devolver(r.error);
  } catch (e) {
    console.error("[seguimiento] no se pudo cerrar la consulta como perdida", { error: e instanceof Error ? e.name : "?" });
    return devolver(TEXTOS_SEGUIMIENTO.noSeCerro);
  }
  return si(TEXTOS_SEGUIMIENTO.perdida);
}

/** El recorrido de venta abierto de la consulta (como `cerrar_consulta` del conector). */
async function recorridoDeVenta(workspaceId: string, leadId: string): Promise<{ id: string } | null> {
  return prisma.fotofficeJourney.findFirst({
    where: { workspaceId, subjectType: "CAPTACION", subjectId: leadId, kind: "VENTA", closedAt: null },
    select: { id: true },
  });
}

// --- Aprobar -----------------------------------------------------------------------------------------

async function aprobar(ctx: Contexto, userId: number | null, deps: DepsResolverSeguimiento, ahora: Date): Promise<ResultadoResolverSeguimiento> {
  const { fila, vigente, waId } = ctx;
  const { id, workspaceId } = fila;
  if (fila.paso === 3) return no(TEXTOS_SEGUIMIENTO.pasoSinEnvio);

  // 1. Lo de hoy: si la consulta ya no está abierta (o se señó), alguien la tomó o el cliente contestó, no sale nada.
  if (vigente.tomada) return yaTomada(id, ahora);
  if (!vigente.abierta || vigente.senada) return cerrarFila(id, "YA_NO_HACE_FALTA", { resueltaEn: ahora, resueltaPor: null }, TEXTOS_SEGUIMIENTO.yaNoAbierta);
  if (vigente.respondio) {
    return cerrarFila(id, "YA_NO_HACE_FALTA", { resueltaEn: ahora, resueltaPor: null }, TEXTOS_SEGUIMIENTO.yaContesto.replace("<nombre>", ctx.datos.nombre));
  }

  // Por dónde sale: lo mismo que se le mostró a la dueña (`datos.via`).
  const via = ctx.datos.via as Via;
  const conPlantilla2 = deps.plantilla2Aprobada ?? plantilla2Aprobada();
  if (via === "PLANTILLA" && fila.paso === 2 && !conPlantilla2) return no(TEXTOS_SEGUIMIENTO.sinPlantilla2);

  // 2. ENVIADA ANTES de mandar (con la versión leída): dos aprobaciones a la vez no mandan dos mensajes.
  const marcada = await prisma.fotofficeSeguimiento.updateMany({
    where: { id, estado: "PENDIENTE", correcciones: fila.correcciones },
    data: { estado: "ENVIADA", via: null, error: null, resueltaEn: ahora, resueltaPor: userId },
  });
  if (marcada.count === 0) return cambioOResuelta(id);
  /** El envío no salió: vuelve a PENDIENTE (con el código del error, si hubo). */
  const devolver = (error: string | null) =>
    prisma.fotofficeSeguimiento.updateMany({ where: { id, estado: "ENVIADA" }, data: { estado: "PENDIENTE", error, via: null, resueltaEn: null, resueltaPor: null } });

  // 3. Presupuesto vencido: se renueva antes de mandar, y queda renovado aunque el envío falle.
  const nombre = userId === null ? "Daniel" : await nombreDe(workspaceId, userId).catch(() => "alguien del equipo");
  const renovado = ctx.vencido ? await renovar(workspaceId, fila.presupuestoId, userId, nombre, ahora) : false;
  const listo = (texto: string) => si(renovado ? TEXTOS_SEGUIMIENTO.renovadoYEnviado : texto);

  // 5. Sin WhatsApp: por correo o, sin correo, a mano.
  const conRenovacion = (texto: string) => (renovado ? `${texto} ${TEXTOS_SEGUIMIENTO.quedoRenovado}` : texto);
  const paraCopiar = (texto: string): ResultadoResolverSeguimiento => ({
    ok: true, texto: conRenovacion(texto), copiar: ctx.paraCopiar,
  });
  if (via === "COPIA") {
    await anotarVia(id, "COPIA");
    // «Ya lo mandé yo»: no se le devuelve el texto, para que no lo mande dos veces.
    return si(conRenovacion(TEXTOS_SEGUIMIENTO.anotadoAMano));
  }
  if (via === "CORREO") {
    const r = await (deps.enviarCorreo ?? enviarCorreoDeSeguimiento)(workspaceId, fila.presupuestoId, 0).catch(() => "FALLO" as const);
    if (r === "ENVIADO") {
      await anotarVia(id, "CORREO");
      return listo(TEXTOS_SEGUIMIENTO.porCorreo);
    }
    if (r === "SALTEADO") {
      // El correo automático de presupuestos está apagado o sin configurar: queda para copiar.
      await anotarVia(id, "COPIA");
      return paraCopiar(TEXTOS_SEGUIMIENTO.correoApagado);
    }
    await devolver("CORREO_FALLO");
    return no(TEXTOS_SEGUIMIENTO.falloCorreo);
  }

  // 4. Con WhatsApp: el texto con la ventana abierta; si no (o si se cerró mientras tanto), la plantilla.
  if (via === "TEXTO") {
    const salida = await (deps.enviarTexto ?? enviarAvisoPorWhatsapp)(workspaceId, waId!, textoParaEnviar(fila.texto, ctx.urlPresupuesto), { autor: "Seguimiento" });
    if (salida === "ENVIADO") {
      await anotarVia(id, "TEXTO");
      await despuesDelEnvio(workspaceId, waId!, fila.duenaUserId, nombre, ctx.sinDuena);
      return listo(TEXTOS_SEGUIMIENTO.enviado);
    }
    if (salida !== "VENTANA_CERRADA") {
      await devolver(salida);
      return no(TEXTOS_SEGUIMIENTO.fallo);
    }
    if (!ctx.plantilla) {
      await devolver(salida);
      return no(TEXTOS_SEGUIMIENTO.fallo);
    }
    if (fila.paso === 2 && !conPlantilla2) {
      await devolver(null);
      return no(TEXTOS_SEGUIMIENTO.sinPlantilla2);
    }
  }
  const r = await mandarPlantilla(workspaceId, waId!, ctx.plantilla!, deps, ahora);
  if (!r.ok) {
    await devolver(r.codigo);
    return no(TEXTOS_SEGUIMIENTO.fallo);
  }
  await anotarVia(id, "PLANTILLA");
  await despuesDelEnvio(workspaceId, waId!, fila.duenaUserId, nombre, ctx.sinDuena);
  return listo(TEXTOS_SEGUIMIENTO.enviadoPlantilla);
}

/** Si la fila no se pudo tocar: o la resolvió otra persona, o cambió (una corrección) mientras tanto. */
async function cambioOResuelta(id: string): Promise<ResultadoResolverSeguimiento> {
  const f = await prisma.fotofficeSeguimiento.findUnique({ where: { id }, select: { estado: true } });
  return no(f?.estado === "PENDIENTE" ? TEXTOS_SEGUIMIENTO.cambio : TEXTO_YA_RESUELTA);
}

/** Por dónde salió. La fila ya está ENVIADA: si esto falla, el envío igual cuenta. */
async function anotarVia(id: string, via: Via): Promise<void> {
  try {
    await prisma.fotofficeSeguimiento.update({ where: { id }, data: { via } });
  } catch (e) {
    console.error("[seguimiento] se mandó pero no se pudo anotar por dónde", { via, error: e instanceof Error ? e.name : "?" });
  }
}

/**
 * Renueva un presupuesto vencido: la validez pasa a hoy + la de los ajustes (sin versión nueva, a los
 * mismos precios). Si ya estaba escrito VENCIDO, vuelve a ENVIADO (y a VISTO si el cliente abrió esa
 * versión), siguiendo la tabla de estados. Deja «Renovado por <nombre>» en las notas del contacto
 * (se ven en la ficha de la consulta). Nunca lanza: devuelve si renovó.
 */
async function renovar(workspaceId: string, presupuestoId: string, userId: number | null, nombre: string, ahora: Date): Promise<boolean> {
  try {
    const p = await prisma.fotofficePresupuesto.findFirst({ where: { id: presupuestoId, workspaceId }, select: { status: true, clientId: true, currentVersionId: true } });
    if (!p || !esEstadoPresupuesto(p.status)) return false;
    const validUntil = vencimientoDesde(ahora, (await leerAjustes(workspaceId)).validezDias);
    if (p.status === "VENCIDO") {
      if (!puedePasar("VENCIDO", "ENVIADO")) return false;
      const r = await prisma.fotofficePresupuesto.updateMany({ where: { id: presupuestoId, workspaceId, status: "VENCIDO" }, data: { status: "ENVIADO", validUntil } });
      if (r.count === 0) return false;
      const vistas = p.currentVersionId ? await prisma.fotofficePresupuestoVista.count({ where: { workspaceId, versionId: p.currentVersionId } }) : 0;
      if (vistas > 0 && puedePasar("ENVIADO", "VISTO")) {
        await prisma.fotofficePresupuesto.updateMany({ where: { id: presupuestoId, workspaceId, status: "ENVIADO" }, data: { status: "VISTO" } });
      }
    } else if (p.status === "ENVIADO" || p.status === "VISTO") {
      // Vencido sólo por la fecha: el estado guardado sigue valiendo.
      const r = await prisma.fotofficePresupuesto.updateMany({ where: { id: presupuestoId, workspaceId, status: p.status }, data: { validUntil } });
      if (r.count === 0) return false;
    } else {
      return false;
    }
    const hasta = textoDeFecha(validUntil)!;
    await prisma.fotofficeNote
      .create({
        data: {
          workspaceId, clientId: p.clientId, authorUserId: userId, authorLabel: nombre, createdAt: ahora,
          body: `Renovado por ${nombre}: el presupuesto vale hasta el ${hasta.slice(8, 10)}/${hasta.slice(5, 7)}, a los mismos precios (seguimiento de consultas).`,
        },
      })
      .catch(() => console.error("[seguimiento] se renovó el presupuesto pero no se pudo dejar la nota"));
    return true;
  } catch (e) {
    console.error("[seguimiento] no se pudo renovar el presupuesto", { error: e instanceof Error ? e.name : "?" });
    return false;
  }
}

/**
 * La plantilla, y el mensaje en el chat de la Bandeja (si hay) como en Cobranzas. Sólo cuenta si
 * salió de verdad: en modo simulado no llegó nada. Nunca lanza.
 */
async function mandarPlantilla(
  workspaceId: string,
  waId: string,
  plantilla: Plantilla,
  deps: DepsResolverSeguimiento,
  ahora: Date,
): Promise<{ ok: true } | { ok: false; codigo: string }> {
  let r: Awaited<ReturnType<typeof enviarPlantilla>>;
  try {
    const conexion = await leerConexion(workspaceId);
    r = await (deps.enviarPlantilla ?? enviarPlantilla)(conexion, waId, plantilla);
  } catch (e) {
    console.error("[seguimiento] falló la plantilla", { error: e instanceof Error ? e.name : "?" });
    return { ok: false, codigo: "INTERNO" };
  }
  await guardarPlantillaEnElChat(workspaceId, waId, plantilla, r, ahora);
  if (!r.ok) {
    console.warn("[seguimiento] la plantilla no salió", { codigo: r.codigo });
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
    const chatId = await chatDelCliente(workspaceId, waId);
    if (!chatId) return;
    await prisma.fotofficeWaMensaje.create({
      data: {
        workspaceId, chatId, direccion: "SALIENTE", autor: "BOT", autorLabel: "Seguimiento", tipo: "PLANTILLA",
        texto: `Plantilla «${plantilla.nombre}» (${plantilla.cuerpo.join(" · ")})`, estadoEnvio: r.ok ? (r.simulado ? "SIMULADO" : "ENVIADO") : "FALLO",
        waMessageId: r.ok && !r.simulado ? r.waMessageId : null, errorCodigo: r.ok ? null : r.codigo, createdAt: ahora,
      },
    });
  } catch (e) {
    console.error("[seguimiento] no se pudo guardar la plantilla en el chat", { error: e instanceof Error ? e.name : "?" });
  }
}

/**
 * Después de un envío por WhatsApp que salió: el plazo de 24 h de la dueña se apaga (ya le
 * escribió) y, si el chat lo atiende el bot, se pausa las horas de la conexión con la nota de quién
 * lo mandó (si ya lo atiende una persona, sólo queda la nota). Si falla, el envío igual cuenta.
 * Consulta sin dueña: sólo la nota. El bot no se pausa, así el chat sigue en Disponibles y, si el
 * cliente contesta, lo atiende el bot hasta que alguien lo tome.
 */
async function despuesDelEnvio(workspaceId: string, waId: string, duenaUserId: number, enviadoPor: string, sinDuena: boolean): Promise<void> {
  try {
    const chatId = await chatDelCliente(workspaceId, waId);
    if (!chatId) return;
    if (sinDuena) {
      await prisma.$transaction((tx) => escribirSistema(tx, workspaceId, chatId, TEXTOS_SEGUIMIENTO.notaSinDuena(enviadoPor), new Date()));
      return;
    }
    await apagarPlazoAlEnviar(workspaceId, chatId, duenaUserId);
    await pausarDesdeElSistema(workspaceId, chatId, enviadoPor, "SEGUIMIENTO");
  } catch {
    console.error("[seguimiento] no se pudo tocar el chat después del envío");
  }
}

// --- Corregir ----------------------------------------------------------------------------------------

async function corregir(ctx: Contexto, pedidoCrudo: string, deps: DepsResolverSeguimiento): Promise<ResultadoResolverSeguimiento> {
  const { fila, entrada } = ctx;
  // Sólo el texto libre (ventana abierta) se corrige: la plantilla tiene el texto fijo de Meta.
  if (!entrada || fila.texto === "" || !ctx.ventanaAbierta) return no(TEXTOS_SEGUIMIENTO.noSeCorrige);
  if (fila.correcciones >= MAX_CORRECCIONES_SEGUIMIENTO) return no(TEXTOS_SEGUIMIENTO.tope);
  const pedido = pedidoCrudo.trim().slice(0, 1000);
  if (!pedido) return no(TEXTOS_SEGUIMIENTO.faltaPedido);

  const redactar = deps.redactar ?? redactorDeSeguimiento(deps.claude);
  const r = await redactar({ ...entrada, anterior: { texto: fila.texto, pedido } }, (deps.claude?.ahora ?? Date.now)() + TIEMPO_DE_CORRECCION_MS);
  if (!r.ok) return no(`No pude reescribir el seguimiento (${r.motivo}). Probá de nuevo en un rato.`);

  const leidas = await prisma.fotofficeSeguimiento.findUnique({ where: { id: fila.id }, select: { correccionesPedidas: true } });
  const previas = listaDeTextos(leidas?.correccionesPedidas);
  const correcciones = fila.correcciones + 1;
  const u = await prisma.fotofficeSeguimiento.updateMany({
    where: { id: fila.id, estado: "PENDIENTE", correcciones: fila.correcciones },
    data: { texto: r.texto, correcciones, correccionesPedidas: [...previas, pedido] },
  });
  if (u.count === 0) return cambioOResuelta(fila.id);

  // A las versiones anteriores ya mandadas se les sacan los botones (la vieja no aprueba lo que no se vio).
  await sacarBotonesAnotados("SEGUIMIENTO", fila.id, [], deps.telegram);
  const destino = deps.chat ?? (await chatDePersona(fila.workspaceId, fila.duenaUserId));
  const datos = { ...ctx.datos, via: "TEXTO" as const, contenido: textoParaEnviar(r.texto, ctx.urlPresupuesto), version: correcciones };
  await mandarSeguimiento({ ...fila, texto: r.texto, correcciones }, datos, destino, deps.telegram);
  return si(TEXTOS_SEGUIMIENTO.corregido);
}
