import "server-only";
import { prisma, type Prisma } from "@repo/db";
import { puedeEnContexto } from "@/lib/access/policy";
import { normalizarRol } from "@/lib/access/roles";
import { CLIENTS_MODULE_KEY } from "@/lib/clients/constants";
import { findOrCreateClient } from "@/lib/clients/find-or-create";
import {
  bloquearConsulta,
  consultaAbiertaDelCliente,
  duenaDe,
  MENSAJES_DUENA,
  nombreDePersona,
  ponerDuenaEn,
  puedeSerDuena,
  sacarDuenaDelCliente,
} from "@/lib/consultas/duena";
import { MENSAJES_BANDEJA, puedeOperarBandeja, puedeVerBandeja, type CtxBandeja } from "./acceso";
import { leerConexion } from "./conexion";
import { CANALES, TEXTO_MAXIMO, type Canal } from "./constantes";
import { enviarTexto, type ResultadoEnvio } from "./envio";
import { personaQuePuedeAtender, personasDeLaBandeja, type PersonaDeLaBandeja } from "./equipo";
import {
  alDerivar,
  alDevolver,
  alExcluirDelBot,
  alResolver,
  alResponderDesdePanel,
  alResponderVendedora,
  alSoltar,
  alTomar,
  alTomarDisponible,
  esDisponible,
  puedeResponderLibre,
  type EstadoChat,
  type ParcheChat,
  type ResultadoRegla,
} from "./reglas";
import { clienteDelTelefono, detalleDeError } from "./registro";
import { asignarPresupuestosAbiertos, devolverPresupuestosSinPedido } from "./ventas/presupuestos-del-cliente";
import { truncarSeguro, vistaPreviaDe } from "./vista-previa";

/**
 * Acciones de la Bandeja de WhatsApp (servidor). Todas reciben el contexto armado desde la sesión
 * (`contextoDeBandeja`): el `workspaceId` y el usuario NUNCA vienen del navegador. Cada chat se busca
 * por `id` Y `workspaceId`. Las que modifican un chat toman el mismo candado de fila que el registro
 * del webhook (`FOR UPDATE`) y releen el chat ya con sus cambios antes de aplicar las reglas.
 * Nunca loguean textos ni teléfonos.
 */

export type Resultado<T extends object = object> = ({ ok: true } & T) | { ok: false; error: string };

export type Tx = Prisma.TransactionClient;
/**
 * Columnas de las ventas de eventos (tipo opcional sólo por si el cliente de Prisma local está generado sin
 * ellas). La migración `20270404090000_fotoffice_bandeja_ventas_eventos` tiene que estar aplicada ANTES del
 * deploy: sin ella fallan todas las lecturas del chat.
 */
type CamposDeVenta = { motivoPase?: string | null; vendedorUserId?: number | null; tomadoEn?: Date | null; liberarSiSinRespuestaEn?: Date | null };
export type ChatFila = NonNullable<Awaited<ReturnType<Tx["fotofficeWaChat"]["findFirst"]>>> & CamposDeVenta;

const no = (error: string): { ok: false; error: string } => ({ ok: false, error });

/** Se lanza dentro de la transacción para deshacer una toma: la consulta ya es de otra persona. */
class ConsultaConDuena extends Error {
  constructor(readonly duenaUserId: number) {
    super("la consulta ya tiene dueña");
  }
}

/** La respuesta para una toma deshecha por tener dueña, o `null` si `e` es otra falla. */
export async function rechazoPorDuena(e: unknown): Promise<{ ok: false; error: string } | null> {
  if (!(e instanceof ConsultaConDuena)) return null;
  return no(MENSAJES_DUENA.yaTiene.replace("<nombre>", await nombreDePersona(e.duenaUserId)));
}

/** La consulta abierta más reciente del cliente, bloqueada, y si es de otra persona que `userId`. */
async function consultaDeQuienToma(tx: Tx, workspaceId: string, clientId: string, userId: number): Promise<{ leadId: string | null; otra: number | null }> {
  const leadId = await consultaAbiertaDelCliente(tx, workspaceId, clientId);
  if (!leadId) return { leadId: null, otra: null };
  await bloquearConsulta(tx, workspaceId, leadId);
  const duena = await duenaDe(tx, workspaceId, leadId);
  return { leadId, otra: duena !== null && duena !== userId ? duena : null };
}

export const aEstado = (c: ChatFila): EstadoChat => ({
  estado: c.estado as EstadoChat["estado"],
  asignadoUserId: c.asignadoUserId,
  botPausadoHasta: c.botPausadoHasta,
  ultimoEntranteEn: c.ultimoEntranteEn,
  botExcluido: c.botExcluido,
  resueltoPorUserId: c.resueltoPorUserId,
  motivoPase: c.motivoPase ?? null,
  vendedorUserId: c.vendedorUserId ?? null,
  tomadoEn: c.tomadoEn ?? null,
  liberarSiSinRespuestaEn: c.liberarSiSinRespuestaEn ?? null,
});

/** El chat del workspace, con la fila bloqueada y releída. `null` si no existe en este workspace. */
export async function chatBloqueado(tx: Tx, workspaceId: string, chatId: string): Promise<ChatFila | null> {
  const chat = await tx.fotofficeWaChat.findFirst({ where: { id: chatId, workspaceId } });
  if (!chat) return null;
  await tx.$executeRaw`SELECT 1 FROM "FotofficeWaChat" WHERE id = ${chat.id} FOR UPDATE`;
  return (await tx.fotofficeWaChat.findFirst({ where: { id: chatId, workspaceId } })) ?? chat;
}

