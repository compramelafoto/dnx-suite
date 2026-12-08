/**
 * Dedicatorias: aniversarios (BODA) y cumpleaños (XV) de las galerías de fiesta.
 * Fechas "YYYY-MM-DD" en hora de Argentina; sólo se opera sobre texto/componentes.
 */
export type GaleriaFestejo = {
  id: string;
  tipo: "XV" | "BODA";
  fechaEvento: string;
  fechaFestejo: string;
  nombres: string | null;
  revisar: boolean;
  historiasActivas: boolean;
};

export type Dedicatoria = {
  galeriaId: string;
  motivo: "ANIVERSARIO" | "CUMPLE";
  anio: number;
  fecha: string;
  titulo: string;
  texto: string | null;
};

export function tituloDedicatoria(tipo: "XV" | "BODA", aniosDesdeEvento: number): string {
  if (tipo === "BODA") return "Feliz aniversario";
  const edad = 15 + aniosDesdeEvento;
  return edad <= 20 ? `Felices ${edad}` : "Feliz cumple";
}

const bisiesto = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const dos = (n: number) => String(n).padStart(2, "0");

export function dedicatoriasEntre(
  gs: GaleriaFestejo[],
  desde: string,
  hasta: string,
): Dedicatoria[] {
  const out: Dedicatoria[] = [];
  const y0 = Number(desde.slice(0, 4));
  const y1 = Number(hasta.slice(0, 4));
  for (const g of gs) {
    if (g.revisar || !g.historiasActivas) continue;
    // Se cuenta desde el año del festejo: un XV del 31/12 que pasó la medianoche cumple el 01/01.
    const anioEvento = Number(g.fechaFestejo.slice(0, 4));
    const mes = Number(g.fechaFestejo.slice(5, 7));
    const dia = Number(g.fechaFestejo.slice(8, 10));
    for (let anio = Math.max(y0, anioEvento + 1); anio <= y1; anio++) {
      const d = mes === 2 && dia === 29 && !bisiesto(anio) ? 28 : dia;
      const fecha = `${anio}-${dos(mes)}-${dos(d)}`;
      if (fecha < desde || fecha > hasta) continue;
      out.push({
        galeriaId: g.id,
        motivo: g.tipo === "BODA" ? "ANIVERSARIO" : "CUMPLE",
        anio,
        fecha,
        titulo: tituloDedicatoria(g.tipo, anio - anioEvento),
        texto: g.nombres,
      });
    }
  }
  return out.sort((a, b) => a.fecha.localeCompare(b.fecha) || a.galeriaId.localeCompare(b.galeriaId));
}
