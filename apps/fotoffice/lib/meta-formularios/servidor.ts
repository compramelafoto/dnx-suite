import "server-only";
import { type Prisma, prisma } from "@repo/db";
import { altaDeConsulta, altaDelSistema, MAX_MENSAJE_CONSULTA, MAX_TEXTO_CONSULTA, MENSAJES_ALTA, type DatosAlta } from "@/lib/consultas/alta";
import { ultimos10 } from "@/lib/bandeja/telefono";
import {
  leerMetaFormulario, leerRespuestas, mensajeDeLaConsulta, renglones, tipoDeConsulta,
  type AvisoDeFormulario, type MetaFormulario,
} from "./formulario";

/**
 * Formularios instantáneos de Meta → Consultas de FOTOFFICE (y de ahí, presupuesto por Telegram).
 *
 * Por cada aviso del webhook se piden las respuestas a Meta y se da de alta la consulta como si
 * hubiera llegado por el formulario del sitio (`origenDelAlta: "WEB"`): así corren los mismos pasos
 * de siempre (aviso al equipo, acuse por correo, presupuesto armado y aprobación por Telegram, que
 * guarda el teléfono para que el bot sepa que la cotización está en preparación).
 *
 * Variables (Vercel):
 * - `META_FORMULARIOS_TOKEN`: token con permiso `leads_retrieval` de la página que corre los anuncios.
 * - `META_FORMULARIOS_WORKSPACE_ID`: la institución donde entran las consultas.
 *
 * Nunca loguea datos personales: sólo códigos.
 */

export type ResultadoFormulario = "CREADA" | "REPETIDA" | "SIN_CONFIGURAR" | "META_FALLO" | "ALTA_FALLO";

export type DepsFormularios = {
  fetch?: (url: string, init?: RequestInit) => Promise<Response>;
  alta?: typeof altaDeConsulta;
  ahora?: () => Date;
};

/** Meta reintenta el aviso hasta un par de días: se busca el repetido en esa ventana. */
const VENTANA_REPETIDOS_MS = 4 * 86_400_000;
const TIEMPO_META_MS = 8_000;
const NOMBRE_ORIGEN = "Facebook";
/** Marca de las consultas que entraron por un formulario de Meta (`ServiceSalesLead.formSlug`). */
export const SLUG_FORMULARIO_META = "formulario-meta";

export function configuracionDeFormularios(): { token: string; workspaceId: string } | null {
  const token = process.env.META_FORMULARIOS_TOKEN?.trim();
  const workspaceId = process.env.META_FORMULARIOS_WORKSPACE_ID?.trim();
  return token && workspaceId ? { token, workspaceId } : null;
}

type LeadDeMeta = { field_data?: unknown; created_time?: unknown; ad_id?: unknown; ad_name?: unknown; form_id?: unknown; campaign_name?: unknown };