/** `autorUserId`: la persona a la que se le cuenta el hecho (tomar, soltar o liberar una consulta). */
export async function escribirSistema(tx: Tx, workspaceId: string, chatId: string, texto: string, createdAt: Date, autorUserId?: number) {
  await tx.fotofficeWaMensaje.create({
    data: { workspaceId, chatId, direccion: "SISTEMA", autor: "SISTEMA", tipo: "TEXTO", texto, createdAt, ...(autorUserId !== undefined ? { autorUserId } : {}) },
  });
}

/** Una regla aplicada por `transicion`: puede nombrar a la persona del SISTEMA. */
type ReglaConAutor = ResultadoRegla & { autorUserId?: number };

/**
 * Aplica una regla de transición (tomar, devolver, resolver, derivar) con candado y deja el SISTEMA.
 * La regla puede devolver `{ error }` para rechazar con el chat ya releído. `cambio` dice si se tocó algo.
 */
async function transicion(
  ctx: CtxBandeja,
  chatId: string,
  regla: (chat: ChatFila) => ReglaConAutor | null | { error: string },
  ahora: Date,
  /** Trabajo extra en la MISMA transacción, después de aplicar la regla. */
  despues?: (tx: Tx, chat: ChatFila, r: ReglaConAutor) => Promise<void>,
): Promise<Resultado<{ cambio: boolean }>> {
  if (!puedeOperarBandeja(ctx)) return no(MENSAJES_BANDEJA.sinPermiso);
  return transicionEn(ctx.workspaceId, chatId, regla, ahora, despues);
}

/** El mecanismo de `transicion`, sin revisar permisos: sólo para el propio sistema (ver `pausarDesdeElSistema`). */
async function transicionEn(
  workspaceId: string,
  chatId: string,
  regla: (chat: ChatFila) => ReglaConAutor | null | { error: string },
  ahora: Date,
  despues?: (tx: Tx, chat: ChatFila, r: ReglaConAutor) => Promise<void>,
): Promise<Resultado<{ cambio: boolean }>> {
  try {
    return await prisma.$transaction(async (tx): Promise<Resultado<{ cambio: boolean }>> => {
      const chat = await chatBloqueado(tx, workspaceId, chatId);
      if (!chat) return no(MENSAJES_BANDEJA.noExiste);
      const r = regla(chat);
      if (r && "error" in r) return no(r.error);
      if (!r) return { ok: true, cambio: false }; // ya estaba así: nada que contar
      await tx.fotofficeWaChat.update({ where: { id: chat.id }, data: r.parche });
      if (r.sistema) await escribirSistema(tx, workspaceId, chat.id, r.sistema.texto, ahora, r.autorUserId);
      if (despues) await despues(tx, chat, r);
      return { ok: true, cambio: true };
    });
  } catch (e) {
    const rechazo = await rechazoPorDuena(e);
    if (rechazo) return rechazo;
    console.error("[fotoffice][whatsapp] falló una acción de la bandeja", detalleDeError(e));
    return no(MENSAJES_BANDEJA.fallo);
  }
}

type Deps = { ahora?: Date; enviar?: typeof enviarTexto; personas?: (workspaceId: string) => Promise<PersonaDeLaBandeja[]> };

/**
 * Consulta de evento que se toma «como venta»: libre en Disponibles, o ya tomada de ahí por alguien
 * (entonces otra persona no se la puede sacar con Tomar; para eso está Derivar).
 */
const seTomaComoVenta = (chat: EstadoChat): boolean =>
  esDisponible(chat) || (chat.motivoPase === "EVENTO" && chat.estado === "HUMANO" && chat.asignadoUserId !== null && chat.tomadoEn != null);

/**
 * Tomar el chat. Si es una consulta de evento de Disponibles queda como venta de quien toma (plazo de
 * 24 h para escribirle al cliente) y, en la misma transacción, los presupuestos abiertos del cliente
 * pasan a su nombre y queda como dueña de la consulta abierta más reciente (si puede serlo). Si ya la
 * tomó otra persona, falla con «Ya la tomó <nombre>».
 */
export async function tomar(ctx: CtxBandeja, chatId: string, deps: Deps = {}): Promise<Resultado> {
  const userId = ctx.userId;
  if (userId === null || !puedeOperarBandeja(ctx)) return no(MENSAJES_BANDEJA.sinPermiso);
  const ahora = deps.ahora ?? new Date();
  // Los nombres del equipo se leen ANTES de la transacción y sólo si es una consulta de evento.
  const previo = (await prisma.fotofficeWaChat
    .findFirst({ where: { id: chatId, workspaceId: ctx.workspaceId } })
    .catch(() => null)) as ChatFila | null;
  const personas: PersonaDeLaBandeja[] = previo?.motivoPase === "EVENTO" ? await (deps.personas ?? personasDeLaBandeja)(ctx.workspaceId).catch(() => []) : [];
  const nombreDe = (id: number) => personas.find((p) => p.userId === id)?.nombre ?? "otra persona";
  const comoDuena = await puedeQuedarseConLaConsulta(ctx.workspaceId, previo, userId);
  return transicion(
    ctx,
    chatId,
    (chat) => {
      if (chat.estado === "HUMANO" && chat.asignadoUserId === userId) return null;
      const estado = aEstado(chat);
      if (!seTomaComoVenta(estado)) return alTomar(estado, userId, ctx.userLabel);
      return reglaTomarComoVenta(estado, userId, ctx.userLabel, ahora, nombreDe);
    },
    ahora,
    (tx, chat, r) => asignarSiTomoComoVenta(tx, ctx.workspaceId, chat, r, userId, comoDuena),
  );
}

