import "server-only";
import { prisma } from "@repo/db";
import type { Plantilla } from "../../bandeja/plantilla-meta";
import { leerConexion } from "../../bandeja/conexion";
import { puedeResponderLibre } from "../../bandeja/reglas";
import { whatsappDelCliente } from "../../bandeja/whatsapp-del-cliente";
import { leerAjustesCobro } from "../../cobro-ajustes/ajustes";
import { datosTransferenciaPublicos, type DatosTransferencia } from "../../cobro-ajustes/datos";
import { diasEntre, diaYMinuto, medianocheArgentina, sumarDias } from "../../equipo/fechas";
import { agentesVigentesEn } from "../../mi-dia/ajustes";
import { cuotasDeCargo } from "../../pedidos/cargos-puro";
import { imputadoPorCuota } from "../../pedidos/estado";
import { nombreDeContacto } from "../../pedidos/nombre-contacto";
import { fechaDeBase, fechaParaBase, pesosDeBase, pesosParaBase, planesDe } from "../../pedidos/plan";
import { aCentavos, desdeCentavos } from "../../pedidos/plan-cuotas";
import type { DepsTelegramApi } from "../../telegram/api";
import { destinoAgentes, destinoDelAgente, espacioDeLosAgentes, mandarMensaje, registrarMensaje, responsableVigente } from "../canal";
import type { DepsClaude } from "../claude";
import { enHorarioDeAvisos, finDeRedaccion, hayTiempoParaRedactar } from "../horario";
import { escaparHtml } from "../periodista/mensaje";
import { responsableDe } from "../responsables";
import { listaDeTextos, nombreDelEstudio } from "../saludos/preparar";
import { cuotasReclamables, decidir, DIAS_HACIA_ATRAS, type CuotaParaCobrar, type PasoAnterior } from "./escalera";
import { mensajeDeCobranza, montoCobranza, plantillaDeCobranza, tecladoDeCobranza, textoParaEnviar, type DatosMensajeCobranza } from "./mensaje";
import type { Aprendido, EntradaCobranza } from "./prompt";
import { redactorDeCobranzas, type RedactarCobranza } from "./redactor";

/**
 * El agente de Cobranzas: una vez por día arma, para cada pedido con cuotas vencidas, el paso de la
 * escalera que le toca (recordatorio, segundo aviso o llamado) y se lo pasa por Telegram a quien
 * responde por Cobranzas (o queda en su «Mi día»). Nada sale solo: al aprobarlo se manda por la
 * Bandeja (ver `resolver.ts`). Claude escribe sólo el saludo; el monto y los datos para transferir
 * los agrega este código. Lo corre el cron de «Mi día».
 */

/** Tope de propuestas nuevas por día (argentino) y espacio, sumando todas las corridas. */
export const COBRANZAS_POR_CORRIDA = 10;
/** Un pendiente con estos días de creado se da por vencido (no queda colgado para siempre). */
const DIAS_PARA_VENCER = 7;
const PLAZO_HORAS_POR_OMISION = 48;
/** Tiempo para redactar todos los reclamos de una corrida (el cron tiene 300 s en total). */
const TIEMPO_DE_REDACCION_MS = 120_000;
const UN_DIA_MS = 86_400_000;
const HORA_MS = 3_600_000;

export type DepsCobranzas = {
  /** Por omisión, Claude (con `claude`). */
  redactar?: RedactarCobranza;
  claude?: DepsClaude;
  telegram?: DepsTelegramApi;
  /** El momento (ms) en que termina la corrida del cron, compartido por los agentes. */
  limite?: number;
  /** Por omisión, `plantillasAprobadas()`. */
  plantillasAprobadas?: boolean;
};

/** Meta ya aprobó `recordatorio_cuota` y `segundo_aviso_cuota`: se puede proponer fuera de la ventana de 24 h. */
export function plantillasAprobadas(): boolean {
  return process.env.FOTOFFICE_COBRANZA_PLANTILLAS === "1";
}

export { whatsappDelCliente };

/** Meta rechaza saltos de línea en los parámetros de plantilla: nombres y trabajos van en una línea. */
const enUnaLinea = (s: string) => s.replace(/\s+/g, " ").trim();

