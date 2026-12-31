/** Plazo y vencimiento de lo que hay «para aprobar». Módulo PURO. */

export function venceLaAprobacion(creadaEn: Date, plazoHoras: number): Date {
  return new Date(creadaEn.getTime() + plazoHoras * 3_600_000);
}

export function estaVencida(venceEn: Date, ahora: Date): boolean {
  return venceEn.getTime() <= ahora.getTime();
}
