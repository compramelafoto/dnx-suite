import "server-only";
import { crearClienteAgenda, codigoDeError, esConflicto, type ClienteAgenda } from "@/lib/agenda/google/cliente";
import type { CuerpoEventoGoogle } from "@/lib/agenda/sync-decisiones";
import { getGoogleAccessToken } from "@/lib/integrations/access-token";
import { GOOGLE_CALENDAR_INTEGRATION_KEY } from "@/lib/integrations/registry";
import { isModuleEnabledForWorkspace } from "@/lib/modules/gating";
import { appUrl } from "@/lib/app-url";
import { nombreDeCoordinador } from "./coordinador";
import { COVERAGES_MODULE_KEY } from "./constants";
import { horarioDelRol } from "./convocatoria-en-palabras";
import {
  CLAVE_TIPO_EVENTO,
  VALOR_EVENTO_COBERTURA,
  decideCobertura,
  type CoberturaParaCalendario,
} from "./calendario-en-palabras";
import {
  anotarPasadaDeCalendario,
  guardarCalendarioDeCoberturas,
  loadCoberturasParaCalendario,
  loadSettings,
} from "./repository";

/**
 * Publicar las coberturas en el calendario de Google de la institución. **Sólo de ida.**
 *
 * Es el único archivo del módulo que habla con Google. Reusa el cliente de la Agenda
 * (`lib/agenda/google/cliente.ts`), que ya sabe insertar con id, parchear, borrar y listar, y la
 * cuenta de Google que se conecta una sola vez en Configuración → Integraciones (la misma que
 * usan Reservas y la Agenda).
 *
 * ── Por qué sólo de ida ──
 *
 * Lo que manda es el sistema. Si alguien mueve un evento en Google, la pasada siguiente lo
 * devuelve a su horario: dos fuentes de verdad para el horario de un evento al que van diez
 * voluntarios es peor que una sola, aunque sea incómoda. Lo que se edita en Google se pierde, y
 * eso está dicho en la pantalla de configuración.
 *
 * ── Qué garantiza ──
 *
 * - **Es idempotente.** El id del evento se deriva del id de la cobertura, así que dos pasadas a
 *   la vez no duplican nada, y una cobertura que no cambió no se vuelve a escribir (se compara
 *   contra lo que hay en Google antes de tocar nada). Importa: son escrituras contra una API con
 *   cuota, cada 10 minutos.
 * - **Nunca lanza.** Devuelve un reporte con códigos. Una institución que falla no frena a las
 *   demás, y un paso que falla no frena a los otros.
 * - **Nunca toca los calendarios de Reservas ni el de la Agenda.** Escribe solamente en el
 *   calendario que creó este módulo, y de ahí sólo mira los eventos con la marca `foKind=cobertura`.
 * - **Apagar el interruptor no borra nada**, igual que en Contactos: los eventos viven en la
 *   cuenta de otra persona y una casilla de nuestra pantalla no le borra datos a nadie.
 */

export type MotivoSinCalendario =
  | "MODULO_APAGADO"
  | "INTERRUPTOR_APAGADO"
  | "SIN_CALENDARIO"
  | "NOT_CONNECTED"
  | "NEEDS_RECONSENT"
  | "CONFIG"
  | "UNAVAILABLE";

export type ReportePasada = {
  workspaceId: string;
  omitida?: MotivoSinCalendario;
  escritos: number;
  borrados: number;
  sinCambios: number;
  errores: string[];
};

/**
 * Lo que lee quien gestiona cuando algo falló.
 *
 * Una frase y nunca el error de Google: el cuerpo de esas respuestas puede traer la dirección de
 * correo de la cuenta y el nombre del calendario.
 */
export const AVISO_FALLO =
  "La última vez Google no respondió como se esperaba. Se reintenta solo cada diez minutos.";

/** Hasta cuánto atrás se publica. Noventa días: lo que viene y lo que se acaba de hacer. */
export const DIAS_HACIA_ATRAS = 90;
/** Tope de coberturas que se leen por pasada. */
export const TOPE_COBERTURAS = 500;
/** Tope de escrituras por pasada: lo que sobra espera a la próxima, diez minutos después. */
export const TOPE_ESCRITURAS = 60;
/** Tope de páginas al listar lo que hay en Google, por si una respuesta nunca deja de paginar. */
const TOPE_PAGINAS = 20;

/** Cómo se llama el calendario que crea la app. Lleva la etiqueta que usa la institución. */
export function nombreDelCalendario(moduleLabel: string | null): string {
  const etiqueta = moduleLabel?.trim();
  return `FOTOFFICE · ${etiqueta && etiqueta.length > 0 ? etiqueta : "Coberturas"}`;
}

type Contexto = { cliente: ClienteAgenda; calendarId: string };

/**
 * Lo que hace falta para escribir en el calendario de una institución, en este orden: módulo
 * encendido, interruptor encendido, calendario creado y cuenta conectada. Cada paso corta antes
 * de gastar el siguiente.
 */
