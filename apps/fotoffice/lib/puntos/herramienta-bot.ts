// Lo que usa el bot de WhatsApp para ofrecer los puntos de recepción y coordinar la visita con el
// grupo del punto (diseño 2026-12-07 §3–§5 y §8). Módulo PURO: la base y Telegram llegan por deps.
// Los textos son instrucciones para el bot, no para el cliente.
import type { DatosCoordinacion, ResultadoCoordinacion } from "./coordinacion";
import { cuandoTexto } from "./coordinacion-puro";
import { textoDelHorario } from "./horario";
import type { PuntoRecepcion } from "./puntos";

export type TipoVisitaBot = "entrega" | "envio_uber" | "retiro";

export type EntradaVisitaPunto = {
  punto: string;
  tipo: TipoVisitaBot;
  /** "aaaa-mm-dd", en Buenos Aires. */
  fecha: string;
  /** "hh:mm", en Buenos Aires. */
  hora: string;
  nombre: string;
  detalle: string;
};

export type DepsHerramientaPunto = {
  puntos: () => Promise<PuntoRecepcion[]>;
  /** El último pedido de este chat con ese punto (sin los cancelados), o null. */
  pedidoDelPunto: (puntoId: string) => Promise<string | null>;
  coordinar: (d: DatosCoordinacion) => Promise<ResultadoCoordinacion>;
};

export const TEXTOS_HERRAMIENTA_PUNTO = {
  pedido: "Decile que se lo confirmamos en un rato. No le confirmes vos el horario.",
  primeroElPedido: "Primero armá el pedido con armar_pedido y el punto.",
  fecha: "La fecha o la hora no son válidas: pasá la fecha como aaaa-mm-dd y la hora como hh:mm (hora de Argentina).",
  sinPuntos: "No hay puntos de recepción activos: el material se trae al estudio (dirección y horario con datos_del_estudio).",
} as const;

const TIPO: Record<TipoVisitaBot, DatosCoordinacion["tipo"]> = { entrega: "ENTREGA", envio_uber: "ENVIO_UBER", retiro: "RETIRO" };

const normalizar = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** "aaaa-mm-dd" + "hh:mm" leídos en Buenos Aires (UTC−3, sin horario de verano); null si no existen. */
export function inicioEnBuenosAires(fecha: string, hora: string): Date | null {
  const f = /^(\d{4})-(\d{2})-(\d{2})$/.exec(fecha.trim());
  const h = /^(\d{1,2}):(\d{2})$/.exec(hora.trim());
  if (!f || !h) return null;
  const [anio, mes, dia, hh, mm] = [Number(f[1]), Number(f[2]), Number(f[3]), Number(h[1]), Number(h[2])];
  if (hh > 23 || mm > 59) return null;
  const fechaUtc = new Date(Date.UTC(anio, mes - 1, dia));
  if (fechaUtc.getUTCFullYear() !== anio || fechaUtc.getUTCMonth() !== mes - 1 || fechaUtc.getUTCDate() !== dia) return null;
  return new Date(Date.UTC(anio, mes - 1, dia, hh + 3, mm));
}

const listaDePuntos = (puntos: readonly PuntoRecepcion[]) => puntos.map((p) => `«${p.nombre}»`).join(", ");

/** El punto activo que nombró el bot, sin importar mayúsculas, tildes ni lo que sobre ("lavalle", "Lavalle 525, Rosario"). */
export function elegirPunto(puntos: readonly PuntoRecepcion[], nombre: string): { ok: true; punto: PuntoRecepcion } | { ok: false; mensaje: string } {
  if (puntos.length === 0) return { ok: false, mensaje: TEXTOS_HERRAMIENTA_PUNTO.sinPuntos };
  const buscado = normalizar(nombre);
  const exacto = puntos.find((p) => normalizar(p.nombre) === buscado || normalizar(p.direccion) === buscado);
  const parecido =
    exacto ??
    (buscado
      ? puntos.find((p) => [p.nombre, p.direccion].map(normalizar).some((n) => n && (buscado.includes(n) || n.includes(buscado))))
      : undefined);
  if (parecido) return { ok: true, punto: parecido };
  return { ok: false, mensaje: `No hay un punto de recepción "${nombre.trim()}". Los puntos son: ${listaDePuntos(puntos)}. Usá uno de esos nombres.` };
}

const enLista = (xs: readonly string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} y ${xs[xs.length - 1]}`);

/** «Punto «Lavalle 525»: Lavalle 525, Rosario. Recibe VHS, DVD y CD, con cita previa, de lunes a sábado, de 8 a 19 h. Se retira ahí.» */
export function lineaDelPunto(p: PuntoRecepcion): string {
  const donde = [p.direccion.trim(), p.localidad.trim()].filter(Boolean).join(", ");
  const medios = p.medios.length > 0 ? enLista(p.medios) : "VHS, DVD y CD";
  return `Punto «${p.nombre}»: ${donde}. Recibe ${medios}, con cita previa, ${textoDelHorario(p)}. Se retira ahí.`;
}

/** Lo que le dice `armar_pedido` al bot cuando el pedido es de un punto (en lugar de «lo trae al estudio»). */
export function recordatorioDelPunto(p: PuntoRecepcion): string {
  const donde = [p.direccion.trim(), p.localidad.trim()].filter(Boolean).join(", ");
  return `El material lo trae (o lo manda por Uber, a su cargo) a ${p.nombre} (${donde}), con cita previa ${textoDelHorario(p)}: si todavía no lo dijo, preguntale qué día y a qué hora lo trae y usá coordinar_visita_punto. No le confirmes vos el horario.`;
}

const aPersona = (nombre: string) =>
  `Ahora no puedo consultarlo con el punto. Usá pasar_a_persona con el motivo "coordinar visita a ${nombre}: " más el día, la hora y lo que trae, y no le confirmes el horario.`;

/** La herramienta `coordinar_visita_punto`: valida, busca el pedido y le pide el día y la hora al grupo del punto. */
export async function coordinarVisitaPunto(e: EntradaVisitaPunto, deps: DepsHerramientaPunto): Promise<string> {
  let puntos: PuntoRecepcion[];
  try {
    puntos = await deps.puntos();
  } catch {
    return aPersona(e.punto.trim());
  }
  const elegido = elegirPunto(puntos, e.punto);
  if (!elegido.ok) return elegido.mensaje;
  const p = elegido.punto;
  const inicio = inicioEnBuenosAires(e.fecha, e.hora);
  if (!inicio) return TEXTOS_HERRAMIENTA_PUNTO.fecha;
  const tipo = TIPO[e.tipo];
  try {
    // Siempre hay pedido (diseño §4): la entrega lo necesita; el retiro lo usa si lo hay.
    const pedidoId = await deps.pedidoDelPunto(p.id);
    if (!pedidoId && tipo !== "RETIRO") return TEXTOS_HERRAMIENTA_PUNTO.primeroElPedido;
    const r = await deps.coordinar({ puntoId: p.id, tipo, inicio, nombreCliente: e.nombre.trim(), detalle: e.detalle.trim(), pedidoId: pedidoId ?? null });
    if (r.ok) return TEXTOS_HERRAMIENTA_PUNTO.pedido;
    if (r.motivo === "FUERA_DE_HORARIO") return `Ese horario no se atiende. Ofrecele ${cuandoTexto(r.sugerido)} (el punto atiende ${textoDelHorario(p)}).`;
    return aPersona(p.nombre);
  } catch {
    return aPersona(p.nombre);
  }
}