/** Qué se le mandó al cliente desde un agente, para la nota del chat. */
const NOTA_DEL_SISTEMA = { COBRANZA: "Reclamo de cuota", SEGUIMIENTO: "Seguimiento" } as const;

/**
 * Después de un reclamo de cuota o de un seguimiento de consulta (`motivo`): el bot se calla durante la pausa de la conexión (`pausaBotHoras`,
 * como cuando alguien contesta desde el celular) y después vuelve a atender solo. El chat queda en
 * «Sin asignar» mientras dure la pausa, así el equipo ve la respuesta o el comprobante. Si una persona
 * ya lo atiende, o es una consulta de evento que sigue como venta, no se toca: sólo queda la nota.
 */
export async function pausarDesdeElSistema(
  workspaceId: string,
  chatId: string,
  enviadoPor: string,
  motivo: keyof typeof NOTA_DEL_SISTEMA,
): Promise<void> {
  const que = NOTA_DEL_SISTEMA[motivo];
  const ahora = new Date();
  const horas = (await leerConexion(workspaceId)).pausaBotHoras;
  let pausado = false;
  await transicionEn(
    workspaceId,
    chatId,
    (chat) => {
      const estado = aEstado(chat);
      if (estado.estado === "HUMANO" && estado.asignadoUserId !== null) return { parche: {} };
      if (seTomaComoVenta(estado)) return { parche: {} };
      pausado = true;
      return { parche: { estado: "HUMANO", asignadoUserId: null, botPausadoHasta: new Date(ahora.getTime() + horas * 3_600_000) } };
    },
    ahora,
    (tx, chat) =>
      escribirSistema(
        tx,
        workspaceId,
        chat.id,
        pausado ? `${que} enviado por ${enviadoPor}. El bot vuelve a atender en ${horas} h.` : `${que} enviado por ${enviadoPor}`,
        ahora,
      ),
  );
}

/** Tomar como venta (desde Disponibles): la regla, con quien toma como persona del SISTEMA. */
function reglaTomarComoVenta(estado: EstadoChat, userId: number, nombre: string, ahora: Date, nombreDe: (id: number) => string): ReglaConAutor | { error: string } {
  const r = alTomarDisponible(estado, userId, nombre, ahora, nombreDe);
  return "error" in r ? r : { ...r, autorUserId: userId };
}

/**
 * ¿Quedarse con este chat deja a `userId` como dueña de la consulta? Sólo en consultas de evento y si
 * puede ser dueña. Se mira ANTES de la transacción (lee los permisos con el `prisma` global). Nunca lanza.
 */
export async function puedeQuedarseConLaConsulta(workspaceId: string, chat: { motivoPase?: string | null } | null, userId: number): Promise<boolean> {
  if (chat?.motivoPase !== "EVENTO") return false;
  return puedeSerDuena(workspaceId, userId).catch((e) => {
    console.error("[fotoffice][bandeja] no se pudo saber si puede ser dueña de la consulta", detalleDeError(e));
    return false;
  });
}

/**
 * Si la regla dejó a `userId` como vendedor/a, los presupuestos abiertos del cliente pasan a su nombre
 * y, con `comoDuena`, queda como dueña de su consulta abierta más reciente. Si esa consulta ya es de
 * otra persona, lanza `ConsultaConDuena` y se deshace toda la toma.
 */
async function asignarSiTomoComoVenta(tx: Tx, workspaceId: string, chat: ChatFila, r: ReglaConAutor, userId: number, comoDuena: boolean): Promise<void> {
  if (r.parche.vendedorUserId !== userId || !chat.clientId) return;
  const { leadId, otra } = await consultaDeQuienToma(tx, workspaceId, chat.clientId, userId);
  if (otra !== null) throw new ConsultaConDuena(otra);
  await asignarPresupuestosAbiertos(tx, workspaceId, chat.clientId, userId);
  if (leadId && comoDuena) await ponerDuenaEn(tx, workspaceId, leadId, userId);
}

/** Dueño o administrador del workspace. */
export function esDuenoOAdministrador(ctx: CtxBandeja): boolean {
  const rol = normalizarRol(ctx.role);
  return rol === "OWNER" || rol === "ADMIN";
}

/** Consulta de evento tomada de Disponibles (`tomadoEn`) que hoy tiene otra persona, no `userId`. */
export const tomadaPorOtraPersona = (chat: EstadoChat, userId: number): boolean =>
  chat.motivoPase === "EVENTO" && chat.estado === "HUMANO" && chat.asignadoUserId !== null && chat.asignadoUserId !== userId && chat.tomadoEn != null;

/** Lo que devuelve la transacción de un envío cuando la consulta es de otra persona y no se puede escribir. */
export type ConsultaAjena = { ok: false; ajenaDe: number };

/**
 * Sobre una consulta tomada de Disponibles por otra persona, sólo el dueño o un administrador pueden
 * escribirle al cliente (el mensaje sale y la consulta sigue de quien la tomó). El resto, no: así dos
 * personas no le escriben al mismo cliente. `null` si se puede escribir.
 */
export function consultaAjena(ctx: CtxBandeja, chat: ChatFila, userId: number): ConsultaAjena | null {
  const estado = aEstado(chat);
  if (!tomadaPorOtraPersona(estado, userId) || esDuenoOAdministrador(ctx)) return null;
  return { ok: false, ajenaDe: estado.asignadoUserId as number };
}

