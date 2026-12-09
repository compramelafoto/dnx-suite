/**
 * Dedicatorias: aniversarios (BODA, todos los años) y cumpleaños (XV: «Feliz cumple» a los 16
 * y 17, «Felices 18 años» a los 18, y después ninguno) de las galerías de fiesta.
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
  /** XV: fecha de nacimiento de la quinceañera; si es válida, el saludo sale el día del cumpleaños. */
  fechaNacimiento?: string | null;
};

export type Dedicatoria = {
  galeriaId: string;
  motivo: "ANIVERSARIO" | "CUMPLE";
  anio: number;
  fecha: string;
  titulo: string;
  texto: string | null;
};

/** Hasta esta edad se saluda a las quinceañeras: los 18 son la última (pedido de Daniel, 09/12). */
export const EDAD_ULTIMO_SALUDO = 18;

/** «Felices 18 años» a los 18, que es una edad importante; cualquier otro año, «Feliz cumple». */
export function tituloCumple(edad: number): string {
  return edad === EDAD_ULTIMO_SALUDO ? "Felices 18 años" : "Feliz cumple";
}

export function tituloDedicatoria(tipo: "XV" | "BODA", aniosDesdeEvento: number): string {
  if (tipo === "BODA") return "Feliz aniversario";
  return tituloCumple(15 + aniosDesdeEvento);
}

/** Años cumplidos el día `fecha` por quien nació el día `nacimiento` (ambos "YYYY-MM-DD"). */
export function edadEn(nacimiento: string, fecha: string): number {
  const anios = Number(fecha.slice(0, 4)) - Number(nacimiento.slice(0, 4));
  return fecha.slice(5) < nacimiento.slice(5) ? anios - 1 : anios;
}

/**
 * La fecha de nacimiento sirve si el día de la fiesta tenía entre 14 y 16 años: así un año mal
 * cargado en el cuestionario («5/9/2025») no dispara saludos absurdos y se usa la fecha de la fiesta.
 */
export function nacimientoValido(nacimiento: string | null | undefined, fechaFestejo: string): nacimiento is string {
  if (!nacimiento || !/^\d{4}-\d{2}-\d{2}$/.test(nacimiento)) return false;
  const edad = edadEn(nacimiento, fechaFestejo);
  return edad >= 14 && edad <= 16;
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
    if (g.tipo === "XV" && nacimientoValido(g.fechaNacimiento, g.fechaFestejo)) {
      // Con fecha de nacimiento: el día del cumpleaños, siempre después de la fiesta.
      const nac = g.fechaNacimiento;
      const anioNac = Number(nac.slice(0, 4));
      const mes = Number(nac.slice(5, 7));
      const dia = Number(nac.slice(8, 10));
      for (let anio = Math.max(y0, Number(g.fechaFestejo.slice(0, 4))); anio <= y1; anio++) {
        const d = mes === 2 && dia === 29 && !bisiesto(anio) ? 28 : dia;
        const fecha = `${anio}-${dos(mes)}-${dos(d)}`;
        if (anio - anioNac > EDAD_ULTIMO_SALUDO) break; // después de los 18 no se saluda más
        if (fecha < desde || fecha > hasta || fecha <= g.fechaFestejo) continue;
        out.push({ galeriaId: g.id, motivo: "CUMPLE", anio, fecha, titulo: tituloCumple(anio - anioNac), texto: g.nombres });
      }
      continue;
    }
    // Se cuenta desde el año del festejo: un XV del 31/12 que pasó la medianoche cumple el 01/01.
    const anioEvento = Number(g.fechaFestejo.slice(0, 4));
    const mes = Number(g.fechaFestejo.slice(5, 7));
    const dia = Number(g.fechaFestejo.slice(8, 10));
    for (let anio = Math.max(y0, anioEvento + 1); anio <= y1; anio++) {
      // Sin nacimiento, la quinceañera tenía 15 el día de la fiesta: hasta los 18 y nada más.
      if (g.tipo === "XV" && 15 + (anio - anioEvento) > EDAD_ULTIMO_SALUDO) break;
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
