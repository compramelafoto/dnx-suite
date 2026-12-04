/** Segundos que se muestra cada foto en la presentación de diapositivas. */
export const SEGUNDOS_POR_DIAPOSITIVA = 4;

/** Índice de la diapositiva que sigue; después de la última vuelve a la primera. */
export function siguienteIndice(actual: number, total: number): number {
  if (total <= 0) return 0;
  return (actual + 1) % total;
}

/** Las próximas `cuantas` fotos (en forma circular, sin repetir y sin la actual) cuya vista conviene pedir de antemano. */
export function idsAPrecargar(actual: number, ids: string[], cuantas = 3): string[] {
  const salida: string[] = [];
  const total = ids.length;
  for (let paso = 1; paso < total && salida.length < cuantas; paso++) {
    const id = ids[(actual + paso) % total];
    if (id !== ids[actual] && !salida.includes(id)) salida.push(id);
  }
  return salida;
}

/** Las vistas firmadas duran 1 h; se renuevan a los 50 minutos para no mostrar una vencida. */
export const VIDA_VISTA_MS = 50 * 60 * 1000;

/** ¿Hay que (volver a) pedir la vista? `pedidaEn` es el momento en que llegó la URL; sin dato, falta. */
export function vistaVencida(pedidaEn: number | undefined, ahora: number): boolean {
  return pedidaEn === undefined || ahora - pedidaEn >= VIDA_VISTA_MS;
}

/**
 * Qué ids pedir al servidor ahora. Si la actual y las próximas `adelante` están vigentes no se pide nada;
 * si no, se pide de una sola vez un lote (hasta `lote`) desde la actual hacia adelante, en forma circular,
 * salteando las vigentes y las que ya están en camino.
 */
export function idsAPedir(p: {
  actual: number;
  ids: string[];
  /** Momento en que llegó la URL de cada foto. */
  llegadas: Readonly<Record<string, number>>;
  enCamino: ReadonlySet<string>;
  /** Fotos que el servidor no devolvió (borradas, ocultas o sin firma): no se vuelven a pedir. */
  noDisponibles?: ReadonlySet<string>;
  ahora: number;
  adelante?: number;
  lote?: number;
}): string[] {
  const { actual, llegadas, enCamino, ahora } = p;
  const ids = p.noDisponibles ? p.ids.filter((id) => !p.noDisponibles!.has(id)) : p.ids;
  const adelante = p.adelante ?? 3;
  const lote = p.lote ?? 12;
  const total = ids.length;
  if (total === 0) return [];
  const vigente = (id: string) => !vistaVencida(llegadas[id], ahora);
  const enVentana = [0, ...Array.from({ length: Math.min(adelante, total - 1) }, (_, i) => i + 1)].map((d) => ids[(actual + d) % total]);
  if (enVentana.every(vigente)) return [];
  const salida: string[] = [];
  for (let paso = 0; paso < total && salida.length < lote; paso++) {
    const id = ids[(actual + paso) % total];
    if (!vigente(id) && !enCamino.has(id)) salida.push(id);
  }
  return salida;
}
