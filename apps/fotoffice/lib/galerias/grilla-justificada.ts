// Cálculo puro de la grilla justificada (filas de igual ancho, estilo Google Fotos).
// Sin acceso a base de datos ni a APIs de Node: lo usa un componente cliente.

export type CeldaJustificada = { id: string; ancho: number; alto: number };

// Proporción (ancho/alto) que se usa cuando la foto no trae medidas válidas.
export const PROPORCION_DE_RESERVA = 1.5;

type FotoMedida = { id: string; width: number | null; height: number | null };

function proporcionDe(foto: FotoMedida): number {
  const p = foto.width && foto.height ? foto.width / foto.height : NaN;
  return Number.isFinite(p) && p > 0 ? p : PROPORCION_DE_RESERVA;
}

export function filasJustificadas(
  fotos: readonly FotoMedida[],
  anchoContenedor: number,
  altoObjetivo: number,
  separacion: number,
): CeldaJustificada[][] {
  if (!(anchoContenedor > 0) || fotos.length === 0) return [];

  const filas: CeldaJustificada[][] = [];
  let fila: { id: string; proporcion: number }[] = [];
  let sumaAnchos = 0; // Σ(altoObjetivo · proporción) de la fila en curso

  for (const foto of fotos) {
    const proporcion = proporcionDe(foto);
    fila.push({ id: foto.id, proporcion });
    sumaAnchos += altoObjetivo * proporcion;

    // Mientras no se pase del ancho, la fila sigue abierta.
    if (sumaAnchos + separacion * (fila.length - 1) < anchoContenedor) continue;

    // Se pasó: se escala la fila para que ocupe exactamente el ancho.
    const escala = (anchoContenedor - separacion * (fila.length - 1)) / sumaAnchos;
    filas.push(
      fila.map((c) => ({ id: c.id, ancho: altoObjetivo * c.proporcion * escala, alto: altoObjetivo * escala })),
    );
    fila = [];
    sumaAnchos = 0;
  }

  // La última fila no se estira: queda con el alto objetivo.
  if (fila.length > 0) {
    filas.push(fila.map((c) => ({ id: c.id, ancho: altoObjetivo * c.proporcion, alto: altoObjetivo })));
  }
  return filas;
}
