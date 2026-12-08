/**
 * Tipo de evento y nombre para la pieza de las «historias de eventos».
 *
 * Regla de privacidad que manda sobre todo lo demás: la pieza NUNCA muestra
 * apellidos. De un «Nombre Apellido» se conserva sólo el primer nombre; de una
 * pareja, sólo los dos primeros nombres. Ante la duda se devuelve `null` y la
 * pieza sale sin nombre.
 *
 * Nota para quien llame (Task 10): si la galería tiene `nombreHistoria`
 * cargado a mano (`FotofficeGaleria.nombreHistoria`), ese valor gana siempre y
 * estas funciones ni se consultan. Acá no se aplica ese override.
 */

export type TipoEvento = "XV" | "BODA" | "CUMPLE" | "SESION" | "BAUTISMO" | "EMPRESA" | "OTRO";

// «15» suelto (no dentro de 2015, ni de una fecha como 15/03 o 15-03).
const RE_XV = /\bxv\b|(?<![\d/.\-:])15(?![\d/.\-:])|quince/i;
const RE_BODA = /boda|casamiento|civil/i;
const RE_CUMPLE = /cumple/i;
const RE_EDAD = /(?<!\d)\d{2} años\b/i;
const RE_SESION = /sesi[oó]n|book|newborn|embaraz/i;
const RE_BAUTISMO = /bautismo|bautizo|comuni[oó]n/i;
// «Nombre 80»: un solo nombre seguido de una edad de dos cifras.
const RE_NOMBRE_EDAD = /^\p{Lu}\p{Ll}+ \d{2}$/u;
const RE_FOTOS_DE = /^\s*fotos?\s+de\s/i;

/** «&» y « Y » se tratan como « y ». */
function unificarConector(texto: string): string {
  return texto.replace(/\s*&\s*/g, " y ").replace(/\s+y\s+/gi, " y ").replace(/\s+/g, " ").trim();
}

export function adivinarTipoEvento(nombre: string): TipoEvento {
  const texto = (nombre ?? "").trim();
  if (!texto) return "OTRO";
  // Si dice «cumple» gana el cumpleaños, aunque haya un 15 («Cumple 15 de Mora»).
  if (RE_CUMPLE.test(texto)) return "CUMPLE";
  if (RE_XV.test(texto)) return "XV";
  if (RE_BODA.test(texto)) return "BODA";
  if (RE_SESION.test(texto)) return "SESION";
  if (RE_BAUTISMO.test(texto)) return "BAUTISMO";
  if (RE_EDAD.test(texto)) return "CUMPLE";
  if (RE_NOMBRE_EDAD.test(texto)) return "CUMPLE";
  // Último recurso, y sólo si nada anterior coincidió: «Sofía y Franco».
  if (parejaDe(texto)) return "BODA";
  return "OTRO";
}

