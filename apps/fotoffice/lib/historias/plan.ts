/**
 * Reglas puras de la cola de historias de eventos (sin base de datos, sin reloj propio:
 * todo depende de `ahora`, así el resultado es siempre el mismo para los mismos datos).
 */

export type Cuenta = "ESTUDIO" | "FOTOGRAFIA";
export type AjustesHistorias = { porDiaPorCuenta: number; porEvento: number; horarios: string[] };

/**
 * Los únicos horarios posibles (hora argentina): son los del cron que publica (`vercel.json`,
 * `/api/cron/historias-publicar`). Una historia a otra hora saldría recién en el siguiente.
 */
export const HORARIOS_FIJOS: readonly string[] = ["10:00", "12:00", "14:00", "17:00", "19:00", "21:00"];

export const AJUSTES_POR_DEFECTO: AjustesHistorias = {
  porDiaPorCuenta: 5,
  porEvento: 3,
  horarios: [...HORARIOS_FIJOS],
};

export const MIN_FOTOS = 51;
export const SEPARACION_DIAS = 2;
export const HORIZONTE_DIAS = 7;

const DIA_MS = 24 * 60 * 60 * 1000;
const ART_MS = 3 * 60 * 60 * 1000; // ART = UTC-3 fijo, sin horario de verano

export type GaleriaCandidata = {
  id: string;
  kind: string;
  status: string;
  archivedAt: Date | null;
  historiasActivas: boolean;
  fotosListas: number;
  publishedAt: Date | null;
  eventDate: Date | null;
};

export function galeriaEntra(g: GaleriaCandidata): boolean {
  return (
    g.historiasActivas &&
    g.kind === "ENTREGA" &&
    g.status === "PUBLICADA" &&
    g.archivedAt === null &&
    g.fotosListas >= MIN_FOTOS
  );
}

function esReciente(g: GaleriaCandidata, ahora: Date): boolean {
  if (!g.publishedAt || !g.eventDate) return false;
  const t = ahora.getTime();
  return t - g.publishedAt.getTime() <= 30 * DIA_MS && t - g.eventDate.getTime() <= 60 * DIA_MS;
}

