import type { TipoEvento } from "./tipo-evento";

/**
 * Frases cortas (máx. 40 caracteres) para el collage de la historia.
 * Español rioplatense, cálidas, sin apellidos, sin emojis ni signos de pregunta.
 */
const FRASES: Record<TipoEvento, readonly string[]> = {
  XV: [
    "Una noche para recordar",
    "Quince años de pura magia",
    "Brillaste toda la noche",
    "Un sueño hecho fiesta",
    "Qué linda noche compartimos",
    "Bailamos hasta que se hizo de día",
    "Tu gran noche, tu gran momento",
    "Momentos que se quedan para siempre",
    "Una princesa, una fiesta inolvidable",
  ],
  BODA: [
    "El amor se celebra así",
    "Un día para guardar en el corazón",
    "Felicidades a los novios",
    "Juntos desde hoy y para siempre",
    "Sí, quiero. Y qué linda fiesta",
    "Un amor que se vive y se baila",
    "Brindamos por ustedes",
    "Una historia que recién empieza",
    "Qué día más hermoso",
  ],
  CUMPLE: [
    "A festejar como se debe",
    "Felices días, a disfrutar",
    "Un brindis por este día",
    "Brindamos por muchos años más",
    "Qué lindo es celebrar juntos",
    "Una fiesta con mucho cariño",
    "Rodeados de los que más queremos",
    "Un día para reír y disfrutar",
    "Que sigan los festejos",
  ],
  SESION: [
    "Una sesión llena de buena onda",
    "Momentos que valen oro",
    "Mirá qué lindo quedó",
    "Cada foto cuenta algo",
    "Recuerdos hechos imagen",
    "Un rato para guardar",
    "Naturalidad y mucho cariño",
    "Instantes que se quedan",
    "La luz justa, el momento justo",
  ],
  BAUTISMO: [
    "Un día muy especial en familia",
    "Bendecidos y felices",
    "Un momento para el corazón",
    "Rodeados de amor",
    "Un recuerdo para toda la vida",
    "Familia unida, día inolvidable",
    "Un paso lleno de ternura",
    "Gracias por acompañarnos",
    "Qué día tan emotivo",
  ],
  EMPRESA: [
    "Un gran encuentro",
    "Buena gente, buen momento",
    "Un evento para recordar",
    "Compartimos un gran día",
    "Trabajo en equipo, buenas risas",
    "Brindamos por lo que viene",
    "Momentos que unen",
    "Gracias por ser parte",
    "Un día que salió genial",
  ],
  OTRO: [
    "Un momento para recordar",
    "Qué lindo fue compartirlo",
    "Buenos momentos, buena compañía",
    "Un día que vale la pena",
    "Recuerdos que se quedan",
    "Gracias por estar",
    "Lo mejor, siempre acompañados",
    "Instantes que se guardan",
    "Una linda jornada",
  ],
};

/** Frase determinista: la misma semilla da siempre la misma frase (tolera negativas). */
export function fraseDelDia(tipo: TipoEvento, semilla: number): string {
  const lista = FRASES[tipo] ?? FRASES.OTRO;
  const n = Number.isFinite(semilla) ? Math.trunc(semilla) : 0;
  return lista[((n % lista.length) + lista.length) % lista.length];
}
