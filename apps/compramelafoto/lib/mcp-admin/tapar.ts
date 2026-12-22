/**
 * Tapa datos personales en textos libres (casos de soporte, nombres) antes de que
 * los vea Claude. Ante la duda se tapa; sólo se respetan los números de pedido y
 * álbum (hasta 7 cifras), los montos con «$» y las fechas y horas.
 */

// Enlaces: con «http», con «www.» o dominio seguido de una ruta (wa.me/549…).
const ENLACE =
  /(?<![\p{L}\p{N}@._-])(?:https?:\/\/|www\.|(?=(?:[a-z0-9-]+\.)+[a-z]{2,}\/))[^\s<>"']+/giu;
// El «lookbehind» hace que se pruebe una sola vez por palabra (sin costo cuadrático).
const CORREO =
  /(?<![\p{L}\p{M}\p{N}._%+-])[\p{L}\p{M}\p{N}._%+-]+@[\p{L}\p{M}\p{N}-]+(?:\.[\p{L}\p{M}\p{N}-]+)+/gu;

// Montos con «$», fechas y horas: ninguna regla numérica los toca.
const INTOCABLE = new RegExp(
  "(" +
    [
      String.raw`\$[ \t\u00a0]{0,3}\d+(?:[.,]\d+)*`,
      String.raw`(?<!\d)(?:19|20)\d{2}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])(?![-.]?\d)`,
      String.raw`(?<!\d)(?:0?[1-9]|[12]\d|3[01])\/(?:0?[1-9]|1[0-2])(?:\/(?:\d{4}|\d{2}))?(?!\d)`,
      // Con guiones sólo con año de cuatro cifras: «15-12-34-56» es un teléfono.
      // (Con año de dos cifras no llega a 8 y no se taparía igual.)
      String.raw`(?<!\d)(?:0?[1-9]|[12]\d|3[01])-(?:0?[1-9]|1[0-2])-(?:19|20)\d{2}(?![-.]?\d)`,
      String.raw`(?<!\d)(?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d)?(?!\d)`,
    ].join("|") +
    ")",
);

const DOCUMENTO_CON_ETIQUETA =
  /(?<!\p{L})((?:d\.n\.i\.|dni|documento|cuit|cuil)(?!\p{L})[ \t:.#°º-]{0,5}(?:n(?:ro|[°º])\.?[ \t:]{0,3})?)\d(?:[ .-]?\d){5,10}(?!\d)/giu;
const CUIT = /(?<!\d)(?:20|23|24|27|30|33|34)[ .-]?\d{8}[ .-]?\d(?!\d)/g;
const DNI_CON_PUNTOS = /(?<!\d|\d\.)\d{1,2}\.\d{3}\.\d{3}(?!\d|\.\d)/g;
// Tanda de cifras con los separadores típicos de un teléfono (sin saltos de línea).
const TANDA = /\+?\(?\d(?:[ \t\u00a0.()/–-]*\d)*/g;

function taparEnlace(enlace: string): string {
  const cola = /[.,;:!?)\]}]*$/.exec(enlace)?.[0] ?? "";
  const host = enlace
    .slice(0, enlace.length - cola.length)
    .replace(/^https?:\/\//i, "")
    .split(/[/?#]/)[0]
    .split("@")
    .pop();
  return `[enlace a ${host}]${cola}`;
}

function taparTanda(tanda: string): string {
  const cifras = tanda.replace(/\D/g, "").length;
  if (cifras < 8) return tanda;
  // Un «(» suelto es puntuación del texto, no parte del número.
  const abre = tanda.startsWith("(") && !tanda.includes(")") ? "(" : "";
  // Más de 15 cifras no es un teléfono (CBU, por ejemplo), pero tampoco sale.
  return abre + (cifras > 15 ? "[número]" : "[teléfono]");
}

function taparNumeros(texto: string): string {
  return texto
    .split(INTOCABLE)
    .map((parte, i) =>
      // Los índices impares son los pedazos intocables que separó `split`.
      i % 2 === 1
        ? parte
        : parte
            .replace(DOCUMENTO_CON_ETIQUETA, "$1[documento]")
            .replace(CUIT, "[documento]")
            .replace(DNI_CON_PUNTOS, "[documento]")
            .replace(TANDA, taparTanda),
    )
    .join("");
}

/** Minúsculas y sin tildes, recordando de qué posición del original salió cada letra. */
function normalizar(texto: string): { plano: string; origen: number[] } {
  let plano = "";
  const origen: number[] = [];
  let i = 0;
  for (const letra of texto) {
    const base = letra.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace("’", "'");
    for (let j = 0; j < base.length; j++) origen.push(i);
    plano += base;
    i += letra.length;
  }
  origen.push(texto.length);
  return { plano, origen };
}

const PARTICULAS = new Set(["del", "las", "los", "van", "von", "der"]);

/** Las palabras del apellido: lo que va antes de la coma, o todo menos el primer nombre. */
function apellidos(nombreCompleto: string): string[] {
  const { plano } = normalizar(nombreCompleto.trim());
  const coma = plano.indexOf(",");
  const palabras = coma >= 0 ? plano.slice(0, coma).split(/\s+/) : plano.split(/\s+/).slice(1);
  return palabras
    .flatMap((p) => [p, ...p.split("-")])
    .map((p) => p.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, ""))
    .filter((p) => p.length >= 3 && !PARTICULAS.has(p));
}

function taparApellidos(texto: string, nombreCompleto: string): string {
  const buscados = apellidos(nombreCompleto);
  if (buscados.length === 0) return texto;

  // Los más largos primero: «garcia-lorca» antes que «garcia».
  const alternativas = buscados
    .sort((a, b) => b.length - a.length)
    .map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("|");
  const patron = new RegExp(`(?<![\\p{L}\\p{N}])(?:${alternativas})(?![\\p{L}\\p{N}])`, "gu");

  const { plano, origen } = normalizar(texto);
  let resultado = "";
  let desde = 0;
  for (const m of plano.matchAll(patron)) {
    resultado += `${texto.slice(desde, origen[m.index])}[apellido]`;
    desde = origen[m.index + m[0].length];
  }
  return resultado + texto.slice(desde);
}

/** `nombreCompleto` es el de la persona del caso: su apellido también se tapa. */
export function taparDatos(texto: string | null, nombreCompleto?: string | null): string {
  if (!texto) return "";
  const limpio = taparNumeros(texto.replace(ENLACE, taparEnlace).replace(CORREO, "[correo]"));
  return nombreCompleto ? taparApellidos(limpio, nombreCompleto) : limpio;
}

/** Primer nombre, o `null` si no se puede saber cuál es sin arriesgar un dato. */
export function nombreDePila(nombre: string | null): string | null {
  const limpio = nombre?.trim() ?? "";
  if (/[@,\d]/.test(limpio)) return null;
  return limpio.split(/\s+/)[0] || null;
}

/** El nombre o el estudio sólo sirven si no esconden un correo, teléfono o enlace. */
function nombrePublicable(valor: string | null): string | null {
  const limpio = valor?.trim() ?? "";
  if (!limpio || limpio.includes("@") || taparDatos(limpio) !== limpio) return null;
  return limpio;
}

export function nombreFotografo(u: {
  id: number;
  name: string | null;
  companyName: string | null;
}): string {
  const nombre = nombrePublicable(u.name);
  const estudio = nombrePublicable(u.companyName);
  if (nombre && estudio) return `${nombre} (${estudio}) #${u.id}`;
  return `${nombre ?? estudio ?? "Fotógrafo"} #${u.id}`;
}