/** «Esta consulta la tiene <nombre>», con el nombre leído fuera de la transacción. */
export async function rechazoPorConsultaAjena(
  workspaceId: string,
  asignadoUserId: number,
  personas: (workspaceId: string) => Promise<PersonaDeLaBandeja[]> = personasDeLaBandeja,
): Promise<{ ok: false; error: string }> {
  const lista = await personas(workspaceId).catch(() => [] as PersonaDeLaBandeja[]);
  const nombre = lista.find((p) => p.userId === asignadoUserId)?.nombre ?? "otra persona";
  return no(`Esta consulta la tiene ${nombre}`);
}

/**
 * Lo que pasa con el chat cuando una persona le escribe al cliente desde el panel (texto o plantilla),
 * dentro de la transacción y con el candado ya tomado. Escribe el SISTEMA si corresponde y devuelve
 * el parche a sumar al `update` del chat, y si después del envío hay que apagar el plazo de 24 h:
 * - Consulta de evento libre en Disponibles: escribirle es tomarla como venta (igual que Tomar).
 * - Consulta de evento tomada de Disponibles por otra persona (sólo llega acá el dueño o un
 *   administrador, ver `consultaAjena`): el mensaje sale, pero no se la saca ni se toca su plazo.
 * - Libre en Disponibles pero con la consulta a nombre de otra dueña: el dueño o un administrador
 *   (`manda`) lo atienden sin venta; a los demás se les rechaza (`ConsultaConDuena`).
 * - Lo demás (también una consulta de evento de la responsable en modo RESPONSABLE): como siempre,
 *   si no era suyo, lo toma.
 * El plazo NO se apaga acá: se apaga recién cuando el envío salió (`apagarPlazoAlEnviar`), así un
 * envío que falla no deja la consulta tomada y sin plazo.
 */
export async function alEscribirDesdePanel(
  tx: Tx,
  workspaceId: string,
  chat: ChatFila,
  userId: number,
  nombre: string,
  ahora: Date,
  /** Lo de `puedeQuedarseConLaConsulta`, mirado antes de abrir la transacción. */
  comoDuena: boolean,
  /** Quien escribe es el dueño del espacio o un administrador. */
  manda: boolean,
): Promise<{ parche: ParcheChat; apagarPlazo: boolean }> {
  const estado = aEstado(chat);
  let regla: ReglaConAutor;
  if (esDisponible(estado) && manda && chat.clientId && (await consultaDeQuienToma(tx, workspaceId, chat.clientId, userId)).otra !== null) {
    // Lo atiende quien escribe (el bot se calla) y sale de Disponibles, sin `tomadoEn` ni vendedora: no es una venta.
    const r = alResponderDesdePanel(estado, userId, nombre);
    regla = { ...r, parche: { ...r.parche, motivoPase: null } };
  } else if (esDisponible(estado)) {
    // Libre: no puede fallar por «ya la tomó» (no tiene a nadie asignado).
    const r = reglaTomarComoVenta(estado, userId, nombre, ahora, () => "otra persona");
    regla = "error" in r ? { parche: {} } : r;
  } else if (tomadaPorOtraPersona(estado, userId)) {
    regla = { parche: {} };
  } else {
    regla = alResponderDesdePanel(estado, userId, nombre);
  }
  if (regla.sistema) await escribirSistema(tx, workspaceId, chat.id, regla.sistema.texto, ahora, regla.autorUserId);
  await asignarSiTomoComoVenta(tx, workspaceId, chat, regla, userId, comoDuena);
  const apagarPlazo = Object.keys(alResponderVendedora({ ...estado, ...regla.parche }, userId)).length > 0;
  return { parche: regla.parche, apagarPlazo };
}

/**
 * Quien tiene la consulta le escribió al cliente y el envío salió (ENVIADO o SIMULADO): se apaga el
 * plazo de 24 h. Con el candado de fila y el chat releído (si en el medio la liberó el cron o la
 * tomó otra persona, no hace nada). Nunca lanza.
 */
export async function apagarPlazoAlEnviar(workspaceId: string, chatId: string, userId: number): Promise<void> {
  try {
    await prisma.$transaction(async (tx) => {
      const chat = await chatBloqueado(tx, workspaceId, chatId);
      if (!chat) return;
      const parche = alResponderVendedora(aEstado(chat), userId);
      if (Object.keys(parche).length > 0) await tx.fotofficeWaChat.update({ where: { id: chat.id }, data: parche });
    });
  } catch (e) {
    console.error("[fotoffice][bandeja] no se pudo apagar el plazo de la consulta", detalleDeError(e));
  }
}

/**
 * Quien tomó una consulta de evento DE DISPONIBLES (`tomadoEn`) y la tiene la suelta: vuelve a
 * Disponibles y la vuelve a atender el bot. En la misma transacción, los presupuestos del cliente sin pedido que eran de esa
 * venta quedan sin vendedor/a, así los recibe quien la tome después, y la consulta abierta más
 * reciente deja de tenerlo como dueño.
 */