/** Una fila de `FotofficeCobranza` ya leída, con el dinero en pesos y la fecha en "AAAA-MM-DD". */
export type FilaCobranza = {
  id: string;
  workspaceId: string;
  pedidoId: string;
  cuotaIds: string[];
  montoArs: number;
  vencimientoBase: string;
  paso: 1 | 2 | 3;
  via: string | null;
  texto: string;
  estado: string;
  error: string | null;
  correcciones: number;
  correccionesPedidas: string[];
  venceEn: Date;
  creadaEn: Date;
  resueltaEn: Date | null;
  avisoDaniel: Date | null;
};

const SELECT_FILA = {
  id: true, workspaceId: true, pedidoId: true, cuotaIds: true, montoArs: true, vencimientoBase: true, paso: true, via: true, texto: true,
  estado: true, error: true, correcciones: true, correccionesPedidas: true, venceEn: true, creadaEn: true, resueltaEn: true, avisoDaniel: true,
} as const;

type FilaLeida = {
  id: string; workspaceId: string; pedidoId: string; cuotaIds: unknown; montoArs: { toString(): string }; vencimientoBase: Date; paso: number;
  via: string | null; texto: string; estado: string; error: string | null; correcciones: number; correccionesPedidas: unknown; venceEn: Date;
  creadaEn: Date; resueltaEn: Date | null; avisoDaniel: Date | null;
};

function leerFila(f: FilaLeida): FilaCobranza {
  return {
    ...f,
    cuotaIds: listaDeTextos(f.cuotaIds),
    montoArs: pesosDeBase(f.montoArs),
    vencimientoBase: fechaDeBase(f.vencimientoBase),
    paso: f.paso === 2 ? 2 : f.paso === 3 ? 3 : 1,
    correccionesPedidas: listaDeTextos(f.correccionesPedidas),
  };
}

/** Lo que hace falta de un pedido para decidir y escribir su reclamo. */
type PedidoParaCobrar = {
  id: string;
  number: string;
  cancelado: boolean;
  nombre: string;
  nombreDePila: string;
  telefono: string | null;
  clientId: string;
  trabajo: string;
  fechaEvento: string | null;
  /** Pedido de productos (mostrador o WhatsApp) sin fecha de retiro: se paga al retirar, no se reclama. */
  alRetirar: boolean;
  /** En un pedido de productos, la fecha de retiro: antes no se reclama. Null en los demás. */
  noAntesDe: string | null;
  /** Todas las cuotas del pedido con su saldo en pesos (las de cargo marcadas). */
  cuotas: CuotaParaCobrar[];
};

/** El primer renglón que no es de un cargo, si tiene nombre. */
function primerItem(items: unknown): string | null {
  if (!Array.isArray(items)) return null;
  for (const it of items) {
    if (!it || typeof it !== "object") continue;
    const { id, nombre } = it as { id?: unknown; nombre?: unknown };
    if (typeof id === "string" && id.startsWith("cargo-")) continue;
    if (typeof nombre === "string" && enUnaLinea(nombre)) return enUnaLinea(nombre);
  }
  return null;
}

/**
 * Los pedidos con el saldo de cada cuota, el contacto y el nombre del trabajo: el del primer trabajo
 * vinculado, si no el del primer renglón y si no «Pedido N° …».
 */