async function contexto(workspaceId: string): Promise<
  { ok: true; google: Contexto } | { ok: false; motivo: MotivoSinCalendario }
> {
  if (!(await isModuleEnabledForWorkspace(workspaceId, COVERAGES_MODULE_KEY))) {
    return { ok: false, motivo: "MODULO_APAGADO" };
  }
  const settings = await loadSettings(workspaceId);
  if (!settings.googleCalendarEnabled) return { ok: false, motivo: "INTERRUPTOR_APAGADO" };
  if (!settings.googleCalendarId) return { ok: false, motivo: "SIN_CALENDARIO" };
  const token = await getGoogleAccessToken(workspaceId, GOOGLE_CALENDAR_INTEGRATION_KEY);
  if (!token.ok) return { ok: false, motivo: token.reason };
  return {
    ok: true,
    google: { cliente: crearClienteAgenda(token.accessToken), calendarId: settings.googleCalendarId },
  };
}

/**
 * Crea el calendario de coberturas si la institución todavía no tiene uno, y devuelve su id.
 *
 * Se llama al encender el interruptor. La escritura en la base sólo gana si la columna seguía en
 * null: si dos pestañas lo encendieron a la vez, el calendario que pierde la carrera se borra en
 * el momento, para no dejarle a la institución un calendario vacío colgado en su cuenta.
 */
export async function asegurarCalendario(workspaceId: string): Promise<
  { ok: true; calendarId: string } | { ok: false; motivo: MotivoSinCalendario }
> {
  const settings = await loadSettings(workspaceId);
  if (settings.googleCalendarId) return { ok: true, calendarId: settings.googleCalendarId };

  const token = await getGoogleAccessToken(workspaceId, GOOGLE_CALENDAR_INTEGRATION_KEY);
  if (!token.ok) return { ok: false, motivo: token.reason };
  const cliente = crearClienteAgenda(token.accessToken);

  const calendarId = await cliente.crearCalendario(nombreDelCalendario(settings.moduleLabel));
  await guardarCalendarioDeCoberturas({ workspaceId, calendarId });

  const quedo = await loadSettings(workspaceId);
  if (quedo.googleCalendarId !== calendarId) {
    // Perdió la carrera: el calendario recién creado no es el que quedó anotado.
    await cliente.borrarCalendario(calendarId).catch(() => undefined);
    return { ok: true, calendarId: quedo.googleCalendarId as string };
  }
  return { ok: true, calendarId };
}

/** Lo que ya hay en el calendario, para no reescribir lo que no cambió. */
type EventoExistente = {
  summary: string;
  location: string;
  description: string;
  inicio: string;
  fin: string;
};

async function loQueHayEnGoogle(g: Contexto, desde: Date): Promise<Map<string, EventoExistente>> {
  const existentes = new Map<string, EventoExistente>();
  let pageToken: string | null = null;
  for (let vuelta = 0; vuelta < TOPE_PAGINAS; vuelta += 1) {
    const pagina = await g.cliente.listarEventos({
      calendarId: g.calendarId,
      timeMin: desde,
      propiedadPrivada: `${CLAVE_TIPO_EVENTO}=${VALOR_EVENTO_COBERTURA}`,
      conBorrados: false,
      pageToken,
    });
    for (const e of pagina.events) {
      if (e.status === "cancelled") continue;
      existentes.set(e.id, {
        summary: e.summary ?? "",
        location: e.location ?? "",
        description: e.description ?? "",
        inicio: e.start?.dateTime ?? e.start?.date ?? "",
        fin: e.end?.dateTime ?? e.end?.date ?? "",
      });
    }
    if (!pagina.nextPageToken) break;
    pageToken = pagina.nextPageToken;
  }
  return existentes;
}

/**
 * Si lo que hay en Google ya dice exactamente lo mismo.
 *
 * Las horas se comparan por los primeros 16 caracteres (`AAAA-MM-DDTHH:MM`): Google devuelve el
 * `dateTime` con el desfasaje puesto (`2026-12-11T08:30:00-03:00`) y nosotros lo mandamos sin él,
 * así que comparar los textos completos marcaría distinto todo, siempre.
 */
function yaEstaIgual(ya: EventoExistente, nuevo: { summary: string; location?: string; description?: string; start: { dateTime?: string; date?: string }; end: { dateTime?: string; date?: string } }): boolean {
  const corto = (v: string) => v.slice(0, 16);
  return (
    ya.summary === nuevo.summary &&
    ya.location === (nuevo.location ?? "") &&
    ya.description === (nuevo.description ?? "") &&
    corto(ya.inicio) === corto(nuevo.start.dateTime ?? nuevo.start.date ?? "") &&
    corto(ya.fin) === corto(nuevo.end.dateTime ?? nuevo.end.date ?? "")
  );
}