export async function soltar(ctx: CtxBandeja, chatId: string, deps: Deps = {}): Promise<Resultado> {
  const userId = ctx.userId;
  if (userId === null) return no(MENSAJES_BANDEJA.sinPermiso);
  return transicion(
    ctx,
    chatId,
    (chat) => {
      if (chat.asignadoUserId !== userId || chat.motivoPase !== "EVENTO" || chat.tomadoEn == null) return { error: "Sólo quien tomó la consulta puede soltarla" };
      return { ...alSoltar(userId, ctx.userLabel), autorUserId: userId };
    },
    deps.ahora ?? new Date(),
    async (tx, chat) => {
      if (!chat.clientId) return;
      const vendia = chat.vendedorUserId ?? userId;
      // Primero la consulta: los presupuestos de una consulta con dueña no se devuelven.
      await sacarDuenaDelCliente(tx, ctx.workspaceId, chat.clientId, vendia);
      await devolverPresupuestosSinPedido(tx, ctx.workspaceId, chat.clientId, vendia);
    },
  );
}

export async function devolverAlBot(ctx: CtxBandeja, chatId: string, deps: Deps = {}): Promise<Resultado> {
  const userId = ctx.userId;
  if (userId === null) return no(MENSAJES_BANDEJA.sinPermiso);
  return transicion(
    ctx,
    chatId,
    // Una consulta en Disponibles ya la atiende el bot, pero devolverla al bot la saca de ahí.
    (chat) => (chat.estado === "BOT" && chat.asignadoUserId === null && chat.motivoPase !== "EVENTO" ? null : alDevolver(userId, ctx.userLabel)),
    deps.ahora ?? new Date(),
  );
}

/** Que el bot nunca atienda (o vuelva a atender) este número. */
export async function excluirDelBot(ctx: CtxBandeja, chatId: string, excluir: boolean, deps: Deps = {}): Promise<Resultado> {
  if (ctx.userId === null) return no(MENSAJES_BANDEJA.sinPermiso);
  return transicion(ctx, chatId, (chat) => (chat.botExcluido === excluir ? null : alExcluirDelBot(excluir, ctx.userLabel)), deps.ahora ?? new Date());
}

export async function resolver(ctx: CtxBandeja, chatId: string, deps: Deps = {}): Promise<Resultado> {
  const userId = ctx.userId;
  if (userId === null) return no(MENSAJES_BANDEJA.sinPermiso);
  return transicion(ctx, chatId, (chat) => (chat.estado === "RESUELTO" && chat.asignadoUserId === null ? null : alResolver(userId, ctx.userLabel)), deps.ahora ?? new Date());
}

/**
 * Nota interna del equipo (§6.2 del diseño 2026-11-24): un mensaje con `direccion = "NOTA"` que sólo
 * ve el equipo. No sale al cliente, el bot no la lee y no cambia la hora, los no leídos ni la vista
 * previa del chat. Pide Gestionar.
 */
export async function agregarNota(ctx: CtxBandeja, chatId: string, textoCrudo: unknown, deps: Deps = {}): Promise<Resultado> {
  const userId = ctx.userId;
  if (userId === null || !puedeOperarBandeja(ctx)) return no(MENSAJES_BANDEJA.sinPermiso);
  const texto = typeof textoCrudo === "string" ? textoCrudo.trim() : "";
  if (!texto) return no(MENSAJES_BANDEJA.notaVacia);
  if (texto.length > TEXTO_MAXIMO) return no(MENSAJES_BANDEJA.textoLargo);
  try {
    const chat = await prisma.fotofficeWaChat.findFirst({ where: { id: chatId, workspaceId: ctx.workspaceId }, select: { id: true } });
    if (!chat) return no(MENSAJES_BANDEJA.noExiste);
    await prisma.fotofficeWaMensaje.create({
      data: {
        workspaceId: ctx.workspaceId, chatId: chat.id, direccion: "NOTA", autor: "USUARIO", autorUserId: userId, autorLabel: ctx.userLabel,
        tipo: "TEXTO", texto, createdAt: deps.ahora ?? new Date(),
      },
    });
    return { ok: true };
  } catch (e) {
    console.error("[fotoffice][whatsapp] falló al guardar una nota", detalleDeError(e));
    return no(MENSAJES_BANDEJA.fallo);
  }
}

type DepsDerivar = Deps & { personaQuePuedeAtender?: (workspaceId: string, userId: number) => Promise<PersonaDeLaBandeja | null> };

/**
 * Deriva el chat a una persona del equipo (con Gestionar en la Bandeja de ESTE workspace) o al bot
 * (`"bot"`). Lo que no es "bot" ni un id entero se rechaza. Al bot con el número excluido: error.
 */
export async function derivar(ctx: CtxBandeja, chatId: string, destinoCrudo: unknown, deps: DepsDerivar = {}): Promise<Resultado<{ cambio: boolean }>> {
  if (ctx.userId === null || !puedeOperarBandeja(ctx)) return no(MENSAJES_BANDEJA.sinPermiso);
  const ahora = deps.ahora ?? new Date();
  if (destinoCrudo === "bot") {
    return transicion(
      ctx,
      chatId,
      (chat) => {
        if (chat.botExcluido) return { error: MENSAJES_BANDEJA.botExcluido };
        const r = alDerivar(aEstado(chat), { tipo: "bot" }, ctx.userLabel);
        return r ? { ...r, parche: { ...r.parche, derivadoSinVerUserId: null } } : null;
      },
      ahora,
    );
  }
  const userId = typeof destinoCrudo === "number" ? destinoCrudo : typeof destinoCrudo === "string" && /^[1-9][0-9]{0,9}$/.test(destinoCrudo) ? Number(destinoCrudo) : NaN;
  if (!Number.isInteger(userId) || userId <= 0) return no(MENSAJES_BANDEJA.destinoInvalido);
  const persona = await (deps.personaQuePuedeAtender ?? personaQuePuedeAtender)(ctx.workspaceId, userId).catch(() => null);
  if (!persona) return no(MENSAJES_BANDEJA.destinoInvalido);
  return transicion(
    ctx,
    chatId,
    (chat) => {
      const r = alDerivar(aEstado(chat), { tipo: "persona", userId, nombre: persona.nombre }, ctx.userLabel);
      // «Nuevo para vos»: hasta que esa persona abra el chat (derivárselo a uno mismo no cuenta).
      return r ? { ...r, parche: { ...r.parche, derivadoSinVerUserId: userId === ctx.userId ? null : userId } } : null;
    },
    ahora,
  );
}