/** Recientes primero; después por fecha de evento, la más nueva antes. Desempata por id. */
export function ordenarGalerias(gs: GaleriaCandidata[], ahora: Date): GaleriaCandidata[] {
  return [...gs].sort((a, b) => {
    const ra = esReciente(a, ahora) ? 0 : 1;
    const rb = esReciente(b, ahora) ? 0 : 1;
    if (ra !== rb) return ra - rb;
    const ea = a.eventDate?.getTime() ?? -Infinity;
    const eb = b.eventDate?.getTime() ?? -Infinity;
    if (ea !== eb) return eb > ea ? 1 : -1;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}

export type HistoriaExistente = {
  galeriaId: string;
  ordinal: number;
  /** EVENTO | ANIVERSARIO | CUMPLE. En dedicatorias `ordinal` es el año calendario. */
  motivo: string;
  cuenta: Cuenta;
  scheduleAt: Date;
  estado: string;
};
export type NuevaHistoria = {
  galeriaId: string;
  ordinal: number;
  cuenta: Cuenta;
  scheduleAt: Date;
  formato: "COLLAGE" | "VIDEO";
};

/** Galería 0 empieza en ESTUDIO, galería 1 en FOTOGRAFIA; dentro de la galería alterna (ordinal desde 1). */
export function cuentaDe(indiceGaleria: number, ordinal: number): Cuenta {
  return (indiceGaleria + ordinal) % 2 === 1 ? "ESTUDIO" : "FOTOGRAFIA";
}

/** `fecha` YYYY-MM-DD y `hhmm` HH:MM en hora argentina, devuelto como instante UTC. */
export function instanteART(fecha: string, hhmm: string): Date {
  return new Date(`${fecha}T${hhmm}:00.000-03:00`);
}

function fechaART(d: Date): string {
  return new Date(d.getTime() - ART_MS).toISOString().slice(0, 10);
}

function diasEntreFechas(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DIA_MS);
}

const NO_OCUPAN = new Set(["SACADA", "FALLIDA"]);

/**
 * Reparte las historias que faltan en los lugares libres de los próximos 7 días.
 * Orden: se recorren las galerías ordenadas y se agendan todos los ordinales de la galería i
 * antes de pasar a la i+1 (cada ordinal en el primer lugar libre que cumpla cuenta, tope diario
 * y separación de días respecto de la historia anterior de la misma galería).
 * Los ordinales ya usados (aunque estén SACADA o FALLIDA) no se vuelven a planificar.
 */
export function planificar(input: {
  ahora: Date;
  ajustes: AjustesHistorias;
  galerias: GaleriaCandidata[];
  existentes: HistoriaExistente[];
  formatoDe?: (ordinal: number) => "COLLAGE" | "VIDEO";
}): NuevaHistoria[] {
  const { ahora, ajustes, existentes } = input;
  const formatoDe = input.formatoDe ?? (() => "COLLAGE" as const);
  const limite = ahora.getTime() + HORIZONTE_DIAS * DIA_MS;

  // Lugares disponibles, de más temprano a más tarde.
  const horarios = [...ajustes.horarios].sort();
  const lugares: { instante: Date; dia: string }[] = [];
  const primerDia = Date.parse(`${fechaART(ahora)}T00:00:00Z`);
  for (let d = 0; d <= HORIZONTE_DIAS + 1; d++) {
    const dia = new Date(primerDia + d * DIA_MS).toISOString().slice(0, 10);
    for (const hhmm of horarios) {
      const instante = instanteART(dia, hhmm);
      if (instante.getTime() > ahora.getTime() && instante.getTime() <= limite) {
        lugares.push({ instante, dia });
      }
    }
  }

  const ocupados = new Set<string>(); // cuenta|instante
  const usadosPorDia = new Map<string, number>(); // cuenta|dia
  const ocupar = (cuenta: Cuenta, instante: Date) => {
    ocupados.add(`${cuenta}|${instante.getTime()}`);
    const k = `${cuenta}|${fechaART(instante)}`;
    usadosPorDia.set(k, (usadosPorDia.get(k) ?? 0) + 1);
  };
  for (const e of existentes) if (!NO_OCUPAN.has(e.estado)) ocupar(e.cuenta, e.scheduleAt);

  const resultado: NuevaHistoria[] = [];
  const ordenadas = ordenarGalerias(input.galerias.filter(galeriaEntra), ahora);

  ordenadas.forEach((g, i) => {
    // Sólo las del evento marcan ordinales y separación; las dedicatorias sólo ocupan lugar y cupo (arriba).
    const propias = existentes.filter((e) => e.galeriaId === g.id && e.motivo === "EVENTO");
    const ultimoOrdinal = propias.reduce((m, e) => Math.max(m, e.ordinal), 0);
    let ultimoDia: string | null = propias.length
      ? fechaART(new Date(Math.max(...propias.map((e) => e.scheduleAt.getTime()))))
      : null;

    // Si ya hay historias, se alterna a partir de la cuenta de la de mayor ordinal;
    // cuentaDe(i, n) sólo vale cuando la galería todavía no tiene ninguna.
    const ultima = propias.length
      ? propias.reduce((m, e) => (e.ordinal > m.ordinal ? e : m))
      : null;
    for (let ordinal = ultimoOrdinal + 1; ordinal <= ajustes.porEvento; ordinal++) {
      const cuenta: Cuenta = ultima
        ? (ordinal - ultima.ordinal) % 2 === 1
          ? ultima.cuenta === "ESTUDIO" ? "FOTOGRAFIA" : "ESTUDIO"
          : ultima.cuenta
        : cuentaDe(i, ordinal);
      const lugar = lugares.find(
        (l) =>
          !ocupados.has(`${cuenta}|${l.instante.getTime()}`) &&
          (usadosPorDia.get(`${cuenta}|${l.dia}`) ?? 0) < ajustes.porDiaPorCuenta &&
          (ultimoDia === null || diasEntreFechas(ultimoDia, l.dia) >= SEPARACION_DIAS),
      );
      if (!lugar) break; // los ordinales siguientes quedarían aún más lejos
      ocupar(cuenta, lugar.instante);
      ultimoDia = lugar.dia;
      resultado.push({
        galeriaId: g.id,
        ordinal,
        cuenta,
        scheduleAt: lugar.instante,
        formato: formatoDe(ordinal),
      });
    }
  });

  return resultado;
}
