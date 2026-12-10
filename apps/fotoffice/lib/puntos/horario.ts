// Horario de atención de un punto de recepción. Módulo PURO (sin base ni server-only).
// La hora se lee en Buenos Aires (UTC−3, sin horario de verano), como `diaEnBuenosAires`.

export type HorarioPunto = { horaDesde: number; horaHasta: number; dias: number[] };

const HORA_MS = 3_600_000;

const partesBA = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Argentina/Buenos_Aires",
  weekday: "short",
  hour: "2-digit",
  hourCycle: "h23",
});

const DIAS_SEMANA = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const NOMBRES_DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

/** Día de la semana (0 = domingo … 6 = sábado) y hora (0–23) en Buenos Aires. */
function diaYHoraBA(d: Date): { dia: number; hora: number } {
  const partes = partesBA.formatToParts(d);
  const dia = DIAS_SEMANA.indexOf(partes.find((p) => p.type === "weekday")?.value ?? "");
  const hora = Number(partes.find((p) => p.type === "hour")?.value ?? "0") % 24;
  return { dia, hora };
}

/** ¿El turno que arranca en `inicio` cae en un día de atención y empieza antes de la hora de cierre? */
export function dentroDelHorario(p: HorarioPunto, inicio: Date): boolean {
  const { dia, hora } = diaYHoraBA(inicio);
  const h = hora + (inicio.getUTCMinutes() / 60); // Buenos Aires tiene minutos iguales a UTC
  return p.dias.includes(dia) && h >= p.horaDesde && h < p.horaHasta;
}

/**
 * El primer turno válido, en punto de hora, que sea ≥ `pedido` y > `ahora`.
 * Si no hay ninguno en las próximas dos semanas (horario sin días), devuelve el pedido tal cual.
 */
export function horarioSugerido(p: HorarioPunto, pedido: Date, ahora: Date): Date {
  const base = Math.max(pedido.getTime(), ahora.getTime() + 1);
  let t = Math.ceil(base / HORA_MS) * HORA_MS; // Buenos Aires tiene offset de horas enteras
  for (let i = 0; i < 24 * 14; i++, t += HORA_MS) {
    if (dentroDelHorario(p, new Date(t))) return new Date(t);
  }
  return pedido;
}

/** "de lunes a sábado, de 8 a 19 h" (o "lunes, miércoles y viernes, de 8 a 19 h"). */
export function textoDelHorario(p: HorarioPunto): string {
  const dias = [...new Set(p.dias)].filter((d) => d >= 0 && d <= 6).sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
  const horas = `de ${p.horaDesde} a ${p.horaHasta} h`;
  if (dias.length === 0) return horas;
  const ordenados = dias.map((d) => (d + 6) % 7); // lunes = 0
  const corrido = ordenados.every((v, i) => i === 0 || v === ordenados[i - 1] + 1);
  let texto: string;
  if (corrido && dias.length >= 3) {
    texto = `de ${NOMBRES_DIAS[dias[0]]} a ${NOMBRES_DIAS[dias[dias.length - 1]]}`;
  } else {
    const n = dias.map((d) => NOMBRES_DIAS[d]);
    texto = n.length === 1 ? n[0] : `${n.slice(0, -1).join(", ")} y ${n[n.length - 1]}`;
  }
  return `${texto}, ${horas}`;
}