/** Marca el chat como leído (VIEW alcanza: no cambia quién lo atiende). Bajo el mismo candado de fila. */
export async function marcarLeido(ctx: CtxBandeja, chatId: string): Promise<Resultado> {
  if (!puedeVerBandeja(ctx)) return no(MENSAJES_BANDEJA.sinPermiso);
  try {
    return await prisma.$transaction(async (tx): Promise<Resultado> => {
      const chat = await chatBloqueado(tx, ctx.workspaceId, chatId);
      if (!chat) return no(MENSAJES_BANDEJA.noExiste);
      const verlo = chat.derivadoSinVerUserId !== null && chat.derivadoSinVerUserId === ctx.userId;
      if (chat.noLeidos !== 0 || verlo) await tx.fotofficeWaChat.update({ where: { id: chat.id }, data: { noLeidos: 0, ...(verlo ? { derivadoSinVerUserId: null } : {}) } });
      return { ok: true };
    });
  } catch (e) {
    console.error("[fotoffice][whatsapp] falló al marcar leído", detalleDeError(e));
    return no(MENSAJES_BANDEJA.fallo);
  }
}

export type RespuestaEnviada = { mensajeId: string; estadoEnvio: string; aviso?: string };

const TOKEN_VALIDO = /^[A-Za-z0-9_-]{1,64}$/;
const esChoqueDeUnico = (e: unknown) => (e as { code?: unknown } | null)?.code === "P2002";

/** El canal del chat (lo que no se reconoce, WhatsApp: el canal por omisión). */
export const canalDe = (c: { canal?: string | null }): Canal => ((CANALES as readonly unknown[]).includes(c.canal) ? (c.canal as Canal) : "WHATSAPP");

/**
 * Llama al envío según el canal. Con WhatsApp la llamada es la de siempre (tres argumentos), así los
 * envíos inyectados en las pruebas no cambian; con Instagram suma el canal.
 */
export function enviarPorCanal(
  enviar: typeof enviarTexto,
  conexion: Parameters<typeof enviarTexto>[0],
  waId: string,
  texto: string,
  canal: Canal,
): Promise<ResultadoEnvio> {
  return canal === "WHATSAPP" ? enviar(conexion, waId, texto) : enviar(conexion, waId, texto, {}, canal);
}

/**
 * Guarda en el mensaje cómo salió el envío (SIMULADO, ENVIADO con su id, o FALLO con el código) y
 * devuelve lo que quedó, o `null` si no se pudo guardar. El id puede estar ya puesto en ESTA fila (el
 * eco de Instagram llegó antes y el registro se lo asignó): es el mismo valor y no choca. Si OTRA fila
 * ya tiene ese id (choque de único), queda ENVIADO sin el id y se loguea. Nunca lanza.
 */
export async function guardarResultadoDelEnvio(
  mensajeId: string,
  envio: ResultadoEnvio,
  mensajeDeLog: string,
): Promise<{ estadoEnvio: string; errorCodigo: string | null } | null> {
  const guardar = (d: Prisma.FotofficeWaMensajeUpdateInput) => prisma.fotofficeWaMensaje.update({ where: { id: mensajeId }, data: d });
  const datos: Prisma.FotofficeWaMensajeUpdateInput = !envio.ok
    ? { estadoEnvio: "FALLO", errorCodigo: envio.codigo }
    : envio.simulado
      ? { estadoEnvio: "SIMULADO" }
      : { estadoEnvio: "ENVIADO", waMessageId: envio.waMessageId };
  try {
    await guardar(datos);
    return { estadoEnvio: datos.estadoEnvio as string, errorCodigo: (datos.errorCodigo as string | undefined) ?? null };
  } catch (e) {
    if (esChoqueDeUnico(e) && envio.ok && !envio.simulado) {
      console.error(`[fotoffice][bandeja] ${mensajeDeLog}: el id de Meta ya estaba en otro mensaje`, detalleDeError(e));
      try {
        await guardar({ estadoEnvio: "ENVIADO" });
        return { estadoEnvio: "ENVIADO", errorCodigo: null };
      } catch (e2) {
        console.error(`[fotoffice][bandeja] ${mensajeDeLog}`, detalleDeError(e2));
        return null;
      }
    }
    console.error(`[fotoffice][bandeja] ${mensajeDeLog}`, detalleDeError(e));
    return null;
  }
}

