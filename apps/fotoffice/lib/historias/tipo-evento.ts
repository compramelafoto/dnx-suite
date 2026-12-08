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
// «Nombre y Nombre»: dos palabras con mayúscula unidas por « y » (sensible a mayúsculas).
const RE_PAREJA = /(?<![\p{L}])\p{Lu}[\p{L}'’]+ y \p{Lu}[\p{L}'’]+/u;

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
  // Último recurso, y sólo si nada anterior coincidió: «Sofía y Franco».
  if (RE_PAREJA.test(texto)) return "BODA";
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
    "evento", "fiesta", "festejo", "celebracion", "celebración", "primera", "primer", "dia", "día",
  ].map(sinTildes),
);

// Si aparece alguna de estas, lo que sigue suele ser un apellido: no se arriesga.
const PALABRAS_APELLIDO_SIGUE = new Set(["familia", "flia", "sres", "sr", "sra", "srta"]);

type Token = { texto: string; esNombre: boolean };

function tokenizar(segmento: string): Token[] {
  return segmento
    .split(/[\s\-–—_,.;:/()]+/)
    .filter(Boolean)
    .map((t) => ({
      texto: t,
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

export function nombreParaHistoria(nombreGaleria: string, tipo: TipoEvento): string | null {
  const texto = (nombreGaleria ?? "").replace(/\s+/g, " ").trim();
  if (!texto || tipo === "EMPRESA") return null;

  const sinArt = sinTildes(texto);
  if (sinArt.split(/[\s\-–—_,.;:/()]+/).some((p) => PALABRAS_APELLIDO_SIGUE.has(p))) return null;

  if (tipo === "XV") {
    const n = primerNombre(texto);
    return n ? `XV de ${n}` : null;
  }

  // Pareja «Nombre y Nombre»: sólo los dos primeros nombres, sin apellidos.
  const corte = texto.search(/\s+y\s+/i);
  if (corte > 0) {
    const antes = primerNombre(texto.slice(0, corte));
    const despues = primerNombre(texto.slice(corte).replace(/^\s+y\s+/i, ""));
    if (antes && despues) return `${antes} y ${despues}`;
  }

  // Un tipo OTRO sólo da nombre si es del estilo «Fotos de Nombre Apellido».
  // Sin esa pista («Cata de Vinos - Segreto») no se inventa: pieza sin nombre.
  if (tipo === "OTRO" && !/^fotos?\s+de\s/i.test(sinArt)) return null;

  return primerNombre(texto);
}
