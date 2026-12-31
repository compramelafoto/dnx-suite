import { waIdDe } from "@/lib/bandeja/telefono";

/**
 * Formularios instantáneos de los anuncios de Meta («Clientes potenciales»). Módulo PURO.
 *
 * Meta avisa por webhook (campo `leadgen` de la página) que alguien completó un formulario y
 * después hay que pedir las respuestas con el id. Acá se lee el aviso, se interpretan las
 * respuestas y se arma la consulta y el resumen que ve el bot cuando esa persona escribe por
 * WhatsApp.
 *
 * Las preguntas se reconocen por palabras de su clave (Meta la arma con el texto de la pregunta:
 * «¿en_qué_mes_es_la_fiesta?»), así el formulario se puede retocar en el Administrador de anuncios
 * sin tocar código. Lo que no se reconoce igual se guarda y se muestra.
 */

export type AvisoDeFormulario = { leadId: string; pageId: string | null; formId: string | null; adId: string | null };

const texto = (v: unknown): string | null => (typeof v === "string" && v.trim().length > 0 ? v.trim() : typeof v === "number" ? String(v) : null);

/** Los avisos `leadgen` de un webhook de página (lo demás se ignora). */
export function leerAvisosDeFormulario(payload: unknown): AvisoDeFormulario[] {
  const avisos: AvisoDeFormulario[] = [];
  const entradas = (payload as { object?: unknown; entry?: unknown } | null)?.entry;
  if (!Array.isArray(entradas)) return avisos;
  for (const e of entradas) {
    const cambios = (e as { changes?: unknown } | null)?.changes;
    if (!Array.isArray(cambios)) continue;
    for (const c of cambios) {
      const cambio = c as { field?: unknown; value?: Record<string, unknown> } | null;
      if (cambio?.field !== "leadgen" || !cambio.value) continue;
      const leadId = texto(cambio.value.leadgen_id);
      if (!leadId || !/^\d+$/.test(leadId)) continue;
      if (avisos.some((a) => a.leadId === leadId)) continue;
      avisos.push({ leadId, pageId: texto(cambio.value.page_id), formId: texto(cambio.value.form_id), adId: texto(cambio.value.ad_id) });
    }
  }
  return avisos;
}

export type Respuesta = { pregunta: string; respuesta: string };

export type FormularioLeido = {
  nombre: string | null;
  email: string | null;
  telefono: string | null;
  /** El teléfono como lo usa WhatsApp (E.164 sin «+»), o null si no sirve. */
  waId: string | null;
  tipoDeEvento: string | null;
  mes: string | null;
  servicio: string | null;
  presupuesto: string | null;
  /** Las preguntas que no son las de arriba, en orden. */
  otras: Respuesta[];
};