function sinTildes(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

// Palabras que no son nombres de persona (tipo de evento, conectores, genéricos).
const PALABRAS_NO_NOMBRE = new Set(
  [
    "fotos", "foto", "de", "del", "la", "el", "los", "las", "y", "e", "con", "en", "mi", "nuestro", "nuestra",
    "xv", "quince", "boda", "casamiento", "civil", "cumple", "cumpleanos", "cumpleaños", "anos", "años", "ano", "año",
    "sesion", "sesión", "book", "newborn", "embarazo", "bautismo", "bautizo", "comunion", "comunión",
    "aniversario", "pre", "previa", "evento", "fiesta", "festejo", "celebracion", "celebración", "primera", "primer", "dia", "día",
  ].map(sinTildes),
);

// Si aparece alguna de estas, lo que sigue suele ser un apellido: no se arriesga.
const PALABRAS_APELLIDO_SIGUE = new Set(["familia", "flia", "sres", "sr", "sra", "srta"]);

type Token = { texto: string; esNombre: boolean; minuscula: boolean };

function tokenizar(segmento: string): Token[] {
  return segmento
    .split(/[\s\-–—_,.;:/()]+/)
    .filter(Boolean)
    .map((t) => ({
      texto: t,
      minuscula: /^\p{Ll}/u.test(t) && !PALABRAS_NO_NOMBRE.has(sinTildes(t)),
      esNombre:
        /^\p{Lu}[\p{L}'’]*$/u.test(t) && t.length >= 2 && !PALABRAS_NO_NOMBRE.has(sinTildes(t)),
    }));
}

function normalizarMayusculas(t: string): string {
  // «SOFIA» -> «Sofia»; el resto queda como viene.
  return t.length > 1 && t === t.toUpperCase() ? t[0] + t.slice(1).toLowerCase() : t;
}

function primerNombre(segmento: string): string | null {
  const t = tokenizar(segmento).find((x) => x.esNombre);
  return t ? normalizarMayusculas(t.texto) : null;
}

/**
 * «Nombre y Nombre» sólo si, quitando palabras del tipo («Boda», «Fiesta de XV»…)
 * y números, quedan exactamente un nombre, «y» y otro nombre. Nunca en «Fotos de …»
 * ni en la cola de un texto más largo.
 */
function parejaDe(texto: string): [string, string] | null {
  if (RE_FOTOS_DE.test(texto)) return null;
  const t = tokenizar(unificarConector(texto)).filter(
    (x) => x.texto === "y" || (!PALABRAS_NO_NOMBRE.has(sinTildes(x.texto)) && !/^\d+$/.test(x.texto)),
  );
  if (t.length === 3 && t[1].texto === "y" && t[0].esNombre && t[2].esNombre) {
    return [normalizarMayusculas(t[0].texto), normalizarMayusculas(t[2].texto)];
  }
  return null;
}

/** Sólo los nombres de pila («Jazmin», «Sofía y Franco»), sin palabra de tipo. */
export function nombresDePila(nombreGaleria: string, tipo: TipoEvento): string | null {
  const original = (nombreGaleria ?? "").replace(/\s+/g, " ").trim();
  if (!original || tipo === "EMPRESA") return null;
  const texto = unificarConector(original);

  const sinArt = sinTildes(texto);
  if (sinArt.split(/[\s\-–—_,.;:/()]+/).some((p) => PALABRAS_APELLIDO_SIGUE.has(p))) return null;

  const esFotosDe = RE_FOTOS_DE.test(texto);
  const pareja = parejaDe(texto);

  if (tipo === "XV") {
    if (pareja) return `${pareja[0]} y ${pareja[1]}`;
    const n = primerNombre(texto);
    return n;
  }

  if (pareja) return `${pareja[0]} y ${pareja[1]}`;

  // Frases con palabras en minúscula («Mantas para el Mundo») no son nombres.
  // «Fotos de …» queda exento: ahí siempre va el primer nombre.
  const tokens = tokenizar(texto);
  if (!esFotosDe && tokens.some((t) => t.minuscula)) return null;

  if (tipo === "OTRO" && !esFotosDe) {
    // Una sola palabra con aspecto de nombre («Agus»). Siglas y similares, no.
    if (tokens.length === 1 && /^\p{Lu}\p{L}{2,}$/u.test(texto) && texto !== texto.toUpperCase() && tokens[0].esNombre) {
      return texto;
    }
    return null;
  }

  // Una boda son dos personas: con un solo nombre («Casamiento Pérez») puede ser
  // un apellido, así que no se arriesga.
  if (tipo === "BODA") return null;

  if (esFotosDe) {
    // Sigla de hasta 3 letras en mayúsculas («GAP»): no es un nombre.
    const primero = tokens.find((t) => t.esNombre);
    if (primero && primero.texto.length <= 3 && primero.texto === primero.texto.toUpperCase()) return null;
  }

  return primerNombre(texto);
}

/**
 * Nombre del evento para la pieza: «XV Jazmin», «Boda de Sofía y Franco»,
 * «Cumple Juan», «Comunión Eloy», «Sesión Guillermina». Para «OTRO» sólo el
 * nombre de pila. Sin nombre confiable devuelve `null` (no se muestra sólo la palabra).
 */
export function nombreDelEvento(nombreGaleria: string, tipo: TipoEvento): string | null {
  const nombre = nombresDePila(nombreGaleria, tipo);
  if (!nombre) return null;
  switch (tipo) {
    case "XV":
      return `XV ${nombre}`;
    case "BODA":
      return `Boda de ${nombre}`;
    case "CUMPLE":
      return `Cumple ${nombre}`;
    case "SESION":
      return `Sesión ${nombre}`;
    case "BAUTISMO":
      return /comuni[oó]n/i.test(nombreGaleria ?? "") ? `Comunión ${nombre}` : `Bautismo ${nombre}`;
    default:
      return nombre;
  }
}