async function leerPedidos(workspaceId: string, ids: readonly string[]): Promise<Map<string, PedidoParaCobrar>> {
  const mapa = new Map<string, PedidoParaCobrar>();
  if (ids.length === 0) return mapa;
  const pedidos = await prisma.fotofficePedido.findMany({
    where: { workspaceId, id: { in: [...ids] } },
    select: { id: true, number: true, status: true, clientId: true, items: true, eventDate: true, eventLabel: true },
  });
  if (pedidos.length === 0) return mapa;
  const pedidoIds = pedidos.map((p) => p.id);
  const [clientes, proyectos, planes] = await Promise.all([
    prisma.client.findMany({
      where: { workspaceId, id: { in: [...new Set(pedidos.map((p) => p.clientId))] } },
      select: { id: true, firstName: true, lastName: true, businessName: true, phone: true },
    }),
    prisma.fotofficeProyecto.findMany({
      where: { workspaceId, pedidoId: { in: pedidoIds } },
      select: { pedidoId: true, name: true },
      orderBy: [{ pedidoItemIndex: "asc" }, { createdAt: "asc" }, { id: "asc" }],
    }),
    planesDe(workspaceId, pedidoIds),
  ]);
  const clienteDe = new Map(clientes.map((c) => [c.id, c]));
  const proyectoDe = new Map<string, string>();
  for (const p of proyectos) if (p.pedidoId && !proyectoDe.has(p.pedidoId) && enUnaLinea(p.name)) proyectoDe.set(p.pedidoId, enUnaLinea(p.name));

  for (const p of pedidos) {
    const c = clienteDe.get(p.clientId) ?? null;
    const plan = planes.get(p.id) ?? { cuotas: [], imputaciones: [] };
    const imputado = imputadoPorCuota(plan.imputaciones);
    const deCargo = cuotasDeCargo(p.items);
    const nombre = enUnaLinea(nombreDeContacto(c));
    mapa.set(p.id, {
      id: p.id,
      number: p.number,
      cancelado: p.status === "CANCELADO",
      nombre,
      nombreDePila: enUnaLinea(c?.firstName ?? "") || nombre,
      telefono: c?.phone?.trim() || null,
      clientId: p.clientId,
      trabajo: proyectoDe.get(p.id) ?? primerItem(p.items) ?? `Pedido N° ${p.number}`,
      fechaEvento: p.eventDate ? fechaDeBase(p.eventDate) : null,
      alRetirar: esDeProductos(p.eventLabel) && !p.eventDate,
      noAntesDe: esDeProductos(p.eventLabel) && p.eventDate ? fechaDeBase(p.eventDate) : null,
      cuotas: plan.cuotas.map((q) => ({
        id: q.id,
        dueDate: q.dueDate,
        saldo: desdeCentavos(Math.max(0, aCentavos(q.amountArs) - (imputado.get(q.id) ?? 0))),
        esCargo: deCargo.has(q.id),
      })),
    });
  }
  return mapa;
}

/**
 * Los rótulos que pone FOTOFFICE a los pedidos de productos (el Mostrador y el bot de WhatsApp):
 * el saldo se cobra cuando el cliente retira, y la fecha del pedido es la de entrega.
 */
const ROTULOS_DE_PRODUCTOS = new Set(["Entrega", "Pedido por WhatsApp"]);
function esDeProductos(eventLabel: string | null): boolean {
  return eventLabel !== null && ROTULOS_DE_PRODUCTOS.has(eventLabel.trim());
}

/** Las cuotas reclamables de un pedido hoy (ninguna si está cancelado o se paga al retirar). */
function reclamablesDe(p: PedidoParaCobrar | undefined, hoy: string): CuotaParaCobrar[] {
  return !p || p.cancelado || p.alRetirar ? [] : cuotasReclamables(p.cuotas, hoy, p.noAntesDe);
}

/** Las últimas 10 correcciones pedidas a reclamos del espacio (la más nueva primero) y los últimos 3 textos enviados. */
export async function aprendidoDeCobranzas(workspaceId: string): Promise<Aprendido> {
  const [corregidos, enviados] = await Promise.all([
    prisma.fotofficeCobranza.findMany({
      where: { workspaceId, correcciones: { gt: 0 } },
      select: { correccionesPedidas: true },
      orderBy: [{ creadaEn: "desc" }, { id: "desc" }],
      take: 10,
    }),
    prisma.fotofficeCobranza.findMany({
      where: { workspaceId, estado: "ENVIADA", via: "TEXTO", texto: { not: "" } },
      select: { texto: true },
      orderBy: [{ resueltaEn: "desc" }, { id: "desc" }],
      take: 3,
    }),
  ]);
  return {
    correcciones: corregidos.flatMap((c) => listaDeTextos(c.correccionesPedidas).reverse()).slice(0, 10),
    aprobados: enviados.map((e) => e.texto),
  };
}

/** La plantilla de Meta con sus valores puestos, para que quien aprueba vea qué va a salir. */
export function plantillaComoTexto(p: Plantilla): string {
  const [nombre, trabajo, monto, alias, cbuCvu, titular] = p.cuerpo;
  return [
    `Plantilla de Meta «${p.nombre}» con estos datos:`,
    `Nombre: ${nombre}`,
    `Trabajo: ${trabajo}`,
    `Saldo: ${monto}`,
    `Alias: ${alias}`,
    `CBU/CVU: ${cbuCvu}`,
    `Titular: ${titular}`,
  ].join("\n");
}

/**
 * Por dónde saldría y qué se muestra: el texto con la ventana abierta, la plantilla fuera de ella.
 * Sin WhatsApp (`sinWhatsapp`), el texto para copiar y mandar por otro lado.
 */