async function traerLead(leadId: string, token: string, deps: DepsFormularios): Promise<LeadDeMeta | null> {
  const version = process.env.WHATSAPP_API_VERSION || "v21.0";
  const campos = "field_data,created_time,ad_id,ad_name,form_id,campaign_name";
  try {
    const r = await (deps.fetch ?? fetch)(`https://graph.facebook.com/${version}/${encodeURIComponent(leadId)}?fields=${campos}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(TIEMPO_META_MS),
    });
    if (!r.ok) {
      console.warn("[meta-formularios] Meta no devolvió el formulario", { status: r.status });
      return null;
    }
    return (await r.json()) as LeadDeMeta;
  } catch (e) {
    console.warn("[meta-formularios] Meta no devolvió el formulario", { error: e instanceof Error ? e.name : "desconocido" });
    return null;
  }
}

const cadena = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

/** ¿Ya entró este formulario? (Meta repite el aviso si no le contestamos a tiempo.) */
async function yaEntro(workspaceId: string, leadId: string, ahora: Date): Promise<boolean> {
  const recientes = await prisma.serviceSalesLead.findMany({
    where: { workspaceId, formSlug: SLUG_FORMULARIO_META, createdAt: { gte: new Date(ahora.getTime() - VENTANA_REPETIDOS_MS) } },
    select: { metaJson: true },
    orderBy: { createdAt: "desc" },
    take: 500,
  });
  return recientes.some((l) => leerMetaFormulario(l.metaJson)?.leadId === leadId);
}

/** El origen «Facebook» del workspace, si existe y está activo (si no, la consulta entra sin origen). */
async function origenDeMeta(workspaceId: string): Promise<string | null> {
  const o = await prisma.fotofficeOrigen.findFirst({
    where: { workspaceId, name: { equals: NOMBRE_ORIGEN, mode: "insensitive" }, archivedAt: null },
    select: { id: true },
  });
  return o?.id ?? null;
}

const recortar = (v: string | null, max: number): string | null => (v ? v.slice(0, max) : null);

export async function registrarFormulario(workspaceId: string, token: string, aviso: AvisoDeFormulario, deps: DepsFormularios = {}): Promise<ResultadoFormulario> {
  const ahora = (deps.ahora ?? (() => new Date()))();
  if (await yaEntro(workspaceId, aviso.leadId, ahora)) return "REPETIDA";

  const lead = await traerLead(aviso.leadId, token, deps);
  if (!lead) return "META_FALLO";

  const f = leerRespuestas(lead.field_data);
  const anuncio = cadena(lead.ad_name);
  const meta: MetaFormulario = {
    leadId: aviso.leadId,
    formId: cadena(lead.form_id) ?? aviso.formId,
    adId: cadena(lead.ad_id) ?? aviso.adId,
    anuncio,
    campana: cadena(lead.campaign_name),
    waId: f.waId,
    recibido: ahora.toISOString(),
    renglones: renglones(f),
  };
  const origenId = await origenDeMeta(workspaceId).catch(() => null);
  const datos: DatosAlta = {
    contacto: {
      nombre: recortar(f.nombre, 120) ?? "Formulario de Meta",
      email: recortar(f.email, 254),
      telefono: recortar(f.telefono, 40),
    },
    eventType: tipoDeConsulta(f.tipoDeEvento),
    eventSubtype: recortar(f.servicio, MAX_TEXTO_CONSULTA),
    eventDate: null,
    eventLocation: null,
    message: recortar(mensajeDeLaConsulta(f, anuncio), MAX_MENSAJE_CONSULTA),
    metaJson: { metaFormulario: meta } as unknown as Prisma.InputJsonValue,
    formId: null,
    formSlug: SLUG_FORMULARIO_META,
    ...(origenId ? { origenId } : {}),
  };
  const alta = deps.alta ?? altaDeConsulta;
  let r = await alta(altaDelSistema(workspaceId), datos, { origenDelAlta: "WEB" });
  if (!r.ok && r.error === MENSAJES_ALTA.origen && datos.origenId) {
    r = await alta(altaDelSistema(workspaceId), { ...datos, origenId: null }, { origenDelAlta: "WEB" });
  }
  if (!r.ok) {
    console.warn("[meta-formularios] no se pudo dar de alta la consulta", { codigo: "ALTA_FALLO" });
    return "ALTA_FALLO";
  }
  return "CREADA";
}

/**
 * Para el bot: el formulario que esa persona completó en los últimos días (por su número de
 * WhatsApp), o null. Nunca lanza.
 */
export async function formularioDelChat(workspaceId: string, waId: string | null, ahora: Date, dias = 14): Promise<MetaFormulario | null> {
  if (!waId) return null;
  try {
    const clave = ultimos10(waId);
    const recientes = await prisma.serviceSalesLead.findMany({
      where: { workspaceId, formSlug: SLUG_FORMULARIO_META, createdAt: { gte: new Date(ahora.getTime() - dias * 86_400_000) } },
      select: { metaJson: true },
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    for (const l of recientes) {
      const m = leerMetaFormulario(l.metaJson);
      if (m?.waId && ultimos10(m.waId) === clave) return m;
    }
    return null;
  } catch {
    return null;
  }
}
