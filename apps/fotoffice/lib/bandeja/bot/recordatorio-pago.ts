/**
 * PURO. El recordatorio de pago del bot de WhatsApp: al cliente que pidió algo por el chat (un
 * pedido del catálogo o copias) y no pagó, el bot le escribe una vez, cerca del final de la
 * ventana de 24 h de Meta (después ya no se puede escribir sin plantilla aprobada).
 *
 * Regla de Daniel (14/12/2026): todo lo que el bot manda por su cuenta (recordatorios y seguimientos)
 * sale sólo de 8 a 20 h de Argentina, cualquier día de la semana. Las respuestas a lo que escribe el
 * cliente salen a cualquier hora.
 */

export const RECORDAR_DESDE_HORAS = 20;
export const RECORDAR_HASTA_HORAS = 23.5;

/**
 * Seguimiento de las cotizaciones de EVENTOS dentro de la ventana (pedido de Daniel, 20/11/2026): a
 * las 22 h del último mensaje del cliente, sólo de 8 a 20 h de Argentina. Si a esa hora es de noche,
 * lo antes posible sin que se cumplan las 24 h: a las 7 si todavía entra, o si no la tarde anterior,
 * antes de las 20 (`momentoDelSeguimiento`). Desde el 14/12 el recordatorio de pago y el de consultas
 * siguen la misma regla (`momentoDelRecordatorio`).
 */
export const IDEAL_HORAS = 22;
/** Margen antes del cierre de la ventana de 24 h (el cron corre cada 15 minutos). */
export const LIMITE_HORAS = 23.75;
export const HORA_DESDE_ENVIO = 8;
export const HORA_HASTA_ENVIO = 20;
/** Lo más temprano que puede tocar: cuando el final de la ventana cae de noche, sale la tarde anterior (~13,5 h). */
export const EVENTO_DESDE_HORAS = 13;
/** La tarde anterior sale media hora antes de las 20, para que el cron tenga dos vueltas. */
const MARGEN_ANTES_DE_CERRAR_MS = 30 * 60_000;
/** Pedidos más viejos que esto no se recuerdan (el cliente ya habló de otra cosa). */
export const PEDIDO_MAXIMO_DIAS = 3;
/** Comienzo del mensaje SISTEMA que deja el recordatorio en el chat (sirve para no repetirlo). */
export const MARCA_RECORDATORIO = "Recordatorio de pago enviado";

const HORA_MS = 3_600_000;
const DIA_MS = 24 * HORA_MS;
/** Argentina está en UTC−3 todo el año (sin horario de verano). */
const DESFASE_AR_MS = -3 * HORA_MS;
const msDelDiaAr = (t: number) => (((t + DESFASE_AR_MS) % DIA_MS) + DIA_MS) % DIA_MS;

/** ¿Son entre las 8 y las 20 h en Argentina? */
export function enHorarioDeEnvio(d: Date): boolean {
  const h = msDelDiaAr(d.getTime()) / HORA_MS;
  return h >= HORA_DESDE_ENVIO && h < HORA_HASTA_ENVIO;
}

/** El primer instante desde `t` (incluido) en que son las `hora` en punto en Argentina. */
function proximaHoraAr(t: number, hora: number): number {
  const x = t - msDelDiaAr(t) + hora * HORA_MS;
  return x >= t ? x : x + DIA_MS;
}

/** El último instante hasta `t` (incluido) en que son las `hora` en punto en Argentina. */
function anteriorHoraAr(t: number, hora: number): number {
  const x = proximaHoraAr(t, hora);
  return x > t ? x - DIA_MS : x;
}

/**
 * Desde cuándo puede salir un mensaje que idealmente va `idealHoras` después del último mensaje del
 * cliente y nunca pasadas `limiteHoras`, dentro del horario de envío: a la hora ideal si es de día;
 * si es de noche, a las 8 si todavía entra en la ventana, o si no la tarde anterior, antes de las 20.
 */