function contenidoDe(
  p: PedidoParaCobrar,
  x: {
    paso: 1 | 2 | 3; montoArs: number; vencimientoBase: string; texto: string; ventanaAbierta: boolean; sinWhatsapp: boolean;
    transferencia: DatosTransferencia; hoy: string; correcciones: number;
  },
): DatosMensajeCobranza {
  const base = {
    paso: x.paso, nombre: p.nombre, trabajo: p.trabajo, telefono: p.telefono, montoArs: x.montoArs,
    diasDeAtraso: Math.max(0, diasEntre(x.vencimientoBase, x.hoy)), version: x.correcciones,
  };
  if (x.paso === 3) return { ...base, via: "LLAMADO", contenido: "" };
  if (x.sinWhatsapp) return { ...base, via: "COPIAR", contenido: textoParaEnviar(x.texto, x.montoArs, x.transferencia) };
  if (x.ventanaAbierta && x.texto) return { ...base, via: "TEXTO", contenido: textoParaEnviar(x.texto, x.montoArs, x.transferencia) };
  const plantilla = plantillaDeCobranza(x.paso, { nombre: p.nombreDePila, trabajo: p.trabajo, montoArs: x.montoArs, datos: x.transferencia });
  return { ...base, via: "PLANTILLA", contenido: plantillaComoTexto(plantilla) };
}

/** Lo que se le pasa a Claude para escribir (o corregir) el recordatorio. */
function entradaDe(p: PedidoParaCobrar, paso: 1 | 2, vencimientoBase: string, hoy: string, estudio: string, aprendido: Aprendido): EntradaCobranza {
  const propias = p.cuotas.filter((q) => !q.esCargo);
  return {
    estudio,
    aprendido,
    datos: {
      paso,
      nombre: p.nombre,
      trabajo: p.trabajo,
      fechaEvento: p.fechaEvento,
      cuotasPagadas: propias.filter((q) => q.saldo <= 0).length,
      cuotasTotales: propias.length,
      diasDeAtraso: Math.max(0, diasEntre(vencimientoBase, hoy)),
    },
  };
}

/** Si la ventana de 24 h de WhatsApp está abierta con ese número (sin chat, cerrada). */
async function ventanaAbiertaCon(workspaceId: string, waId: string | null, ahora: Date): Promise<boolean> {
  if (!waId) return false;
  const chat = await prisma.fotofficeWaChat.findFirst({ where: { workspaceId, canal: "WHATSAPP", waId }, select: { ultimoEntranteEn: true } });
  return chat !== null && puedeResponderLibre(chat, ahora);
}

/**
 * Todo lo que hace falta para mostrar, corregir o mandar un reclamo ya guardado. Null si no existe.
 * Con la ventana abierta y texto, sale como texto; si no, como plantilla; sin WhatsApp, es para
 * copiar. El paso 3 es un llamado y no tiene entrada para Claude.
 */
export async function contextoDeCobranza(
  id: string,
  ahora: Date = new Date(),
): Promise<{
  fila: FilaCobranza; datos: DatosMensajeCobranza; entrada: EntradaCobranza | null; waId: string | null; ventanaAbierta: boolean; transferencia: DatosTransferencia;
  /** La plantilla de Meta que saldría fuera de la ventana (null en el paso 3). */
  plantilla: Plantilla | null;
  /**
   * Lo que se debe hoy de las cuotas del reclamo que ya vencieron (puede ser menos que `fila.montoArs`
   * si hubo un pago parcial o si se reprogramó una cuota a futuro).
   */
  saldoArs: number;
  /** El pedido se canceló: no se le reclama nada. */
  cancelado: boolean;
} | null> {
  const leida = await prisma.fotofficeCobranza.findUnique({ where: { id }, select: SELECT_FILA });
  if (!leida) return null;
  const fila = leerFila(leida as FilaLeida);
  const { workspaceId } = fila;
  const [pedidos, ajustes, estudio, aprendido] = await Promise.all([
    leerPedidos(workspaceId, [fila.pedidoId]),
    leerAjustesCobro(workspaceId),
    nombreDelEstudio(workspaceId),
    aprendidoDeCobranzas(workspaceId),
  ]);
  const p = pedidos.get(fila.pedidoId);
  if (!p) return null;
  const transferencia = datosTransferenciaPublicos(ajustes) ?? { alias: null, cbuCvu: null, titular: null, cuit: null, banco: null };
  const waId = await whatsappDelCliente(workspaceId, p.clientId, p.telefono);
  const ventanaAbierta = await ventanaAbiertaCon(workspaceId, waId, ahora);
  const hoy = diaYMinuto(ahora).fecha;
  const datos = contenidoDe(p, { ...fila, ventanaAbierta, sinWhatsapp: waId === null, transferencia, hoy });
  const entrada = fila.paso === 3 ? null : entradaDe(p, fila.paso, fila.vencimientoBase, hoy, estudio, aprendido);
  const plantilla = fila.paso === 3 ? null : plantillaDeCobranza(fila.paso, { nombre: p.nombreDePila, trabajo: p.trabajo, montoArs: fila.montoArs, datos: transferencia });
  // Una cuota que ya no está en el plan no se debe, ni una que se reprogramó para hoy o más adelante.
  const saldo = new Map(p.cuotas.filter((q) => q.dueDate < hoy).map((q) => [q.id, q.saldo]));
  const saldoArs = desdeCentavos(fila.cuotaIds.reduce((s, id) => s + aCentavos(saldo.get(id) ?? 0), 0));
  return { fila, datos, entrada, waId, ventanaAbierta, transferencia, plantilla, saldoArs, cancelado: p.cancelado };
}