/** Lo que se le cuenta a quien envió, según lo que QUEDÓ guardado del mensaje. */
function respuestaDe(m: { id: string; estadoEnvio: string; errorCodigo: string | null }, canal: Canal = "WHATSAPP"): Resultado<RespuestaEnviada> {
  if (m.estadoEnvio === "FALLO" && canal === "INSTAGRAM") {
    return no(m.errorCodigo === "SIN_TOKEN" || m.errorCodigo === "SIN_PAGINA" ? MENSAJES_BANDEJA.sinConexionInstagram : MENSAJES_BANDEJA.falloEnvioInstagram);
  }
  if (m.estadoEnvio === "FALLO") return no(m.errorCodigo === "SIN_TOKEN" ? MENSAJES_BANDEJA.sinToken : MENSAJES_BANDEJA.falloEnvio);
  if (m.estadoEnvio === "PENDIENTE") return { ok: true, mensajeId: m.id, estadoEnvio: "PENDIENTE", aviso: MENSAJES_BANDEJA.noConfirmado };
  return { ok: true, mensajeId: m.id, estadoEnvio: m.estadoEnvio };
}

/**
 * Responde desde el panel (§3, §6). Exige un `clientToken` (idempotencia): un doble clic o un
 * reintento con el mismo token devuelve el estado del mensaje ya guardado y NO envía otra vez.
 * En una transacción con candado: valida la ventana de 24 h, toma el chat si hace falta (queda un
 * SISTEMA) y deja el mensaje PENDIENTE con su autor. FUERA de la transacción llama a Meta (o
 * simula) y recién ahí pasa el mensaje a SIMULADO, ENVIADO o FALLO. Lo que devuelve es lo que
 * quedó guardado: si no se pudo registrar el resultado, el estado es PENDIENTE con un aviso.
 */
export async function responder(
  ctx: CtxBandeja,
  chatId: string,
  textoCrudo: unknown,
  clientToken: unknown,
  deps: Deps = {},
): Promise<Resultado<RespuestaEnviada>> {
  const userId = ctx.userId;
  if (userId === null || !puedeOperarBandeja(ctx)) return no(MENSAJES_BANDEJA.sinPermiso);
  if (typeof clientToken !== "string" || !TOKEN_VALIDO.test(clientToken)) return no(MENSAJES_BANDEJA.sinClientToken);
  const texto = typeof textoCrudo === "string" ? textoCrudo.trim() : "";
  if (!texto) return no(MENSAJES_BANDEJA.textoVacio);
  if (texto.length > TEXTO_MAXIMO) return no(MENSAJES_BANDEJA.textoLargo);
  const ahora = deps.ahora ?? new Date();

  const antes = (await prisma.fotofficeWaChat.findFirst({ where: { id: chatId, workspaceId: ctx.workspaceId } }).catch(() => null)) as ChatFila | null;
  const comoDuena = await puedeQuedarseConLaConsulta(ctx.workspaceId, antes, userId);

  const previo = (tx: Tx | typeof prisma, chat: string) =>
    tx.fotofficeWaMensaje.findFirst({ where: { chatId: chat, workspaceId: ctx.workspaceId, clientToken }, select: { id: true, estadoEnvio: true, errorCodigo: true } });

  let guardado: { mensajeId: string; waId: string; canal: Canal; apagarPlazo: boolean };
  try {
    type Paso = Resultado<{ mensajeId: string; waId: string; canal: Canal; apagarPlazo: boolean }> | { ok: true; repetido: Resultado<RespuestaEnviada> } | ConsultaAjena;
    const r = await prisma.$transaction(async (tx): Promise<Paso> => {
      const chat = await chatBloqueado(tx, ctx.workspaceId, chatId);
      if (!chat) return no(MENSAJES_BANDEJA.noExiste);
      const repetido = await previo(tx, chat.id);
      if (repetido) return { ok: true, repetido: respuestaDe(repetido, canalDe(chat)) };
      const ajena = consultaAjena(ctx, chat, userId);
      if (ajena) return ajena;
      if (!puedeResponderLibre(aEstado(chat), ahora)) return no(chat.canal === "INSTAGRAM" ? MENSAJES_BANDEJA.fueraDeVentanaInstagram : MENSAJES_BANDEJA.fueraDeVentana);
      const { parche, apagarPlazo } = await alEscribirDesdePanel(tx, ctx.workspaceId, chat, userId, ctx.userLabel, ahora, comoDuena, esDuenoOAdministrador(ctx));
      const m = await tx.fotofficeWaMensaje.create({
        data: {
          workspaceId: ctx.workspaceId, chatId: chat.id, direccion: "SALIENTE", autor: "USUARIO", autorUserId: userId,
          autorLabel: ctx.userLabel, tipo: "TEXTO", texto, estadoEnvio: "PENDIENTE", clientToken, createdAt: new Date(ahora.getTime() + 1),
        },
        select: { id: true },
      });
      await tx.fotofficeWaChat.update({
        where: { id: chat.id },
        data: {
          ...parche, noLeidos: 0,
          ...(ahora.getTime() > chat.ultimoMensajeEn.getTime() ? { ultimoMensajeEn: new Date(ahora.getTime() + 1), ...vistaPreviaDe(texto, "TEXTO") } : {}),
        },
      });
      return { ok: true, mensajeId: m.id, waId: chat.waId, canal: canalDe(chat), apagarPlazo };
    });
    if (!r.ok) return "ajenaDe" in r ? rechazoPorConsultaAjena(ctx.workspaceId, r.ajenaDe, deps.personas) : r;
    if ("repetido" in r) return r.repetido;
    guardado = r;
  } catch (e) {
    const rechazo = await rechazoPorDuena(e);
    if (rechazo) return rechazo;
    // Otra petición con el mismo token ganó la carrera: se devuelve su estado, sin enviar.
    if (esChoqueDeUnico(e)) {
      const ganador = await previo(prisma, chatId).catch(() => null);
      if (ganador) return respuestaDe(ganador);
    }
    console.error("[fotoffice][whatsapp] falló al guardar una respuesta", detalleDeError(e));
    return no(MENSAJES_BANDEJA.fallo);
  }

  // Fuera de la transacción: la red no puede tener el candado de la fila tomado.
  let envio: ResultadoEnvio;
  try {
    const conexion = await leerConexion(ctx.workspaceId);
    envio = await enviarPorCanal(deps.enviar ?? enviarTexto, conexion, guardado.waId, texto, guardado.canal);
  } catch {
    envio = { ok: false, codigo: "INTERNO" };
  }

  // Se actualiza apenas vuelve la API: el aviso de estado de Meta puede llegar enseguida.
  const persistido = (await guardarResultadoDelEnvio(guardado.mensajeId, envio, "no se pudo registrar el resultado del envío")) ?? { estadoEnvio: "PENDIENTE", errorCodigo: null };
  // El plazo de 24 h se apaga sólo si el mensaje salió: si falló, la consulta sigue con su plazo.
  if (envio.ok && guardado.apagarPlazo) await apagarPlazoAlEnviar(ctx.workspaceId, chatId, userId);
  return respuestaDe({ id: guardado.mensajeId, ...persistido }, guardado.canal);
}

