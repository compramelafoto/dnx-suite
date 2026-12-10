// Textos y botones de las coordinaciones con el grupo de un punto de recepción. Módulo PURO.
// Las fechas se leen en Buenos Aires, como el horario del punto (`horario.ts`).
import { escapar } from "@/lib/bandeja/telegram-puro";
import type { TecladoTelegram } from "@/lib/telegram/api";

export type TipoCoordinacion = "ENTREGA" | "ENVIO_UBER" | "RETIRO";
export type AccionPunto = "si" | "otro" | "no";

/** `callback_data` de los botones del grupo: «pr:<acción>:<id de la coordinación>». */
export const PREFIJO_BOTON_PUNTO = "pr:";

export const TEXTOS_COORDINACION = {
  rechazada: "Ese día no podemos, ¿qué otro día te queda bien?",
  pregunta: "¿Qué horario le proponemos?",
  comoContestar: "(Respondé citando este mensaje.)",
  fueraDeVentana: "Pasaron más de 24 h: hay que escribirle a mano desde la Bandeja.",
  noSalio: "No se le pudo mandar el WhatsApp: hay que escribirle a mano desde la Bandeja.",
  botNoPudo: "El bot no pudo pasarle la propuesta: hay que escribirle a mano desde la Bandeja.",
  reemplazada: "🔁 Reemplazada: el cliente pidió otro horario.",
  propuestaRecibida: "✅ Se lo pasé al cliente.",
} as const;

const partes = new Intl.DateTimeFormat("es-AR", {
  timeZone: "America/Argentina/Buenos_Aires",
  weekday: "long",
  day: "2-digit",
  month: "2-digit",
  hour: "numeric",
  minute: "2-digit",
  hourCycle: "h23",
});

/** «el jueves 10/12 a las 17 h» (o «a las 17:30 h»), en hora de Buenos Aires. */
export function cuandoTexto(inicio: Date): string {
  const p = Object.fromEntries(partes.formatToParts(inicio).map((x) => [x.type, x.value]));
  const hora = Number(p.hour) % 24;
  const minutos = p.minute === "00" ? "" : `:${p.minute}`;
  return `el ${p.weekday} ${p.day}/${p.month} a las ${hora}${minutos} h`;
}

type ParaTarjeta = { tipo: TipoCoordinacion; inicio: Date; nombreCliente: string; detalle: string };

const TITULO: Record<TipoCoordinacion, string> = { ENTREGA: "Entrega en", ENVIO_UBER: "Envío por Uber a", RETIRO: "Retiro en" };

/** La tarjeta del grupo (HTML escapado), por ejemplo «📼 Entrega en Lavalle 525 / María Gómez · 3 VHS y 1 DVD / Quiere ir el jueves 10/12 a las 17 h». */
export function tarjetaCoordinacion(c: ParaTarjeta, punto: { nombre: string }): string {
  const quien = [c.nombreCliente.trim(), c.detalle.trim()].filter(Boolean).join(" · ");
  const cuando = `${c.tipo === "ENVIO_UBER" ? "Lo manda" : "Quiere ir"} ${cuandoTexto(c.inicio)}`;
  return [`📼 ${TITULO[c.tipo] ?? "Visita a"} ${punto.nombre}`, quien, cuando].map(escapar).join("\n");
}

export function botonesCoordinacion(id: string): TecladoTelegram {
  return {
    inline_keyboard: [
      [
        { text: "Sí, puede", callback_data: `${PREFIJO_BOTON_PUNTO}si:${id}` },
        { text: "Otro horario", callback_data: `${PREFIJO_BOTON_PUNTO}otro:${id}` },
        { text: "Ese día no", callback_data: `${PREFIJO_BOTON_PUNTO}no:${id}` },
      ],
    ],
  };
}

export function leerBotonPunto(data: string): { accion: AccionPunto; id: string } | null {
  const m = /^pr:(si|otro|no):([a-z0-9]{8,40})$/i.exec(data);
  return m ? { accion: m[1] as AccionPunto, id: m[2] } : null;
}

/** «¡Listo! Te esperamos el jueves 10/12 a las 17 h en Lavalle 525, Rosario.» (por Uber: «Lo recibimos…»). */
export function textoConfirmadoAlCliente(tipo: TipoCoordinacion, inicio: Date, punto: { direccion: string; localidad: string }): string {
  const donde = [punto.direccion.trim(), punto.localidad.trim()].filter(Boolean).join(", ");
  return `¡Listo! ${tipo === "ENVIO_UBER" ? "Lo recibimos" : "Te esperamos"} ${cuandoTexto(inicio)} en ${donde}.`;
}

/** La línea que se agrega a la tarjeta cuando alguien del grupo contesta. */
export function lineaDeRespuesta(accion: AccionPunto, nombre: string): string {
  const quien = escapar(nombre);
  if (accion === "si") return `✅ Confirmado por ${quien}`;
  if (accion === "no") return `❌ Ese día no (${quien})`;
  return `🕐 Otro horario (${quien})`;
}