/** Las filas leídas → lo que el módulo puro necesita para armar el evento. */
function enPalabras(
  fila: Awaited<ReturnType<typeof loadCoberturasParaCalendario>>["coberturas"][number],
  gestores: Map<number, { name: string | null; email: string }>,
  base: string,
): CoberturaParaCalendario {
  const persona = fila.coordinatorUserId !== null ? gestores.get(fila.coordinatorUserId) : undefined;
  return {
    id: fila.id,
    titulo: fila.title,
    estado: fila.status,
    inicio: fila.startsAt,
    fin: fila.endsAt,
    direccion: fila.addressLine,
    ciudad: fila.city,
    // `request` y `client` son relaciones obligatorias en el esquema: no hace falta encadenar
    // con `?.`. Lo que sí puede faltar es el nombre, cuando el cliente es una persona.
    organizacion: fila.request.client.businessName ?? null,
    gestor: persona ? nombreDeCoordinador(persona) : null,
    url: base ? `${base}/coberturas/c/${fila.id}` : null,
    roles: fila.roles.map((r) => ({
      nombre: r.name,
      vacantes: r.vacancies,
      horario: horarioDelRol({
        roleStartsAt: r.startsAt,
        roleEndsAt: r.endsAt,
        coverageStartsAt: fila.startsAt,
        coverageEndsAt: fila.endsAt,
      }),
      personas: r.assignments.map((a) => ({
        nombre: [a.member.firstName, a.member.lastName].filter(Boolean).join(" ").trim() || "Sin nombre",
        estado: a.status,
      })),
    })),
  };
}

/**
 * Una pasada completa para UNA institución. Nunca lanza.
 *
 * Escribe lo que cambió, borra los eventos cuya cobertura se canceló o se fue de la ventana, y
 * deja anotado cómo terminó para que la pantalla de configuración lo pueda contar.
 */
export async function sincronizarCoberturasConGoogle(
  workspaceId: string,
  ahora: Date = new Date(),
): Promise<ReportePasada> {
  const reporte: ReportePasada = { workspaceId, escritos: 0, borrados: 0, sinCambios: 0, errores: [] };

  let c: Awaited<ReturnType<typeof contexto>>;
  try {
    c = await contexto(workspaceId);
  } catch (error) {
    reporte.errores.push(`CONTEXTO_${codigoDeError(error)}`);
    return reporte;
  }
  if (!c.ok) {
    reporte.omitida = c.motivo;
    return reporte;
  }

  const desde = new Date(ahora.getTime() - DIAS_HACIA_ATRAS * 86_400_000);

  let deseados: Map<string, CuerpoEventoGoogle>;
  let existentes: Map<string, EventoExistente>;
  try {
    const { coberturas, gestores } = await loadCoberturasParaCalendario({
      workspaceId,
      desde,
      tope: TOPE_COBERTURAS,
    });
    const base = appUrl();
    deseados = new Map();
    for (const fila of coberturas) {
      const decision = decideCobertura(enPalabras(fila, gestores, base));
      if (decision.accion === "upsert") deseados.set(decision.eventId, decision.cuerpo);
    }
    existentes = await loQueHayEnGoogle(c.google, desde);
  } catch (error) {
    reporte.errores.push(`LECTURA_${codigoDeError(error)}`);
    await anotarPasadaDeCalendario({ workspaceId, cuando: ahora, error: AVISO_FALLO }).catch(() => undefined);
    return reporte;
  }

  for (const [eventId, cuerpo] of deseados) {
    if (reporte.escritos + reporte.borrados >= TOPE_ESCRITURAS) break;
    const ya = existentes.get(eventId);
    if (ya && yaEstaIgual(ya, cuerpo)) {
      reporte.sinCambios += 1;
      continue;
    }
    try {
      if (ya) {
        await c.google.cliente.parchearEvento(c.google.calendarId, eventId, cuerpo);
      } else {
        try {
          await c.google.cliente.insertarEvento(c.google.calendarId, cuerpo, eventId);
        } catch (error) {
          // 409: el id ya existe (o existió y está borrado). El patch lo revive, porque el
          // cuerpo siempre pide `status: "confirmed"`.
          if (!esConflicto(error)) throw error;
          await c.google.cliente.parchearEvento(c.google.calendarId, eventId, cuerpo);
        }
      }
      reporte.escritos += 1;
    } catch (error) {
      reporte.errores.push(codigoDeError(error));
    }
  }

  for (const eventId of existentes.keys()) {
    if (reporte.escritos + reporte.borrados >= TOPE_ESCRITURAS) break;
    if (deseados.has(eventId)) continue;
    try {
      await c.google.cliente.borrarEvento(c.google.calendarId, eventId);
      reporte.borrados += 1;
    } catch (error) {
      reporte.errores.push(codigoDeError(error));
    }
  }

  await anotarPasadaDeCalendario({
    workspaceId,
    cuando: ahora,
    error: reporte.errores.length ? AVISO_FALLO : null,
  }).catch(() => undefined);

  return reporte;
}