/**
 * A qué chat de Telegram va un reclamo. El bot de agentes y los Telegram del equipo viven en el
 * espacio de los agentes (DNX Estudio): los reclamos de otro espacio quedan sólo en su «Mi día».
 */
export async function destinoDeCobranzas(workspaceId: string): Promise<{ token: string; chatId: string } | null> {
  return workspaceId === espacioDeLosAgentes() ? destinoDelAgente("COBRANZAS") : null;
}

/** Manda el reclamo con sus botones y lo anota (para entender después el botón o la respuesta). */
export async function mandarCobranza(
  fila: FilaCobranza,
  datos: DatosMensajeCobranza,
  destino: { token: string; chatId: string } | null,
  telegram: DepsTelegramApi = {},
): Promise<void> {
  if (!destino) return; // sin Telegram vinculado: queda sólo en «Mi día»
  const html = mensajeDeCobranza({ ...datos, version: fila.correcciones });
  const m = await mandarMensaje(destino.token, destino.chatId, html, tecladoDeCobranza(fila.id, fila.paso, { copiar: datos.via === "COPIAR" }), telegram);
  if (!m.ok) {
    console.error("[cobranzas] Telegram no aceptó el reclamo", { codigo: m.codigo });
    return;
  }
  await registrarMensaje({ workspaceId: fila.workspaceId, agente: "COBRANZAS", refId: fila.id, chatId: destino.chatId, messageId: Number(m.resultado.messageId), tipo: "PROPUESTA" });
}

/** PAGADA si ya no se debe nada de lo que reclamaba; si no, VENCIDA. */
function cierreDe(fila: FilaCobranza, p: PedidoParaCobrar | undefined): "PAGADA" | "VENCIDA" {
  const saldo = new Map((p?.cuotas ?? []).map((q) => [q.id, q.saldo]));
  // Una cuota que ya no está en el plan no se debe.
  return fila.cuotaIds.every((id) => (saldo.get(id) ?? 0) <= 0) ? "PAGADA" : "VENCIDA";
}

/**
 * Guarda la propuesta. Si choca con una de la misma clave (pedido, base, paso): si esa quedó PAGADA
 * (p. ej. se anuló el cobro y la deuda volvió), se reutiliza como nueva; si no, otra corrida ya la
 * armó y no se hace nada (null).
 */
async function guardarPropuesta(d: {
  workspaceId: string; pedidoId: string; paso: 1 | 2 | 3; vencimientoBase: string; cuotaIds: string[]; montoArs: number; texto: string; ahora: Date; venceEn: Date;
}): Promise<FilaCobranza | null> {
  const datos = { cuotaIds: d.cuotaIds, montoArs: pesosParaBase(d.montoArs), texto: d.texto, venceEn: d.venceEn, creadaEn: d.ahora };
  try {
    const f = await prisma.fotofficeCobranza.create({
      data: { workspaceId: d.workspaceId, pedidoId: d.pedidoId, paso: d.paso, vencimientoBase: fechaParaBase(d.vencimientoBase), ...datos },
      select: SELECT_FILA,
    });
    return leerFila(f as FilaLeida);
  } catch (e) {
    if ((e as { code?: unknown } | null)?.code !== "P2002") throw e;
  }
  const clave = { pedidoId: d.pedidoId, vencimientoBase: fechaParaBase(d.vencimientoBase), paso: d.paso };
  const r = await prisma.fotofficeCobranza.updateMany({
    where: { ...clave, estado: "PAGADA" },
    data: { ...datos, estado: "PENDIENTE", correcciones: 0, correccionesPedidas: [], error: null, via: null, resueltaEn: null, resueltaPor: null, avisoDaniel: null },
  });
  if (r.count === 0) return null;
  const f = await prisma.fotofficeCobranza.findFirst({ where: clave, select: SELECT_FILA });
  return f ? leerFila(f as FilaLeida) : null;
}

