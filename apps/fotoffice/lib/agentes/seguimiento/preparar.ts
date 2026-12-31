import "server-only";
import { prisma } from "@repo/db";
import type { Plantilla } from "../../bandeja/plantilla-meta";
import { leerConexion } from "../../bandeja/conexion";
import { puedeResponderLibre } from "../../bandeja/reglas";
import { whatsappDelCliente } from "../../bandeja/whatsapp-del-cliente";
import { ESTADOS_CAPTACION } from "../../circuitos/constantes";
import { puedeSerResponsable } from "../../consultas/ajustes";
import { contarDisponibles, sinTomarParaSeguir, tomasActivas } from "../../consultas/disponibles";
import { duenaDe, nombreDePersona, puedeSerDuena } from "../../consultas/duena";
import { diaYMinuto } from "../../equipo/fechas";
import { nombreDeContacto } from "../../pedidos/nombre-contacto";
import { resolverClaveDeEnlace, tokenDeVersion, urlDelPresupuesto } from "../../presupuestos/enlace";
import { textoDeFecha, vencio } from "../../presupuestos/estados";
import type { DepsTelegramApi } from "../../telegram/api";
import { chatDePersona, mandarMensaje, registrarMensaje, responsableVigente } from "../canal";
import type { DepsClaude } from "../claude";
import { enHorarioDeAvisos, finDeRedaccion, hayTiempoParaRedactar } from "../horario";
import { responsableDe } from "../responsables";
import { listaDeTextos, nombreDelEstudio } from "../saludos/preparar";
import { seguimientoEncendido } from "./encendido";
import { decidir, DIAS_HACIA_ATRAS, DIAS_PARA_VENCER, type PasoAnterior } from "./escalera";
import { mensajeDeSeguimiento, notaDeContesto, plantillaDeSeguimiento, tecladoDeSeguimiento, textoParaEnviar, type DatosMensajeSeguimiento } from "./mensaje";
import type { Aprendido, EntradaSeguimiento } from "./prompt";
import { redactorDeSeguimiento, type RedactarSeguimiento } from "./redactor";

/**
 * El agente «Seguimiento de consultas»: una vez por día arma, para cada consulta con dueña y
 * presupuesto enviado sin respuesta, el paso de la escalera que le toca (seguimiento, segundo
 * seguimiento o «¿la damos por perdida?») y se lo pasa por Telegram a la dueña de esa consulta (o
 * queda en su «Mi día»). Nada sale solo: al aprobarlo se manda por la Bandeja (ver `resolver.ts`).
 * Las consultas sin dueña que nadie tomó en `DIAS_SIN_TOMAR` días entran en la misma escalera: la
 * propuesta va a la responsable del agente (su userId queda en `duenaUserId`) y la consulta sigue
 * sin dueña, para que cualquiera pueda tomarla. No se reparten.
 * Claude escribe sólo con la ventana de 24 h abierta; el enlace al presupuesto lo agrega este código.
 * Lo corre el cron de «Mi día».
 */

/** Tope de propuestas nuevas por día (argentino) y espacio, sumando todas las corridas (el cron corre cada 15 min). */
export const SEGUIMIENTOS_POR_CORRIDA = 15;
const PLAZO_HORAS_POR_OMISION = 48;
/** Tiempo para redactar todos los seguimientos de una corrida (el cron tiene 300 s en total). */
const TIEMPO_DE_REDACCION_MS = 120_000;
const UN_DIA_MS = 86_400_000;
const HORA_MS = 3_600_000;
/** Los presupuestos que sigue el agente: enviados o vistos, aunque estén vencidos (por fecha o ya marcados VENCIDO). */
export const ESTADOS_SEGUIDOS = new Set(["ENVIADO", "VISTO", "VENCIDO"]);
/** El texto fijo entre el cliente y la dueña en la nota de `notaDeContesto`. */
const MEDIO_DE_LA_NOTA = " contestó el seguimiento: pasa a ";

export type DepsAgenteSeguimiento = {
  /** Por omisión, Claude (con `claude`). */
  redactar?: RedactarSeguimiento;
  claude?: DepsClaude;
  telegram?: DepsTelegramApi;
  /** El momento (ms) en que termina la corrida del cron, compartido por los agentes. */
  limite?: number;
  /** Por omisión, `plantilla2Aprobada()`. */
  plantilla2Aprobada?: boolean;
};

/** Meta ya aprobó `segundo_seguimiento_cotizacion`: el paso 2 se puede proponer fuera de la ventana de 24 h. */
export function plantilla2Aprobada(): boolean {
  return process.env.FOTOFFICE_SEGUIMIENTO_PLANTILLA_2 === "1";
}

/** Una fila de `FotofficeSeguimiento` ya leída. */
export type FilaSeguimiento = {
  id: string;
  workspaceId: string;
  consultaLeadId: string;
  presupuestoId: string;
  versionId: string;
  duenaUserId: number;
  paso: 1 | 2 | 3;
  texto: string;
  estado: string;
  correcciones: number;
  venceEn: Date;
};

const SELECT_FILA = {
  id: true, workspaceId: true, consultaLeadId: true, presupuestoId: true, versionId: true, duenaUserId: true, paso: true, texto: true,
  estado: true, correcciones: true, venceEn: true,
} as const;

const pasoDe = (n: number): 1 | 2 | 3 => (n === 2 ? 2 : n === 3 ? 3 : 1);

function leerFila(f: Omit<FilaSeguimiento, "paso"> & { paso: number }): FilaSeguimiento {
  return { ...f, paso: pasoDe(f.paso) };
}

/** Meta rechaza saltos de línea en los parámetros de plantilla. */
const enUnaLinea = (s: string) => s.replace(/\s+/g, " ").trim();
/** "AAAA-MM-DD" → "dd/mm". */
const diaMes = (dia: string) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;
/** El día "AAAA-MM-DD" como columna `@db.Date` (medianoche UTC). */
const fechaParaBase = (dia: string) => new Date(`${dia}T00:00:00.000Z`);

