/**
 * Tapa datos personales en textos libres (casos de soporte, nombres) antes de que
 * los vea Claude. Ante la duda se tapa; sólo se respetan los números de pedido y
 * álbum (hasta 7 cifras), los montos con «$» y las fechas y horas.
 */

// Enlaces: con «http», con «www.» o dominio seguido de una ruta (wa.me/549…).
const ENLACE =
  /(?<![\p{L}\p{N}@._-])(?:https?:\/\/|www\.|(?=(?:[a-z0-9-]+\.)+[a-z]{2,}\/))[^\s<>"']+/giu;
// También los mal escritos: sin «.com», con espacios junto a la «@» o coma por punto.
// Con espacios se exige la terminación («son 3 @ 500» no es un correo).
const USUARIO = String.raw`[\p{L}\p{M}\p{N}._%+-]+`;
const DOMINIO = String.raw`[\p{L}\p{M}\p{N}-]+`;
const TERMINACION = String.raw`(?:(?:(?: {1,2}[.,] {0,2}|[.,] {1,2})(?:com|net|org|ar)(?![\p{L}\p{N}])|[.,]${DOMINIO}))`;
// El «lookbehind» hace que se pruebe una sola vez por palabra (sin costo cuadrático).
const CORREO = new RegExp(
  String.raw`(?<![\p{L}\p{M}\p{N}._%+-])${USUARIO}(?:@${DOMINIO}${TERMINACION}*` +
    String.raw`|(?: {1,2}@ {0,2}| {0,2}@ {1,2})${DOMINIO}${TERMINACION}+)`,
  "giu",
);

// Lo que puede haber entre los grupos de un teléfono.
const SEPARADORES = String.raw`[ .()/_|*-]*`;
// Exactamente `n` cifras o más a continuación, separadas como en un teléfono.
const siguen = (n: number) => `(?:${SEPARADORES}\\d){${n}}`;
// El número que sigue a «pedido» no se protege si junto con lo que viene arma un
// teléfono (2 a 4 cifras primero y 8 o más en total).
const NUMERO_SOLO =
  "(?:" +
  [
    // Salvo que lo que viene sea una cantidad («1200 fotos») u otro número completo.
    String.raw`\d{1,7}(?= \d{1,4} (?:fotos|copias)(?!\p{L}))`,
    String.raw`\d{1,7}(?=(?: - | ?, ?| y | e )${siguen(8)})`,
    String.raw`\d(?!\d)`,
    String.raw`\d{5,7}(?!\d)`,
    ...[2, 3, 4].map((n) => String.raw`\d{${n}}(?!\d|${siguen(8 - n)}| ?, ?\d{6})`),
  ].join("|") +
  ")";
const ITEM = String.raw`\d{4,7}(?!\d)`;
// Una lista sólo si todos tienen de 4 a 7 cifras; si no, un único número.
const NUMEROS_DE_PEDIDO = String.raw`(?:${ITEM}(?:(?: ?, ?| y | e | - )${ITEM})+|${NUMERO_SOLO})`;

// Montos con «$», números de pedido y álbum, fechas y horas: ninguna regla numérica los toca.
const INTOCABLE = new RegExp(
  "(" +
    [
      // Sólo miles con punto y centavos con coma: «$45000,3415551234» no protege el teléfono.
      String.raw`\$ {0,3}(?:\d{1,3}(?:\.\d{3}(?!\d))+|\d+)(?:,\d{1,2}(?!\d))?`,
      String.raw`(?<!\p{L})(?:pedidos?|[aá]lbum(?:es)?)(?!\p{L}) ?[#:]? ?(?:n(?:ro|[°º])\.? ?)?` +
        NUMEROS_DE_PEDIDO,
      String.raw`(?<!\d)(?:19|20)\d{2}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])(?![-.]?\d)`,
      String.raw`(?<!\d)(?:0?[1-9]|[12]\d|3[01])\/(?:0?[1-9]|1[0-2])(?:\/(?:\d{4}|\d{2}))?(?!\d)`,
      // Con guiones sólo con año de cuatro cifras: «15-12-34-56» es un teléfono.
      // (Con año de dos cifras no llega a 8 y no se taparía igual.)
      String.raw`(?<!\d)(?:0?[1-9]|[12]\d|3[01])-(?:0?[1-9]|1[0-2])-(?:19|20)\d{2}(?![-.]?\d)`,
      String.raw`(?<!\d)(?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d)?(?!\d)`,
    ].join("|") +
    ")",
  "iu",
);

// Entre la etiqueta y el número: puntuación y enlaces como «es», «es el» o «número».
const CONECTOR = String.raw`[\s:.#°º-]{0,5}(?:(?:es(?: el)?|n[uú]mero|n(?:ro|[°º])\.?)(?!\p{L})[\s:.]{0,3}){0,3}`;
// Formas exactas (CUIT o DNI), para no llevarse parte del teléfono que venga después.
const DOCUMENTO_CON_ETIQUETA = new RegExp(
  String.raw`(?<!\p{L})((?:d\.n\.i\.|dni|documento|cuit|cuil)(?!\p{L})${CONECTOR})` +
    String.raw`(?:\d{2}[ .,-]?\d{8}[ .,-]?\d|\d{1,2}[ .,]\d{3}[ .,]\d{3}|\d{6,8})(?!\d)`,
  "giu",
);
// Con etiqueta alcanza con 6 cifras, aunque estén en dos renglones.
const TELEFONO_CON_ETIQUETA = new RegExp(
  String.raw`(?<!\p{L})((?:tel[eé]fono|tel|celular|celu|cel|whatsapp|whats|wsap|wsp|wpp|wa|fijo)(?!\p{L})${CONECTOR})` +
    String.raw`\+?\(?\d(?:[\s().\/_|*-]{0,3}\d){5,}`,
  "giu",
);
const CUIT = /(?<!\d)(?:20|23|24|27|30|33|34)[ .,-]?\d{8}[ .,-]?\d(?!\d)/g;
const DNI_CON_PUNTOS = /(?<!\d|\d\.)\d{1,2}\.\d{3}\.\d{3}(?!\d|\.\d)/g;
// «341, 5551234». La coma no se suma a `TANDA`: uniría listas como «8916, 8917».
// No vale si el primero es un año o si lo que sigue son pesos.
const AREA_COMA_NUMERO = /(?<!\d)(?!20\d\d ?,)\(?\d{2,4}\)? ?, ?\d{6,8}(?!\d| ?pesos)/gi;
// Tanda de cifras con los separadores típicos de un teléfono (sin saltos de línea).
const TANDA = /\+?\(?\d(?:[ .()/_|*-]*\d)*/g;

function taparEnlace(enlace: string): string {
  // Puntuación final: se recorre a mano porque con una regex el costo es cuadrático.
  let fin = enlace.length;
  while (fin > 0 && ".,;:!?)]}".includes(enlace[fin - 1])) fin--;
  const autoridad = enlace
    .slice(0, fin)
    .replace(/^https?:\/\//i, "")
    .split(/[/?#]/)[0]
    .split("@")
    .pop();
  const host = /^[\p{L}\p{M}\p{N}.-]*(?::\d+)?/u.exec(autoridad ?? "")?.[0];
  return `[enlace a ${host}]${enlace.slice(fin)}`;
}

/**
 * «_», «|» y «*» también numeran archivos y fotos: sólo unen un teléfono si el
 * primer grupo es como un área, el total da de 10 a 13 cifras y no es una fecha
 * ni una lista de números del mismo largo.
 */
function unenTelefono(tanda: string): boolean {
  const grupos: string[] = tanda.match(/\d+/g) ?? [];
  const total = grupos.join("").length;
  const parejos = grupos.every((g) => g.length === grupos[0].length);
  return (
    grupos[0].length >= 2 &&
    grupos[0].length <= 4 &&
    total >= 10 &&
    total <= 13 &&
    !parejos &&
    !/^\D*20\d\d_/.test(tanda)
  );
}

function taparTanda(tanda: string): string {
  if (/[_|*]/.test(tanda) && !unenTelefono(tanda)) {
    // Cada pedazo se mira por separado.
    return tanda
      .split(/([_|*]+)/)
      .map((parte, i) => (i % 2 === 1 ? parte : parte.replace(TANDA, taparTanda)))
      .join("");
  }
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
            .replace(TELEFONO_CON_ETIQUETA, "$1[teléfono]")
            .replace(CUIT, "[documento]")
            .replace(DNI_CON_PUNTOS, "[documento]")
            .replace(AREA_COMA_NUMERO, "[teléfono]")
            .replace(TANDA, taparTanda),
    )
    .join("");
}

/** Guiones y espacios tipográficos a los comunes, y fuera los caracteres invisibles. */
function unificar(texto: string): string {
  return texto
    .normalize("NFC")
    .replace(/[\t\v\f]/g, " ")
    .replace(/\p{Cf}/gu, "")
    .replace(/[\p{Pd}\u2212]/gu, "-")
    .replace(/\p{Zs}/gu, " ");
}

/** Minúsculas y sin tildes, recordando de qué posición del original salió cada letra. */
function normalizar(texto: string): { plano: string; origen: number[] } {
  let plano = "";
  const origen: number[] = [];
  let i = 0;
  for (const letra of texto) {
    const base = letra.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[’‘´`′ʼ]/g, "'");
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
  // «Ana.Perez» también son dos palabras.
  const palabras = (coma >= 0 ? plano.slice(0, coma) : plano).split(/[^\p{L}'-]+/u).filter(Boolean);
  if (coma < 0) palabras.shift();
  return palabras
    .flatMap((p) => [p, ...p.split(/[-']/)])
    .map((p) => p.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, ""))
    .filter((p) => p.length >= 3 && !PARTICULAS.has(p));
}

function taparApellidos(texto: string, nombreCompleto: string): string {
  const buscados = apellidos(nombreCompleto);
  if (buscados.length === 0) return texto;

  // Los más largos primero: «garcia-lorca» antes que «garcia».
  const alternativas = buscados
    .sort((a, b) => b.length - a.length)
    // El apóstrofo puede faltar: «DAngelo».
    .map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/'/g, "'?"))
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
  return taparDatosDeVarios(texto, nombreCompleto ? [nombreCompleto] : []);
}

/** Como `taparDatos`, con los apellidos de varias personas. */
export function taparDatosDeVarios(texto: string | null, nombresCompletos: string[]): string {
  if (!texto) return "";
  const limpio = taparNumeros(
    unificar(texto).replace(ENLACE, taparEnlace).replace(CORREO, "[correo]"),
  );
  return nombresCompletos.reduce((t, nombre) => taparApellidos(t, unificar(nombre)), limpio);
}

/** Primer nombre, o `null` si no se puede saber cuál es sin arriesgar un dato. */
export function nombreDePila(nombre: string | null): string | null {
  const limpio = nombre?.trim() ?? "";
  if (/[@,\d]/.test(limpio)) return null;
  const primero = limpio.split(/\s+/)[0];
  // Sólo letras, apóstrofo y guion: descarta «www.ana.com» o «Ana(at)gmail.com».
  return /^\p{L}[\p{L}\p{M}'’-]*$/u.test(primero) ? primero : null;
}

/** El nombre o el estudio sólo sirven si no esconden un correo, teléfono o enlace. */
function nombrePublicable(valor: string | null): string | null {
  const limpio = valor?.trim() ?? "";
  // Se compara ya unificado: un guion tipográfico no es un dato tapado.
  if (!limpio || limpio.includes("@") || taparDatos(limpio) !== unificar(limpio)) return null;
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
