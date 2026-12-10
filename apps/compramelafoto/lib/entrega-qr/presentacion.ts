/**
 * QR único de entrega: textos y formatos de la pantalla `/q/[codigo]` (puro, sin React ni base).
 * Todo lo que ve la gente va en español y la hora en Argentina.
 */
import type { Accion, Paso, TipoDePedido } from "./reglas";

const TEXTO_DE_ACCION: Record<Accion, string> = {
  LISTO: "Listo para entregar",
  ENTREGADO: "Entregado",
  RECIBIDO: "Confirmar que lo recibí",
};

export function textoDeAccion(accion: Accion): string {
  return TEXTO_DE_ACCION[accion];
}

/** Antes de «Listo para entregar» de un pedido común se le avisa al cliente por correo: se pregunta primero. */
export function confirmacionDeAccion(accion: Accion, tipo: TipoDePedido): string | null {
  if (accion === "LISTO" && tipo === "COMUN") {
    return "Se le va a avisar al cliente por correo que ya puede retirar. ¿Seguimos?";
  }
  return null;
}

export function textoDeAccionHecha(accion: Accion, tipo: TipoDePedido = "COMUN"): string {
  switch (accion) {
    case "LISTO":
      return tipo === "COMUN"
        ? "Listo: quedó «Listo para entregar» y le avisamos al cliente."
        : "Listo: quedó «Listo para entregar».";
    case "ENTREGADO":
      return "Listo: quedó «Entregado».";
    case "RECIBIDO":
      return "¡Gracias! Quedó registrado que lo recibiste.";
  }
}

/** «dd/mm hh:mm» en hora de Argentina (ART). Una fecha inválida da texto vacío. */
export function fechaHoraArt(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const partes = new Intl.DateTimeFormat("es-AR", {
    timeZone: "America/Argentina/Buenos_Aires",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(d);
  const v = (t: string) => (partes.find((p) => p.type === t)?.value ?? "").padStart(2, "0");
  return `${v("day")}/${v("month")} ${v("hour")}:${v("minute")}`;
}

export function franjaEnEscuela(e: { nombre: string; at: string }): string {
  return `En poder de la escuela · ${e.nombre} · ${fechaHoraArt(e.at)}`;
}

export type TonoDelEstado = "ENTREGADO" | "CANCELADO" | "EN_CURSO";

/** El tono sale del paso unificado: «Entregado» y «Cancelado» son los dos finales. */
export function tonoDelEstado(paso: Paso): TonoDelEstado {
  if (paso === "ENTREGADO") return "ENTREGADO";
  if (paso === "CANCELADO") return "CANCELADO";
  return "EN_CURSO";
}

/** Dirección del QR de entrega de un sobre (la que imprimen las etiquetas y a la que redirigen las viejas). */
export function urlDelSobre(codigo: string): string {
  return `/q/${encodeURIComponent(codigo)}`;
}

/** `/login` vuelve a la página que se le pase en `redirect`; acá, al QR. */
export function urlDeInicioDeSesion(codigo: string): string {
  return `/login?redirect=${encodeURIComponent(urlDelSobre(codigo))}`;
}

export function mensajeParaAnonimo(): string {
  return "Iniciá sesión para ver el detalle del pedido y las acciones que te correspondan.";
}