// --- Lectura de las consultas -----------------------------------------------------------------------

/** El presupuesto más reciente de una consulta, con su versión vigente enviada. */
type PresupuestoDelCaso = {
  id: string;
  versionId: string;
  status: string;
  validUntil: Date | null;
  /** Aceptado o con pedido. */
  senado: boolean;
  enviadoEn: Date;
  primeraVista: Date | null;
  vistas: number;
  opcionMasElegida: string | null;
};

/** Una consulta con todo lo que hace falta para decidir y escribir su seguimiento. */
type Caso = {
  leadId: string;
  clientId: string;
  /** Null si no tiene o si está a nombre del dueño del espacio. */
  duenaUserId: number | null;
  abierta: boolean;
  /** Creada en los últimos 90 días. */
  reciente: boolean;
  /** "AAAA-MM-DD" (hora argentina). */
  fechaEvento: string | null;
  nombre: string;
  /** Para la plantilla: el nombre de pila o la razón social (null si no hay). */
  nombreDePila: string | null;
  categoria: string;
  telefono: string | null;
  correo: string | null;
  presupuesto: PresupuestoDelCaso | null;
  /** Hubo un ENTRANTE del cliente después del envío del presupuesto o del último seguimiento enviado. */
  respondio: boolean;
};

/** El nombre de la opción marcada «la más elegida» en `totals.alternativas`, si hay. */
function opcionMasElegidaDe(totals: unknown): string | null {
  const alternativas = (totals as { alternativas?: unknown } | null)?.alternativas;
  if (!Array.isArray(alternativas)) return null;
  for (const a of alternativas) {
    const { nombre, masElegida } = (a ?? {}) as { nombre?: unknown; masElegida?: unknown };
    if (masElegida === true && typeof nombre === "string" && enUnaLinea(nombre)) return enUnaLinea(nombre);
  }
  return null;
}

/**
 * Por consulta, su presupuesto más reciente en cualquier estado: ese es el que manda (después se
 * evalúa si sigue abierto). Lo usan el agente y el resumen de los lunes.
 */