function momentoEnHorario(ultimoEntranteEn: Date, idealHoras: number, limiteHoras: number): Date {
  const t0 = ultimoEntranteEn.getTime();
  const ideal = t0 + idealHoras * HORA_MS;
  if (enHorarioDeEnvio(new Date(ideal))) return new Date(ideal);
  const apertura = proximaHoraAr(ideal, HORA_DESDE_ENVIO);
  if (apertura <= t0 + limiteHoras * HORA_MS) return new Date(apertura);
  return new Date(anteriorHoraAr(ideal, HORA_HASTA_ENVIO) - MARGEN_ANTES_DE_CERRAR_MS);
}

/** Desde cuándo le toca el seguimiento al chat cuyo cliente escribió por última vez en `ultimoEntranteEn`. */
export function momentoDelSeguimiento(ultimoEntranteEn: Date): Date {
  return momentoEnHorario(ultimoEntranteEn, IDEAL_HORAS, LIMITE_HORAS);
}

/** Desde cuándo le toca el recordatorio de pago (o el seguimiento de la consulta). */
export function momentoDelRecordatorio(ultimoEntranteEn: Date): Date {
  return momentoEnHorario(ultimoEntranteEn, RECORDAR_DESDE_HORAS, RECORDAR_HASTA_HORAS);
}

export type PendienteDePago =
  | { tipo: "PEDIDO"; numero: string; aPagar: number; url: string | null; creado: Date }
  | { tipo: "IMPRESION"; numero: number; aPagar: number; creado: Date };

/**
 * ¿Le toca el recordatorio? Lo ideal es entre las 20 y las 23:30 h desde el último mensaje del cliente,
 * pero sólo de 8 a 20 h de Argentina: si ese tramo cae de noche, sale a las 8 o la tarde anterior.
 */
export function tocaRecordar(ultimoEntranteEn: Date | null, ahora: Date): boolean {
  if (!ultimoEntranteEn) return false;
  const t = ahora.getTime();
  return enHorarioDeEnvio(ahora) && t >= momentoDelRecordatorio(ultimoEntranteEn).getTime() && t <= ultimoEntranteEn.getTime() + RECORDAR_HASTA_HORAS * HORA_MS;
}

/** ¿Le toca ahora el seguimiento de la cotización del evento? Desde `momentoDelSeguimiento`, de 8 a 20 h y antes de las 23:45 h. */
export function tocaSeguimientoDeEvento(ultimoEntranteEn: Date | null, ahora: Date): boolean {
  if (!ultimoEntranteEn) return false;
  const t = ahora.getTime();
  return enHorarioDeEnvio(ahora) && t >= momentoDelSeguimiento(ultimoEntranteEn).getTime() && t <= ultimoEntranteEn.getTime() + LIMITE_HORAS * HORA_MS;
}

const pesos = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", minimumFractionDigits: 0, maximumFractionDigits: 2 });

/** `porTransferencia`: el estudio cobra por transferencia (tiene alias o CVU cargado): no se manda el link. */
export function textoDelRecordatorio(nombre: string | null, p: PendienteDePago, porTransferencia = false): string {
  const primero = nombre?.trim().split(/\s+/)[0];
  const hola = primero ? `¡Hola ${primero}!` : "¡Hola!";
  const monto = pesos.format(p.aPagar);
  if (porTransferencia) {
    const que = p.tipo === "PEDIDO" ? `el pago de tu pedido N° ${p.numero} (${monto})` : `la seña de tus copias (pedido N° ${p.numero}, ${monto})`;
    return `${hola} Te escribo porque quedó pendiente ${que}. Cuando transfieras, mandame el comprobante por acá. ¿Querés que te pase de nuevo los datos para transferir? 😊`;
  }
  if (p.tipo === "PEDIDO") {
    const pagar = p.url ? ` Si querés dejarlo confirmado, lo podés pagar acá: ${p.url}` : " ¿Querés que te mande el enlace para pagarlo?";
    return `${hola} Te escribo porque quedó pendiente el pago de tu pedido N° ${p.numero} (${monto}).${pagar}\nCualquier duda, escribime y lo vemos 😊`;
  }
  return `${hola} Te escribo porque quedó pendiente la seña de tus copias (pedido N° ${p.numero}, ${monto}). ¿Querés que te mande de nuevo el enlace para pagarla? Si querés cambiar algo, decime y lo ajustamos 😊`;
}

export function marcaDe(p: PendienteDePago): string {
  return `${MARCA_RECORDATORIO} (pedido N° ${p.numero})`;
}