/** Los pedidos con alguna cuota vencida entre hoy − 90 días y ayer. */
async function pedidosConCuotasVencidas(workspaceId: string, hoy: string): Promise<string[]> {
  const cuotas = await prisma.fotofficePedidoCuota.findMany({
    where: { workspaceId, dueDate: { gte: fechaParaBase(sumarDias(hoy, -DIAS_HACIA_ATRAS)), lt: fechaParaBase(hoy) } },
    select: { pedidoId: true },
  });
  return [...new Set(cuotas.map((c) => c.pedidoId))];
}

/** Los pasos ya armados de cada pedido, para decidir el siguiente. */
async function historialDe(workspaceId: string, pedidoIds: string[]): Promise<Map<string, PasoAnterior[]>> {
  const leidos = await prisma.fotofficeCobranza.findMany({
    where: { workspaceId, pedidoId: { in: pedidoIds } },
    select: { id: true, pedidoId: true, paso: true, vencimientoBase: true, estado: true, resueltaEn: true, avisoDaniel: true },
  });
  const historial = new Map<string, PasoAnterior[]>();
  for (const h of leidos) {
    const lista = historial.get(h.pedidoId) ?? [];
    lista.push({
      id: h.id,
      paso: h.paso === 2 ? 2 : h.paso === 3 ? 3 : 1,
      vencimientoBase: fechaDeBase(h.vencimientoBase),
      estado: h.estado,
      resueltaEn: h.resueltaEn ? diaYMinuto(h.resueltaEn).fecha : null,
      avisoDaniel: h.avisoDaniel !== null,
    });
    historial.set(h.pedidoId, lista);
  }
  return historial;
}

export const AVISOS_COBRANZAS = {
  sinDatos: "Cargá los datos para transferir en Configuración → Presupuestos",
  esperandoMeta: "Esperando que Meta apruebe las plantillas de cobranza",
} as const;

/**
 * Lo que hoy frena al agente, para mostrárselo a quien responde por Cobranzas en «Mi día»: que
 * faltan los datos para transferir, o que hay pedidos a los que les toca un recordatorio o un
 * segundo aviso sin propuesta porque las plantillas de Meta todavía no están aprobadas. Nada con
 * los agentes apagados.
 */
export async function avisosDeCobranzas(workspaceId: string): Promise<string[]> {
  if (!(await agentesVigentesEn(workspaceId))) return [];
  if (!datosTransferenciaPublicos(await leerAjustesCobro(workspaceId))) return [AVISOS_COBRANZAS.sinDatos];
  if (plantillasAprobadas()) return [];
  const hoy = diaYMinuto(new Date()).fecha;
  const pedidos = await leerPedidos(workspaceId, await pedidosConCuotasVencidas(workspaceId, hoy));
  if (pedidos.size === 0) return [];
  const historial = await historialDe(workspaceId, [...pedidos.keys()]);
  // El paso 3 (llamar) se propone siempre: lo que espera a Meta son los recordatorios por WhatsApp.
  const esperando = [...pedidos.values()].some((p) => {
    if (p.cancelado) return false;
    const d = decidir(p.cuotas, historial.get(p.id) ?? [], hoy);
    return d.accion === "PROPONER" && d.paso !== 3;
  });
  return esperando ? [AVISOS_COBRANZAS.esperandoMeta] : [];
}

type Propuesta = {
  pedido: PedidoParaCobrar; paso: 1 | 2 | 3; vencimientoBase: string; cuotaIds: string[]; montoArs: number; ventanaAbierta: boolean;
  /** Sin WhatsApp: el texto (de Claude) se copia y se manda por otro lado. */
  sinWhatsapp: boolean;
};