/**
 * Vincula el chat a un cliente del MISMO workspace. Si ya tiene otro cliente, rechaza salvo que
 * se pida `reemplazar` (así dos pantallas abiertas no se pisan sin querer). Bajo candado de fila.
 */
export async function vincularCliente(ctx: CtxBandeja, chatId: string, clientId: unknown, opciones: { reemplazar?: boolean } = {}): Promise<Resultado> {
  if (!puedeOperarBandeja(ctx)) return no(MENSAJES_BANDEJA.sinPermiso);
  if (typeof clientId !== "string" || !clientId) return no(MENSAJES_BANDEJA.cliente);
  try {
    return await prisma.$transaction(async (tx): Promise<Resultado> => {
      const chat = await chatBloqueado(tx, ctx.workspaceId, chatId);
      if (!chat) return no(MENSAJES_BANDEJA.noExiste);
      const cliente = await tx.client.findFirst({ where: { id: clientId, workspaceId: ctx.workspaceId }, select: { id: true } });
      if (!cliente) return no(MENSAJES_BANDEJA.cliente);
      if (chat.clientId && chat.clientId !== cliente.id && opciones.reemplazar !== true) return no(MENSAJES_BANDEJA.clienteDistinto);
      await tx.fotofficeWaChat.update({ where: { id: chat.id }, data: { clientId: cliente.id } });
      return { ok: true };
    });
  } catch (e) {
    console.error("[fotoffice][whatsapp] falló al vincular el cliente", detalleDeError(e));
    return no(MENSAJES_BANDEJA.fallo);
  }
}

/**
 * Crea la ficha del contacto con el teléfono del chat y la vincula. Pide además "Gestionar" en
 * Clientes: crear una ficha es una escritura del padrón. Si ya hay un cliente con ese teléfono se
 * vincula ése en lugar de duplicarlo. En Instagram la ficha nace sin teléfono, con el nombre o el
 * @usuario del perfil.
 */
export async function crearContactoDesdeChat(ctx: CtxBandeja, chatId: string, nombre?: unknown): Promise<Resultado<{ clientId: string }>> {
  const userId = ctx.userId;
  if (userId === null || !puedeOperarBandeja(ctx)) return no(MENSAJES_BANDEJA.sinPermiso);
  if (!puedeEnContexto(ctx, "operar", CLIENTS_MODULE_KEY)) return no(MENSAJES_BANDEJA.sinPermisoClientes);
  try {
    return await prisma.$transaction(async (tx): Promise<Resultado<{ clientId: string }>> => {
      const chat = await chatBloqueado(tx, ctx.workspaceId, chatId);
      if (!chat) return no(MENSAJES_BANDEJA.noExiste);
      if (chat.clientId) return no(MENSAJES_BANDEJA.yaVinculado);
      // En Instagram `waId` es el IGSID, no un teléfono (§5.7): no se busca ficha por él y la nueva
      // nace sin teléfono. Sin teléfono, correo ni documento, `findOrCreateClient` siempre crea una
      // ficha nueva: nunca vincula a un cliente existente por casualidad.
      const instagram = chat.canal === "INSTAGRAM";
      let clientId = instagram ? null : await clienteDelTelefono(ctx.workspaceId, chat.waId, tx);
      if (!clientId) {
        const porOmision = instagram ? (chat.usuarioInstagram ? `@${chat.usuarioInstagram}` : "Contacto de Instagram") : "Contacto de WhatsApp";
        const completo = (typeof nombre === "string" ? nombre.trim() : "") || chat.nombre?.trim() || porOmision;
        const [primero, ...resto] = truncarSeguro(completo, 120, false).split(/\s+/);
        const creado = await findOrCreateClient(
          tx,
          {
            workspaceId: ctx.workspaceId, phone: instagram ? null : chat.waId, firstName: primero ?? completo, lastName: resto.join(" ") || null,
            createdByUserId: userId,
          },
          { userId, label: ctx.userLabel },
        );
        clientId = creado.id;
      }
      await tx.fotofficeWaChat.update({ where: { id: chat.id }, data: { clientId } });
      return { ok: true, clientId };
    });
  } catch (e) {
    console.error("[fotoffice][whatsapp] falló al crear el contacto", detalleDeError(e));
    return no(MENSAJES_BANDEJA.fallo);
  }
}