export async function presupuestosMasRecientes(workspaceId: string, leadIds: string[]) {
  const presupuestos = await prisma.fotofficePresupuesto.findMany({
    where: { workspaceId, consultaLeadId: { in: leadIds } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { id: true, consultaLeadId: true, status: true, currentVersionId: true, acceptedVersionId: true, validUntil: true },
  });
  const porConsulta = new Map<string, (typeof presupuestos)[number]>();
  for (const p of presupuestos) if (!porConsulta.has(p.consultaLeadId)) porConsulta.set(p.consultaLeadId, p);
  return porConsulta;
}

/**
 * Las consultas de `leadIds`, o (sin ellos) todas las de los últimos 90 días que tienen dueña
 * (de una persona si se pasa `duenaUserId`). Trae también las que ya no cumplen: `sigue` decide.
 */
async function leerCasos(workspaceId: string, ahora: Date, filtro: { leadIds?: string[]; duenaUserId?: number } = {}): Promise<Map<string, Caso>> {
  const casos = new Map<string, Caso>();
  const desde = new Date(ahora.getTime() - DIAS_HACIA_ATRAS * UN_DIA_MS);
  const consultas = await prisma.fotofficeConsulta.findMany({
    where: filtro.leadIds
      ? { workspaceId, leadId: { in: filtro.leadIds } }
      : { workspaceId, createdAt: { gte: desde }, vendedoraUserId: filtro.duenaUserId ?? { not: null } },
    select: { leadId: true, clientId: true, categoryId: true, eventStartsAt: true, vendedoraUserId: true, createdAt: true },
  });
  if (consultas.length === 0) return casos;
  const leadIds = consultas.map((c) => c.leadId);
  const clientIds = [...new Set(consultas.map((c) => c.clientId))];

  const [duenos, leads, clientes, categorias, presupuestoDe, enviados, chats] = await Promise.all([
    prisma.workspaceMembership.findMany({ where: { workspaceId, role: "WORKSPACE_OWNER" }, select: { userId: true } }),
    prisma.serviceSalesLead.findMany({ where: { workspaceId, id: { in: leadIds } }, select: { id: true, name: true, email: true, status: true, eventDate: true } }),
    prisma.client.findMany({
      where: { workspaceId, id: { in: clientIds } },
      select: { id: true, firstName: true, lastName: true, businessName: true, phone: true, email: true },
    }),
    prisma.fotofficeConsultaCategoria.findMany({ where: { workspaceId, id: { in: [...new Set(consultas.map((c) => c.categoryId))] } }, select: { id: true, name: true } }),
    presupuestosMasRecientes(workspaceId, leadIds),
    prisma.fotofficeSeguimiento.findMany({ where: { workspaceId, consultaLeadId: { in: leadIds }, estado: "ENVIADA" }, select: { consultaLeadId: true, resueltaEn: true } }),
    prisma.fotofficeWaChat.findMany({ where: { workspaceId, clientId: { in: clientIds } }, select: { id: true, clientId: true } }),
  ]);
  const duenosIds = new Set(duenos.map((d) => d.userId));
  const leadDe = new Map(leads.map((l) => [l.id, l]));
  const clienteDe = new Map(clientes.map((c) => [c.id, c]));
  const categoriaDe = new Map(categorias.map((c) => [c.id, c.name]));
  const ultimoSeguimiento = new Map<string, Date>();
  for (const s of enviados) {
    if (!s.resueltaEn) continue;
    const antes = ultimoSeguimiento.get(s.consultaLeadId);
    if (!antes || s.resueltaEn > antes) ultimoSeguimiento.set(s.consultaLeadId, s.resueltaEn);
  }

  const elegidos = [...presupuestoDe.values()];
  const versionIds = elegidos.flatMap((p) => (p.currentVersionId ? [p.currentVersionId] : []));
  const [versiones, vistas, pedidos] = await Promise.all([
    prisma.fotofficePresupuestoVersion.findMany({ where: { workspaceId, id: { in: versionIds } }, select: { id: true, sentAt: true, totals: true } }),
    prisma.fotofficePresupuestoVista.findMany({ where: { workspaceId, versionId: { in: versionIds } }, select: { versionId: true, viewedAt: true } }),
    prisma.fotofficePedido.findMany({ where: { workspaceId, presupuestoId: { in: elegidos.map((p) => p.id) } }, select: { presupuestoId: true } }),
  ]);
  const versionDe = new Map(versiones.map((v) => [v.id, v]));
  const conPedido = new Set((pedidos as { presupuestoId: string | null }[]).map((p) => p.presupuestoId));

  for (const c of consultas) {
    const lead = leadDe.get(c.leadId);
    if (!lead) continue;
    const cliente = clienteDe.get(c.clientId) ?? null;
    const p = presupuestoDe.get(c.leadId);
    const version = p?.currentVersionId ? versionDe.get(p.currentVersionId) : undefined;
    let presupuesto: PresupuestoDelCaso | null = null;
    if (p && version?.sentAt) {
      const deLaVersion = vistas.filter((v) => v.versionId === version.id).map((v) => v.viewedAt);
      presupuesto = {
        id: p.id,
        versionId: version.id,
        status: p.status,
        validUntil: p.validUntil,
        senado: p.status === "ACEPTADO" || p.acceptedVersionId !== null || conPedido.has(p.id),
        enviadoEn: version.sentAt,
        primeraVista: deLaVersion.length ? new Date(Math.min(...deLaVersion.map((d) => d.getTime()))) : null,
        vistas: deLaVersion.length,
        opcionMasElegida: opcionMasElegidaDe(version.totals),
      };
    }
    const nombre = enUnaLinea(nombreDeContacto(cliente));
    casos.set(c.leadId, {
      leadId: c.leadId,
      clientId: c.clientId,
      duenaUserId: c.vendedoraUserId !== null && !duenosIds.has(c.vendedoraUserId) ? c.vendedoraUserId : null,
      abierta: (ESTADOS_CAPTACION as readonly string[]).includes(lead.status),
      reciente: c.createdAt >= desde,
      fechaEvento: c.eventStartsAt ? diaYMinuto(c.eventStartsAt).fecha : lead.eventDate ? lead.eventDate.toISOString().slice(0, 10) : null,
      nombre: nombre === "Sin nombre" && lead.name.trim() ? enUnaLinea(lead.name) : nombre,
      nombreDePila: enUnaLinea(cliente?.firstName ?? "") || enUnaLinea(cliente?.businessName ?? "") || null,
      categoria: categoriaDe.get(c.categoryId) ?? "Sin categoría",
      telefono: cliente?.phone?.trim() || null,
      correo: cliente?.email?.trim() || lead.email?.trim() || null,
      presupuesto,
      respondio: false,
    });
  }

  // ¿Escribió el cliente después del envío o del último seguimiento enviado? Un mensaje por consulta.
  for (const caso of casos.values()) {
    if (!caso.presupuesto) continue;
    const seguimiento = ultimoSeguimiento.get(caso.leadId);
    const desdeEnvio = seguimiento && seguimiento > caso.presupuesto.enviadoEn ? seguimiento : caso.presupuesto.enviadoEn;
    const chatIds = chats.filter((ch) => ch.clientId === caso.clientId).map((ch) => ch.id);
    if (chatIds.length === 0) continue;
    const entrante = await prisma.fotofficeWaMensaje.findFirst({ where: { workspaceId, chatId: { in: chatIds }, direccion: "ENTRANTE", createdAt: { gt: desdeEnvio } }, select: { id: true } });
    caso.respondio = entrante !== null;
  }
  return casos;
}

/**
 * Una consulta que el agente sigue. `duenaUserId`: a quién se le propone (la dueña o, si no tiene,
 * la responsable del agente); `sinDuena`: la consulta no tiene dueña.
 */
type Seguida = Caso & { duenaUserId: number; presupuesto: PresupuestoDelCaso; sinDuena: boolean };

/** Todo lo de la escalera menos la dueña: abierta, reciente, evento por venir y presupuesto sin respuesta. */
function seguible(c: Caso, hoy: string): c is Caso & { presupuesto: PresupuestoDelCaso } {
  return (
    c.abierta && c.reciente && (c.fechaEvento === null || c.fechaEvento >= hoy) && c.presupuesto !== null &&
    ESTADOS_SEGUIDOS.has(c.presupuesto.status) && !c.presupuesto.senado && !c.respondio
  );
}

/** ¿La sigue el agente con su dueña? (ver Global Constraints del plan). */
function sigue(c: Caso, hoy: string): c is Seguida {
  return c.duenaUserId !== null && seguible(c, hoy);
}

/**
 * ¿Quién tiene la consulta de una propuesta? `sinDuena`: no tiene dueña; `tomada`: ya la tomó
 * alguien que no es a quien se le propuso (otra dueña o, si sigue sin dueña, una venta tomada en la
 * Bandeja). Una propuesta tomada ya no vale: la dueña nueva recibe las suyas por el camino normal.
 */
export async function quienTieneLaConsulta(workspaceId: string, leadId: string, propuestaA: number): Promise<{ sinDuena: boolean; tomada: boolean }> {
  const duena = await duenaDe(prisma, workspaceId, leadId);
  if (duena !== null) return { sinDuena: false, tomada: duena !== propuestaA };
  const c = await prisma.fotofficeConsulta.findFirst({ where: { workspaceId, leadId }, select: { clientId: true } });
  const tomada = c ? (await tomasActivas(prisma, workspaceId, [c.clientId])).length > 0 : false;
  return { sinDuena: true, tomada };
}

/** Los pasos ya armados de cada consulta, para decidir el siguiente (días en hora argentina). */
async function historialDe(workspaceId: string, leadIds: string[]): Promise<Map<string, PasoAnterior[]>> {
  const leidos = await prisma.fotofficeSeguimiento.findMany({
    where: { workspaceId, consultaLeadId: { in: leadIds } },
    select: { id: true, consultaLeadId: true, versionId: true, paso: true, estado: true, resueltaEn: true },
  });
  const historial = new Map<string, PasoAnterior[]>();
  for (const h of leidos) {
    const lista = historial.get(h.consultaLeadId) ?? [];
    lista.push({ id: h.id, versionId: h.versionId, paso: pasoDe(h.paso), estado: h.estado, resueltaEn: h.resueltaEn ? diaYMinuto(h.resueltaEn).fecha : null });
    historial.set(h.consultaLeadId, lista);
  }
  return historial;
}

/** El paso que le toca hoy a una consulta que el agente sigue (null si ninguno). */
function pasoQueToca(c: Caso & { presupuesto: PresupuestoDelCaso }, historial: PasoAnterior[], hoy: string): 1 | 2 | 3 | null {
  const d = decidir(
    {
      versionId: c.presupuesto.versionId,
      enviadoEl: diaYMinuto(c.presupuesto.enviadoEn).fecha,
      primeraVista: c.presupuesto.primeraVista ? diaYMinuto(c.presupuesto.primeraVista).fecha : null,
      respondioDespues: c.respondio,
    },
    historial,
    hoy,
  );
  return d.accion === "PROPONER" ? d.paso : null;
}

// --- Enlace, ventana y contenido ----------------------------------------------------------------------

type Enlaces = { url: string; ruta: string };

/**
 * Cómo armar el enlace a una versión: la dirección completa (para el texto) y la ruta que va en el
 * botón de la plantilla ("w/<slug>/presupuesto/<token>", como la Bandeja). Null si falta la clave o
 * el sitio público del estudio.
 */
async function armadorDeEnlaces(workspaceId: string): Promise<((versionId: string) => Enlaces) | null> {
  const clave = resolverClaveDeEnlace();
  if (!clave) return null;
  const [marca, dominio] = await Promise.all([
    prisma.fotofficeWorkspaceBranding.findUnique({ where: { workspaceId }, select: { publicSlug: true } }),
    prisma.fotofficeWorkspaceDomain.findUnique({ where: { workspaceId }, select: { domain: true, status: true } }),
  ]);
  const slug = marca?.publicSlug?.trim();
  if (!slug) return null;
  const sitio = { slug, customDomain: dominio?.status === "CONNECTED" ? dominio.domain.trim() || null : null };
  const origen = (process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || "").replace(/\/+$/, "");
  if (!urlDelPresupuesto({ ...sitio, appOrigin: origen, token: "x" })) return null;
  return (versionId) => {
    const token = tokenDeVersion(versionId, clave);
    return {
      url: urlDelPresupuesto({ ...sitio, appOrigin: origen, token })!,
      ruta: `w/${encodeURIComponent(slug)}/presupuesto/${encodeURIComponent(token)}`,
    };
  };
}

/** Si la ventana de 24 h de WhatsApp está abierta con ese número (sin chat, cerrada). */
async function ventanaAbiertaCon(workspaceId: string, waId: string | null, ahora: Date): Promise<boolean> {
  if (!waId) return false;
  const chat = await prisma.fotofficeWaChat.findFirst({ where: { workspaceId, canal: "WHATSAPP", waId }, select: { ultimoEntranteEn: true } });
  return chat !== null && puedeResponderLibre(chat, ahora);
}

/** La plantilla de Meta con sus valores puestos, para que quien aprueba vea qué va a salir. */
export function plantillaComoTexto(p: Plantilla, url: string): string {
  const [nombre, tipo] = p.cuerpo;
  return [`Plantilla de Meta «${p.nombre}» con estos datos:`, `Nombre: ${nombre}`, `Tipo de evento: ${tipo}`, `Botón: ${url}`].join("\n");
}

/** El texto fijo para copiar y mandar a mano cuando no lo escribió Claude. */
export function textoParaCopiar(nombreDePila: string | null, url: string): string {
  return `${nombreDePila ? `Hola ${nombreDePila}` : "Hola"}, te dejo el presupuesto: ${url}`;
}

/**
 * Por dónde saldría y qué se muestra. Paso 3: una pregunta, sin mensaje. Ventana abierta y texto:
 * el texto con el enlace. Ventana cerrada con WhatsApp: la plantilla (si hay nombre). Sin eso, por
 * correo si hay; si no, para copiar.
 */
function contenidoDe(
  c: Caso & { presupuesto: PresupuestoDelCaso },
  x: { paso: 1 | 2 | 3; texto: string; ventanaAbierta: boolean; waId: string | null; enlaces: Enlaces; ahora: Date; version: number; sinDuena: boolean },
): DatosMensajeSeguimiento {
  const vencidoEl = vencio(c.presupuesto.validUntil, x.ahora) ? textoDeFecha(c.presupuesto.validUntil) : null;
  const base = {
    paso: x.paso, nombre: c.nombre, categoria: c.categoria, fechaEvento: c.fechaEvento, vio: c.presupuesto.primeraVista !== null, vencidoEl, version: x.version,
    ...(x.sinDuena ? { sinDuena: true } : {}),
  };
  if (x.paso === 3) return { ...base, via: "PREGUNTA", contenido: "" };
  if (x.ventanaAbierta && x.texto) return { ...base, via: "TEXTO", contenido: textoParaEnviar(x.texto, x.enlaces.url) };
  const plantilla = plantillaDeSeguimiento(x.paso, { nombre: c.nombreDePila, categoria: c.categoria, rutaPresupuesto: x.enlaces.ruta });
  if (x.waId && plantilla) return { ...base, via: "PLANTILLA", contenido: plantillaComoTexto(plantilla, x.enlaces.url) };
  if (c.correo) return { ...base, via: "CORREO", contenido: `Correo de seguimiento a ${c.correo} con el enlace al presupuesto:\n${x.enlaces.url}` };
  return { ...base, via: "COPIA", contenido: x.texto ? textoParaEnviar(x.texto, x.enlaces.url) : textoParaCopiar(c.nombreDePila, x.enlaces.url) };
}

/** Las últimas 10 correcciones pedidas a seguimientos del espacio (la más nueva primero) y los últimos 3 textos enviados. */
export async function aprendidoDeSeguimiento(workspaceId: string): Promise<Aprendido> {
  const [corregidos, enviados] = await Promise.all([
    prisma.fotofficeSeguimiento.findMany({
      where: { workspaceId, correcciones: { gt: 0 } },
      select: { correccionesPedidas: true },
      orderBy: [{ creadaEn: "desc" }, { id: "desc" }],
      take: 10,
    }),
    prisma.fotofficeSeguimiento.findMany({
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

/** Lo que se le pasa a Claude para escribir (o corregir) el seguimiento. */
function entradaDe(c: Caso & { presupuesto: PresupuestoDelCaso }, paso: 1 | 2, estudio: string, aprendido: Aprendido): EntradaSeguimiento {
  return {
    estudio,
    aprendido,
    datos: { paso, nombre: c.nombre, categoria: c.categoria, fechaEvento: c.fechaEvento, vistas: c.presupuesto.vistas, opcionMasElegida: c.presupuesto.opcionMasElegida },
  };
}

/**
 * Todo lo que hace falta para mostrar, corregir o mandar un seguimiento ya guardado. Null si no
 * existe, si ya no está la consulta o si no se puede armar el enlace al presupuesto.
 * `vigente.abierta`: la consulta sigue abierta y el presupuesto vigente sigue siendo esa versión,
 * enviada o vista; `senada`: el presupuesto se aceptó o tiene pedido; `respondio`: el cliente
 * escribió después del envío o del último seguimiento enviado.
 */
export async function contextoDeSeguimiento(
  id: string,
  ahora: Date = new Date(),
): Promise<{
  fila: FilaSeguimiento; datos: DatosMensajeSeguimiento; entrada: EntradaSeguimiento | null; waId: string | null; correo: string | null; ventanaAbierta: boolean;
  vencido: boolean; urlPresupuesto: string; rutaPresupuesto: string;
  /** `tomada`: la consulta ya la tiene otra persona (ver `quienTieneLaConsulta`): la propuesta ya no vale. */
  vigente: { abierta: boolean; respondio: boolean; senada: boolean; tomada: boolean };
  /** La consulta no tiene dueña: la propuesta es de la responsable del agente. */
  sinDuena: boolean;
  /** La plantilla de Meta del paso (null en el paso 3 o si falta el nombre). */
  plantilla: Plantilla | null;
  /** Lo que se copia si no sale solo: el texto de Claude con el enlace, o el texto fijo. */
  paraCopiar: string;
} | null> {
  const leida = await prisma.fotofficeSeguimiento.findUnique({ where: { id }, select: SELECT_FILA });
  if (!leida) return null;
  const fila = leerFila(leida);
  const { workspaceId } = fila;
  const [casos, armar] = await Promise.all([leerCasos(workspaceId, ahora, { leadIds: [fila.consultaLeadId] }), armadorDeEnlaces(workspaceId)]);
  const leido = casos.get(fila.consultaLeadId);
  if (!leido || !armar) return null;
  // Los datos del presupuesto de la fila (aunque ya haya otro más nuevo).
  const presupuesto = leido.presupuesto?.versionId === fila.versionId ? leido.presupuesto : await presupuestoDeLaFila(fila);
  if (!presupuesto) return null;
  const caso = { ...leido, presupuesto };
  const enlaces = armar(fila.versionId);
  const waId = await whatsappDelCliente(workspaceId, caso.clientId, caso.telefono);
  const ventanaAbierta = await ventanaAbiertaCon(workspaceId, waId, ahora);
  const quien = await quienTieneLaConsulta(workspaceId, fila.consultaLeadId, fila.duenaUserId);
  const datos = contenidoDe(caso, { paso: fila.paso, texto: fila.texto, ventanaAbierta, waId, enlaces, ahora, version: fila.correcciones, sinDuena: quien.sinDuena });
  let entrada: EntradaSeguimiento | null = null;
  if (fila.paso !== 3) {
    const [estudio, aprendido] = await Promise.all([nombreDelEstudio(workspaceId), aprendidoDeSeguimiento(workspaceId)]);
    entrada = entradaDe(caso, fila.paso, estudio, aprendido);
  }
  const plantilla = fila.paso === 3 ? null : plantillaDeSeguimiento(fila.paso, { nombre: caso.nombreDePila, categoria: caso.categoria, rutaPresupuesto: enlaces.ruta });
  const paraCopiar = fila.texto ? textoParaEnviar(fila.texto, enlaces.url) : textoParaCopiar(caso.nombreDePila, enlaces.url);
  return {
    fila, datos, entrada, waId, correo: caso.correo, ventanaAbierta, vencido: datos.vencidoEl !== null, urlPresupuesto: enlaces.url, rutaPresupuesto: enlaces.ruta,
    plantilla, paraCopiar, sinDuena: quien.sinDuena,
    vigente: {
      abierta: leido.abierta && leido.presupuesto?.versionId === fila.versionId && ESTADOS_SEGUIDOS.has(leido.presupuesto.status),
      respondio: leido.respondio,
      senada: leido.presupuesto?.senado ?? false,
      tomada: quien.tomada,
    },
  };
}

/** El presupuesto de una fila cuya versión ya no es la vigente (para mostrarla igual). */
async function presupuestoDeLaFila(fila: FilaSeguimiento): Promise<PresupuestoDelCaso | null> {
  const [p, v, vistas] = await Promise.all([
    prisma.fotofficePresupuesto.findFirst({ where: { id: fila.presupuestoId, workspaceId: fila.workspaceId }, select: { id: true, status: true, validUntil: true, acceptedVersionId: true } }),
    prisma.fotofficePresupuestoVersion.findFirst({ where: { id: fila.versionId, workspaceId: fila.workspaceId }, select: { sentAt: true, totals: true } }),
    prisma.fotofficePresupuestoVista.findMany({ where: { workspaceId: fila.workspaceId, versionId: fila.versionId }, select: { viewedAt: true } }),
  ]);
  if (!p || !v?.sentAt) return null;
  return {
    id: p.id, versionId: fila.versionId, status: p.status, validUntil: p.validUntil, senado: p.status === "ACEPTADO" || p.acceptedVersionId !== null,
    enviadoEn: v.sentAt, primeraVista: vistas.length ? new Date(Math.min(...vistas.map((x) => x.viewedAt.getTime()))) : null,
    vistas: vistas.length, opcionMasElegida: opcionMasElegidaDe(v.totals),
  };
}

/** Manda el seguimiento con sus botones a la dueña y lo anota (para entender después el botón o la respuesta). */
export async function mandarSeguimiento(
  fila: FilaSeguimiento,
  datos: DatosMensajeSeguimiento,
  destino: { token: string; chatId: string } | null,
  telegram: DepsTelegramApi = {},
): Promise<void> {
  if (!destino) return; // sin Telegram vinculado: queda sólo en «Mi día»
  const html = mensajeDeSeguimiento({ ...datos, version: fila.correcciones });
  const m = await mandarMensaje(destino.token, destino.chatId, html, tecladoDeSeguimiento(fila.id, fila.paso, { vencido: datos.vencidoEl !== null, via: datos.via }), telegram);
  if (!m.ok) {
    console.error("[seguimiento] Telegram no aceptó el seguimiento", { codigo: m.codigo });
    return;
  }
  await registrarMensaje({ workspaceId: fila.workspaceId, agente: "SEGUIMIENTO", refId: fila.id, chatId: destino.chatId, messageId: Number(m.resultado.messageId), tipo: "PROPUESTA" });
}

// --- La corrida diaria --------------------------------------------------------------------------------

type Propuesta = { caso: Seguida; paso: 1 | 2 | 3; waId: string | null; ventanaAbierta: boolean };

/** ¿Saldría por plantilla de Meta? (ventana cerrada, con WhatsApp y con nombre para la plantilla). */
function saldriaPorPlantilla(p: Pick<Propuesta, "caso" | "paso" | "waId" | "ventanaAbierta">): boolean {
  if (p.paso === 3 || p.ventanaAbierta || !p.waId) return false;
  return plantillaDeSeguimiento(p.paso, { nombre: p.caso.nombreDePila, categoria: p.caso.categoria, rutaPresupuesto: "x" }) !== null;
}

/** Primero los presupuestos vistos; después, los enviados hace más tiempo. */
function ordenDePropuesta(a: Caso & { presupuesto: PresupuestoDelCaso }, b: Caso & { presupuesto: PresupuestoDelCaso }): number {
  const vistoA = a.presupuesto.primeraVista ? 0 : 1;
  const vistoB = b.presupuesto.primeraVista ? 0 : 1;
  return vistoA - vistoB || a.presupuesto.enviadoEn.getTime() - b.presupuesto.enviadoEn.getTime() || a.leadId.localeCompare(b.leadId);
}

export async function prepararSeguimientos(workspaceId: string, ahora: Date, deps: DepsAgenteSeguimiento = {}): Promise<{ preparados: number; fallidos: number }> {
  const total = { preparados: 0, fallidos: 0 };
  // 1. Sólo con el agente encendido (su responsable vigente, Ruling 21) y WhatsApp real. La
  //    responsable es también quien aprueba los seguimientos de las consultas sin dueña.
  const responsableId = await responsableVigente(workspaceId, "SEGUIMIENTO");
  if (responsableId === null) return total;
  if ((await leerConexion(workspaceId)).modo !== "REAL") return total;
  const armar = await armadorDeEnlaces(workspaceId);
  if (!armar) {
    console.error("[seguimiento] no se puede armar el enlace a los presupuestos (falta la clave o el sitio)");
    return total;
  }
  const conPlantilla2 = deps.plantilla2Aprobada ?? plantilla2Aprobada();
  const hoy = diaYMinuto(ahora).fecha;

  // 2. Los pendientes con 7 días de creados se vencen; los que ya no corresponden se cierran.
  await prisma.fotofficeSeguimiento.updateMany({
    where: { workspaceId, estado: "PENDIENTE", creadaEn: { lte: new Date(ahora.getTime() - DIAS_PARA_VENCER * UN_DIA_MS) } },
    data: { estado: "VENCIDA", resueltaEn: ahora },
  });
  const pendientes = await prisma.fotofficeSeguimiento.findMany({
    where: { workspaceId, estado: "PENDIENTE" },
    select: { id: true, consultaLeadId: true, versionId: true, duenaUserId: true },
  });
  // Las sin dueña que el agente sigue (2 días o más, sin venta tomada en la Bandeja).
  const sinTomar = new Set(await sinTomarParaSeguir(workspaceId, ahora));
  if (pendientes.length > 0) {
    const deLosPendientes = await leerCasos(workspaceId, ahora, { leadIds: [...new Set(pendientes.map((p) => p.consultaLeadId))] });
    for (const f of pendientes) {
      const c = deLosPendientes.get(f.consultaLeadId);
      // Con dueña: sigue siendo de quien se le propuso. Sin dueña: nadie la tomó (si la tomaron, ya no vale).
      const vale = c && (c.duenaUserId !== null ? sigue(c, hoy) && c.duenaUserId === f.duenaUserId : seguible(c, hoy) && sinTomar.has(c.leadId));
      if (c && vale && c.presupuesto?.versionId === f.versionId) continue;
      await prisma.fotofficeSeguimiento.updateMany({ where: { id: f.id, estado: "PENDIENTE" }, data: { estado: "YA_NO_HACE_FALTA", resueltaEn: ahora } });
    }
  }

  // De noche no se arma nada nuevo ni se le avisa a nadie (los cierres de arriba sí corren).
  if (!enHorarioDeAvisos(ahora)) return total;

  // 3. Las consultas que sigue el agente y el paso que le toca a cada una.
  const siguen = [...(await leerCasos(workspaceId, ahora)).values()].filter((c): c is Seguida => sigue(c, hoy)).map((c): Seguida => ({ ...c, sinDuena: false }));
  // Una dueña que ya no puede serlo (se fue del equipo o perdió el permiso) no recibe propuestas.
  const puede = new Map<number, boolean>();
  for (const userId of new Set(siguen.map((c) => c.duenaUserId))) puede.set(userId, await puedeSerDuena(workspaceId, userId));
  // Las sin dueña se le proponen a la responsable del agente; la consulta sigue sin dueña.
  const sinDuena: Seguida[] =
    sinTomar.size === 0
      ? []
      : [...(await leerCasos(workspaceId, ahora, { leadIds: [...sinTomar] })).values()]
          .filter((c) => c.duenaUserId === null && seguible(c, hoy))
          .map((c) => ({ ...c, presupuesto: c.presupuesto!, duenaUserId: responsableId, sinDuena: true }));
  const candidatas = [...siguen.filter((c) => puede.get(c.duenaUserId)), ...sinDuena];
  if (candidatas.length === 0) return total;
  const historial = await historialDe(workspaceId, candidatas.map((c) => c.leadId));
  // Dentro del tope, primero las que tienen dueña (son la venta de alguien) y después las sin dueña.
  const conPaso = candidatas
    .map((caso) => ({ caso, paso: pasoQueToca(caso, historial.get(caso.leadId) ?? [], hoy) }))
    .filter((x): x is { caso: Seguida; paso: 1 | 2 | 3 } => x.paso !== null)
    .sort((a, b) => Number(a.caso.sinDuena) - Number(b.caso.sinDuena) || ordenDePropuesta(a.caso, b.caso));

  // 4. Hasta 15 por día contando las de corridas anteriores. El paso 2 que saldría por plantilla sin
  //    la plantilla aprobada no ocupa lugar.
  const creadasHoy = await prisma.fotofficeSeguimiento.count({ where: { workspaceId, dia: fechaParaBase(hoy) } });
  const lugares = Math.max(0, SEGUIMIENTOS_POR_CORRIDA - creadasHoy);
  const propuestas: Propuesta[] = [];
  for (const x of conPaso) {
    if (propuestas.length >= lugares) break;
    const waId = await whatsappDelCliente(workspaceId, x.caso.clientId, x.caso.telefono);
    const ventanaAbierta = await ventanaAbiertaCon(workspaceId, waId, ahora);
    const p = { ...x, waId, ventanaAbierta };
    if (x.paso === 2 && !conPlantilla2 && saldriaPorPlantilla(p)) continue;
    propuestas.push(p);
  }
  if (propuestas.length === 0) return total;

  const loEscribeClaude = (p: Propuesta) => p.paso !== 3 && p.ventanaAbierta;
  const [estudio, aprendido, responsable] = await Promise.all([
    nombreDelEstudio(workspaceId),
    propuestas.some(loEscribeClaude) ? aprendidoDeSeguimiento(workspaceId) : Promise.resolve({ correcciones: [], aprobados: [] }),
    responsableDe(workspaceId, "SEGUIMIENTO"),
  ]);
  const plazoMs = (responsable.plazoHoras ?? PLAZO_HORAS_POR_OMISION) * HORA_MS;
  const redactar = deps.redactar ?? redactorDeSeguimiento(deps.claude);
  const reloj = deps.claude?.ahora ?? Date.now;
  const hasta = finDeRedaccion(deps.limite, reloj(), TIEMPO_DE_REDACCION_MS);

  for (const pr of propuestas) {
    let texto = "";
    if (loEscribeClaude(pr)) {
      // Sin tiempo no se crea sin texto: queda para la corrida siguiente.
      if (!hayTiempoParaRedactar(deps.limite, reloj())) continue;
      const r = await redactar(entradaDe(pr.caso, pr.paso as 1 | 2, estudio, aprendido), hasta);
      // Si Claude falla no se guarda nada: la corrida siguiente lo vuelve a intentar.
      if (!r.ok) {
        total.fallidos++;
        console.error("[seguimiento] Claude no pudo escribir un seguimiento", { motivo: r.motivo });
        continue;
      }
      texto = r.texto;
    }
    let fila: FilaSeguimiento;
    try {
      const creada = await prisma.fotofficeSeguimiento.create({
        data: {
          workspaceId, consultaLeadId: pr.caso.leadId, presupuestoId: pr.caso.presupuesto.id, versionId: pr.caso.presupuesto.versionId,
          duenaUserId: pr.caso.duenaUserId, paso: pr.paso, texto, dia: fechaParaBase(hoy), venceEn: new Date(ahora.getTime() + plazoMs), creadaEn: ahora,
        },
        select: SELECT_FILA,
      });
      fila = leerFila(creada);
    } catch (e) {
      // Otra corrida la guardó mientras tanto: ya está.
      if ((e as { code?: unknown } | null)?.code === "P2002") continue;
      total.fallidos++;
      console.error("[seguimiento] no se pudo guardar un seguimiento", { codigo: (e as { code?: unknown } | null)?.code ?? "desconocido" });
      continue;
    }
    const datos = contenidoDe(pr.caso, {
      paso: pr.paso, texto, ventanaAbierta: pr.ventanaAbierta, waId: pr.waId, enlaces: armar(fila.versionId), ahora, version: 0, sinDuena: pr.caso.sinDuena,
    });
    await mandarSeguimiento(fila, datos, await chatDePersona(workspaceId, fila.duenaUserId), deps.telegram);
    total.preparados++;
  }
  return total;
}

// --- Avisos de «Mi día» -------------------------------------------------------------------------------

export const AVISOS_SEGUIMIENTO = {
  sinDuena: (n: number) =>
    n === 1 ? "Hay 1 consulta sin dueña: tomala en Consultas → Disponibles" : `Hay ${n} consultas sin dueña: tomalas en Consultas → Disponibles`,
  sinPresupuesto: (cliente: string, dia: string) => `Mandale presupuesto a ${cliente} (consulta del ${diaMes(dia)})`,
  contesto: (cliente: string) => `${cliente} contestó tu seguimiento`,
  esperandoMeta: "Esperando que Meta apruebe la plantilla del segundo seguimiento",
} as const;

/** Sus consultas abiertas de los últimos 90 días sin ningún presupuesto enviado (los borradores no cuentan). */
async function consultasSinPresupuesto(workspaceId: string, userId: number, ahora: Date): Promise<string[]> {
  const duena = await prisma.workspaceMembership.findFirst({ where: { workspaceId, userId, role: "WORKSPACE_OWNER" }, select: { userId: true } });
  if (duena) return []; // las consultas a nombre del dueño cuentan como «sin dueña»
  const consultas = await prisma.fotofficeConsulta.findMany({
    where: { workspaceId, vendedoraUserId: userId, createdAt: { gte: new Date(ahora.getTime() - DIAS_HACIA_ATRAS * UN_DIA_MS) } },
    orderBy: { createdAt: "asc" },
    select: { leadId: true, clientId: true, createdAt: true },
  });
  if (consultas.length === 0) return [];
  const leadIds = consultas.map((c) => c.leadId);
  const [leads, presupuestos, clientes] = await Promise.all([
    prisma.serviceSalesLead.findMany({ where: { workspaceId, id: { in: leadIds }, status: { in: [...ESTADOS_CAPTACION] } }, select: { id: true, name: true } }),
    prisma.fotofficePresupuesto.findMany({ where: { workspaceId, consultaLeadId: { in: leadIds }, status: { not: "BORRADOR" } }, select: { consultaLeadId: true } }),
    prisma.client.findMany({ where: { workspaceId, id: { in: consultas.map((c) => c.clientId) } }, select: { id: true, firstName: true, lastName: true, businessName: true } }),
  ]);
  const leadDe = new Map(leads.map((l) => [l.id, l]));
  const conPresupuesto = new Set(presupuestos.map((p) => p.consultaLeadId));
  const clienteDe = new Map(clientes.map((c) => [c.id, c]));
  return consultas.flatMap((c) => {
    const lead = leadDe.get(c.leadId);
    if (!lead || conPresupuesto.has(c.leadId)) return [];
    const cliente = clienteDe.get(c.clientId);
    const nombre = cliente ? enUnaLinea(nombreDeContacto(cliente)) : "Sin nombre";
    return [AVISOS_SEGUIMIENTO.sinPresupuesto(nombre === "Sin nombre" && lead.name.trim() ? enUnaLinea(lead.name) : nombre, diaYMinuto(c.createdAt).fecha)];
  });
}

/** Los clientes que contestaron su seguimiento en las últimas 24 h (por la nota que deja la Bandeja al pasarle el chat). */
async function clientesQueContestaron(workspaceId: string, userId: number, ahora: Date): Promise<string[]> {
  const duena = await nombreDePersona(userId);
  const notas = await prisma.fotofficeWaMensaje.findMany({
    where: { workspaceId, direccion: "SISTEMA", createdAt: { gte: new Date(ahora.getTime() - UN_DIA_MS) }, texto: { contains: `${MEDIO_DE_LA_NOTA}${duena}` } },
    orderBy: { createdAt: "asc" },
    select: { chatId: true, texto: true },
  });
  const porChat = new Map<string, string>();
  for (const n of notas) {
    const texto = n.texto ?? "";
    const corte = texto.indexOf(MEDIO_DE_LA_NOTA);
    if (corte <= 0) continue;
    const cliente = texto.slice(0, corte);
    if (notaDeContesto(cliente, duena) === texto) porChat.set(n.chatId, cliente);
  }
  return [...porChat.values()].map(AVISOS_SEGUIMIENTO.contesto);
}

/** ¿Tiene alguna consulta a la que le toca el paso 2 por plantilla, que Meta todavía no aprobó? */
async function esperaAMeta(workspaceId: string, userId: number, ahora: Date): Promise<boolean> {
  const hoy = diaYMinuto(ahora).fecha;
  const suyas = [...(await leerCasos(workspaceId, ahora, { duenaUserId: userId })).values()].filter((c): c is Seguida => sigue(c, hoy));
  if (suyas.length === 0) return false;
  const historial = await historialDe(workspaceId, suyas.map((c) => c.leadId));
  for (const caso of suyas) {
    if (pasoQueToca(caso, historial.get(caso.leadId) ?? [], hoy) !== 2) continue;
    const waId = await whatsappDelCliente(workspaceId, caso.clientId, caso.telefono);
    const ventanaAbierta = await ventanaAbiertaCon(workspaceId, waId, ahora);
    if (saldriaPorPlantilla({ caso, paso: 2, waId, ventanaAbierta })) return true;
  }
  return false;
}

/**
 * Lo que «Mi día» le muestra arriba a cada persona sobre las consultas: las que están sin dueña (a
 * quien puede tomarlas), sus consultas sin presupuesto, los clientes que contestaron su seguimiento
 * y si hay un segundo seguimiento esperando que Meta apruebe la plantilla. Nada con el agente apagado (sin responsable de SEGUIMIENTO).
 */
export async function avisosDeSeguimiento(workspaceId: string, userId: number, ahora: Date): Promise<string[]> {
  if (!(await seguimientoEncendido(workspaceId))) return [];
  const avisos: string[] = [];
  if (await puedeSerResponsable(workspaceId, userId)) {
    const n = await contarDisponibles(workspaceId, ahora);
    if (n > 0) avisos.push(AVISOS_SEGUIMIENTO.sinDuena(n));
  }
  avisos.push(...(await consultasSinPresupuesto(workspaceId, userId, ahora)));
  avisos.push(...(await clientesQueContestaron(workspaceId, userId, ahora)));
  if (!plantilla2Aprobada() && (await esperaAMeta(workspaceId, userId, ahora))) avisos.push(AVISOS_SEGUIMIENTO.esperandoMeta);
  return avisos;
}
