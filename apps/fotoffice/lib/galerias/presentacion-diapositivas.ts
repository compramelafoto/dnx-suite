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