/** Lo escribe Claude: un recordatorio con la ventana abierta o uno para copiar (sin WhatsApp). */
const loEscribeClaude = (p: Propuesta): p is Propuesta & { paso: 1 | 2 } => p.paso !== 3 && (p.ventanaAbierta || p.sinWhatsapp);

export async function prepararCobranzas(workspaceId: string, ahora: Date, deps: DepsCobranzas = {}): Promise<{ preparados: number; fallidos: number; avisos: number }> {
  const total = { preparados: 0, fallidos: 0, avisos: 0 };
  // 1. Sólo con agentes encendidos, alguien que responda por Cobranzas, WhatsApp real y datos para transferir.
  if (!(await agentesVigentesEn(workspaceId))) return total;
  if ((await responsableVigente(workspaceId, "COBRANZAS")) === null) return total;
  if ((await leerConexion(workspaceId)).modo !== "REAL") return total;
  const transferencia = datosTransferenciaPublicos(await leerAjustesCobro(workspaceId));
  if (!transferencia) return total;
  const conPlantillas = deps.plantillasAprobadas ?? plantillasAprobadas();
  const hoy = diaYMinuto(ahora).fecha;

  // 2. Los pendientes con 7 días de creados se vencen.
  await prisma.fotofficeCobranza.updateMany({
    where: { workspaceId, estado: "PENDIENTE", creadaEn: { lte: new Date(ahora.getTime() - DIAS_PARA_VENCER * UN_DIA_MS) } },
    data: { estado: "VENCIDA", resueltaEn: ahora },
  });

  // 3. Los pedidos con alguna cuota vencida en los últimos 90 días, y los que tienen un pendiente.
  const [conVencidas, pendientesLeidos] = await Promise.all([
    pedidosConCuotasVencidas(workspaceId, hoy),
    prisma.fotofficeCobranza.findMany({ where: { workspaceId, estado: "PENDIENTE" }, select: SELECT_FILA }),
  ]);
  const pendientes = pendientesLeidos.map((f) => leerFila(f as FilaLeida));
  const pedidos = await leerPedidos(workspaceId, [...new Set([...conVencidas, ...pendientes.map((f) => f.pedidoId)])]);

  // 4. Los pendientes que ya no corresponden (se pagó, cambió la base o se canceló el pedido) se cierran.
  for (const f of pendientes) {
    const reclamables = reclamablesDe(pedidos.get(f.pedidoId), hoy);
    if (reclamables.length > 0 && reclamables[0]!.dueDate === f.vencimientoBase) continue;
    await prisma.fotofficeCobranza.updateMany({ where: { id: f.id, estado: "PENDIENTE" }, data: { estado: cierreDe(f, pedidos.get(f.pedidoId)), resueltaEn: ahora } });
  }

  const historial = await historialDe(workspaceId, [...pedidos.keys()]);

  // De noche no se arma nada nuevo ni se le avisa a nadie (los cierres de arriba sí corren).
  if (!enHorarioDeAvisos(ahora)) return total;

  // 5. Qué le toca a cada pedido.
  const candidatas: Omit<Propuesta, "ventanaAbierta" | "sinWhatsapp">[] = [];
  const avisos: { pedido: PedidoParaCobrar; cobranzaId: string }[] = [];
  for (const p of pedidos.values()) {
    if (p.cancelado || p.alRetirar) continue;
    const d = decidir(p.cuotas, historial.get(p.id) ?? [], hoy, p.noAntesDe);
    if (d.accion === "PROPONER") candidatas.push({ pedido: p, paso: d.paso, vencimientoBase: d.vencimientoBase, cuotaIds: d.cuotaIds, montoArs: d.montoArs });
    else if (d.accion === "AVISAR_DANIEL") avisos.push({ pedido: p, cobranzaId: d.cobranzaId });
  }
  candidatas.sort((a, b) => a.vencimientoBase.localeCompare(b.vencimientoBase) || a.pedido.id.localeCompare(b.pedido.id));

  // 6. Las propuestas: primero las más atrasadas, hasta 10 por día contando las de corridas
  //    anteriores. Fuera de la ventana sólo si Meta aprobó las plantillas (las que no se pueden
  //    mandar no ocupan lugar de las que sí); sin WhatsApp, siempre (son para copiar).
  const creadasHoy = await prisma.fotofficeCobranza.count({ where: { workspaceId, creadaEn: { gte: medianocheArgentina(hoy) } } });
  const lugares = Math.max(0, COBRANZAS_POR_CORRIDA - creadasHoy);
  const propuestas: Propuesta[] = [];
  for (const c of candidatas) {
    if (propuestas.length >= lugares) break;
    if (c.paso === 3) {
      propuestas.push({ ...c, ventanaAbierta: false, sinWhatsapp: false });
      continue;
    }
    const waId = await whatsappDelCliente(workspaceId, c.pedido.clientId, c.pedido.telefono);
    const ventanaAbierta = await ventanaAbiertaCon(workspaceId, waId, ahora);
    if (waId !== null && !ventanaAbierta && !conPlantillas) continue;
    propuestas.push({ ...c, ventanaAbierta, sinWhatsapp: waId === null });
  }

  if (propuestas.length > 0) {
    const necesitaClaude = propuestas.some(loEscribeClaude);
    const [estudio, aprendido, responsable] = await Promise.all([
      nombreDelEstudio(workspaceId),
      necesitaClaude ? aprendidoDeCobranzas(workspaceId) : Promise.resolve({ correcciones: [], aprobados: [] }),
      responsableDe(workspaceId, "COBRANZAS"),
    ]);
    const plazoMs = (responsable.plazoHoras ?? PLAZO_HORAS_POR_OMISION) * HORA_MS;
    const redactar = deps.redactar ?? redactorDeCobranzas(deps.claude);
    const reloj = deps.claude?.ahora ?? Date.now;
    const hasta = finDeRedaccion(deps.limite, reloj(), TIEMPO_DE_REDACCION_MS);
    const destino = await destinoDeCobranzas(workspaceId);

    for (const pr of propuestas) {
      let texto = "";
      if (loEscribeClaude(pr)) {
        // Sin tiempo no se guarda sin texto: queda para la corrida siguiente.
        if (!hayTiempoParaRedactar(deps.limite, reloj())) continue;
        const r = await redactar(entradaDe(pr.pedido, pr.paso, pr.vencimientoBase, hoy, estudio, aprendido), hasta);
        // Si Claude falla no se guarda nada: la corrida siguiente lo vuelve a intentar.
        if (!r.ok) {
          total.fallidos++;
          console.error("[cobranzas] Claude no pudo escribir un reclamo", { motivo: r.motivo });
          continue;
        }
        texto = r.texto;
      }
      let fila: FilaCobranza | null;
      try {
        fila = await guardarPropuesta({
          workspaceId, pedidoId: pr.pedido.id, paso: pr.paso, vencimientoBase: pr.vencimientoBase, cuotaIds: pr.cuotaIds, montoArs: pr.montoArs,
          texto, ahora, venceEn: new Date(ahora.getTime() + plazoMs),
        });
      } catch (e) {
        total.fallidos++;
        console.error("[cobranzas] no se pudo guardar un reclamo", { codigo: (e as { code?: unknown } | null)?.code ?? "desconocido" });
        continue;
      }
      // Otra corrida lo guardó mientras tanto: ya está.
      if (!fila) continue;
      const datos = contenidoDe(pr.pedido, { ...fila, ventanaAbierta: pr.ventanaAbierta, sinWhatsapp: pr.sinWhatsapp, transferencia, hoy });
      await mandarCobranza(fila, datos, destino, deps.telegram);
      total.preparados++;
    }
  }

  // 7. Después del llamado, si la deuda sigue, se le avisa a Daniel una sola vez.
  if (avisos.length > 0) {
    const daniel = workspaceId === espacioDeLosAgentes() ? await destinoAgentes() : null;
    for (const a of avisos) {
      const marcado = await prisma.fotofficeCobranza.updateMany({ where: { id: a.cobranzaId, avisoDaniel: null }, data: { avisoDaniel: ahora } });
      if (marcado.count === 0) continue;
      total.avisos++;
      if (!daniel) continue;
      const deuda = desdeCentavos(reclamablesDe(a.pedido, hoy).reduce((s, q) => s + aCentavos(q.saldo), 0));
      const texto = `⚠️ ${escaparHtml(a.pedido.nombre)} sigue debiendo ${montoCobranza(deuda)} del pedido N° ${escaparHtml(a.pedido.number)} después del llamado. Conviene que hables vos.`;
      const m = await mandarMensaje(daniel.token, daniel.chatId, texto, null, deps.telegram);
      if (!m.ok) console.error("[cobranzas] Telegram no aceptó el aviso a Daniel", { codigo: m.codigo });
    }
  }
  return total;
}