/** Sin acentos, en minúsculas y con espacios: para reconocer claves y respuestas. */
export function normalizar(v: string): string {
  return v
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[_¿?¡!]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** «fotos_y_video» → «Fotos y video»: Meta devuelve la clave de la opción elegida. */
export function legible(v: string): string {
  const limpio = v.replace(/_/g, " ").replace(/\s+/g, " ").trim();
  return limpio.charAt(0).toUpperCase() + limpio.slice(1);
}

type Campo = "nombre" | "nombrePila" | "apellido" | "email" | "telefono" | "presupuesto" | "servicio" | "mes" | "tipo";

/** Qué pregunta es, por su clave. El orden importa: «¿qué presupuesto tenés para el evento?» es presupuesto, no tipo. */
export function campoDe(clave: string): Campo | null {
  const k = normalizar(clave);
  if (k === "full name" || k === "nombre completo" || k === "nombre y apellido") return "nombre";
  if (k === "first name" || k === "nombre") return "nombrePila";
  if (k === "last name" || k === "apellido") return "apellido";
  if (k === "email" || k.includes("correo") || k.includes("mail")) return "email";
  if (k === "phone number" || k.includes("telefono") || k.includes("whatsapp") || k.includes("celular")) return "telefono";
  if (k.includes("presupuesto") || k.includes("invertir") || k.includes("inversion") || k.includes("rango")) return "presupuesto";
  if (k.includes("necesit") || k.includes("servicio") || k.includes("cobertura") || k.includes("video")) return "servicio";
  if (/\bmes\b/.test(k) || k.includes("fecha") || k.includes("cuando")) return "mes";
  if (k.includes("evento") || k.includes("tipo") || k.includes("celebr")) return "tipo";
  return null;
}

/** Lee el `field_data` del lead que devuelve Meta: `[{ name, values: [..] }]`. */
export function leerRespuestas(fieldData: unknown): FormularioLeido {
  const r: FormularioLeido = { nombre: null, email: null, telefono: null, waId: null, tipoDeEvento: null, mes: null, servicio: null, presupuesto: null, otras: [] };
  let pila: string | null = null;
  let apellido: string | null = null;
  if (!Array.isArray(fieldData)) return r;
  for (const f of fieldData) {
    const campo = f as { name?: unknown; values?: unknown } | null;
    const clave = texto(campo?.name);
    if (!clave) continue;
    const valores = Array.isArray(campo?.values) ? campo.values.map(texto).filter((v): v is string => v !== null) : [];
    if (valores.length === 0) continue;
    const crudo = valores.join(", ");
    const tipo = campoDe(clave);
    switch (tipo) {
      case "nombre": r.nombre ??= crudo; break;
      case "nombrePila": pila ??= crudo; break;
      case "apellido": apellido ??= crudo; break;
      case "email": r.email ??= crudo; break;
      case "telefono": r.telefono ??= crudo; break;
      case "presupuesto": r.presupuesto ??= legible(crudo); break;
      case "servicio": r.servicio ??= legible(crudo); break;
      case "mes": r.mes ??= legible(crudo); break;
      case "tipo": r.tipoDeEvento ??= legible(crudo); break;
      default: r.otras.push({ pregunta: legible(clave), respuesta: legible(crudo) });
    }
  }
  if (!r.nombre && (pila || apellido)) r.nombre = [pila, apellido].filter(Boolean).join(" ");
  r.waId = waIdDe(r.telefono);
  return r;
}

/** El tipo viejo de consulta (`ServiceLeadEventType`) que corresponde a lo que eligió. Sin respuesta: XV. */
export function tipoDeConsulta(tipoDeEvento: string | null): "XV" | "BODA" | "OTRO_EVENTO" {
  if (!tipoDeEvento) return "XV";
  const t = normalizar(tipoDeEvento);
  if (/\bxv\b|\b15\b|quince/.test(t)) return "XV";
  if (/boda|casamiento|civil/.test(t)) return "BODA";
  return "OTRO_EVENTO";
}

/** Los renglones legibles de lo que contestó, para la consulta, el aviso al equipo y el bot. */
export function renglones(f: FormularioLeido): string[] {
  return [
    f.tipoDeEvento ? `Evento: ${f.tipoDeEvento}` : null,
    f.mes ? `Fecha o mes de la fiesta: ${f.mes}` : null,
    f.servicio ? `Qué necesita: ${f.servicio}` : null,
    f.presupuesto ? `Presupuesto que piensa invertir: ${f.presupuesto}` : null,
    ...f.otras.map((o) => `${o.pregunta}: ${o.respuesta}`),
  ].filter((l): l is string => l !== null);
}

/** El mensaje de la consulta (lo que ve el equipo en Consultas). */
export function mensajeDeLaConsulta(f: FormularioLeido, anuncio: string | null): string {
  return ["Completó el formulario de un anuncio de Meta" + (anuncio ? ` («${anuncio}»)` : "") + ".", ...renglones(f)].join("\n");
}

/** Lo que se guarda en `metaJson.metaFormulario` de la consulta. */
export type MetaFormulario = {
  leadId: string;
  formId: string | null;
  adId: string | null;
  anuncio: string | null;
  campana: string | null;
  waId: string | null;
  recibido: string;
  renglones: string[];
};

export function leerMetaFormulario(metaJson: unknown): MetaFormulario | null {
  const m = (metaJson as { metaFormulario?: unknown } | null)?.metaFormulario as Partial<MetaFormulario> | undefined;
  if (!m || typeof m.leadId !== "string") return null;
  return {
    leadId: m.leadId,
    formId: m.formId ?? null,
    adId: m.adId ?? null,
    anuncio: m.anuncio ?? null,
    campana: m.campana ?? null,
    waId: m.waId ?? null,
    recibido: typeof m.recibido === "string" ? m.recibido : "",
    renglones: Array.isArray(m.renglones) ? m.renglones.filter((l): l is string => typeof l === "string") : [],
  };
}

/** Lo que el bot tiene que saber cuando esa persona escribe por WhatsApp. */
export function bloqueParaElBot(m: Pick<MetaFormulario, "renglones">, cotizacionEnPreparacion: boolean): string {
  return [
    "Este cliente completó el formulario de un anuncio de Meta. Contestó:",
    ...m.renglones.map((l) => `- ${l}`),
    "No le vuelvas a preguntar lo que ya contestó. Saludalo por su nombre, mostrale que ya tenés sus datos (por ejemplo, el mes y si quiere fotos o fotos y video) y seguí con lo que falta: si no sabés el día exacto de la fiesta, preguntalo (así te fijás si está libre).",
    ...(cotizacionEnPreparacion ? ["Su cotización ya está en preparación: no la armes de nuevo ni des precios del evento. Decile que en un rato se la mandamos por acá."] : []),
  ].join("\n");
}
