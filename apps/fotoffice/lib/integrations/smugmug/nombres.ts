/**
 * Cómo se llaman en SmugMug la carpeta de una ONG y el álbum de un evento. Módulo PURO.
 *
 * **Por qué un archivo entero para esto.** SmugMug tiene dos nombres por cosa: el `Name`, que es
 * el que se lee, y el `UrlName`, que va en la dirección y tiene reglas estrictas —empieza con
 * mayúscula, sólo letras, números y guiones, hasta 60 caracteres—. Un `UrlName` que no cumple no
 * da un error entendible: SmugMug contesta 400 y ahí se acaba la explicación.
 *
 * Y los títulos de las coberturas de Foto Positiva tienen de todo: acentos, eñes, signos de
 * pregunta, años al principio y nombres de 200 caracteres.
 */

/** Lo máximo que acepta SmugMug en un `UrlName`. */
const MAX_URL_NAME = 60;
/** Hasta dónde se recorta el nombre que se lee. */
const MAX_NOMBRE = 100;

function sinAcentos(texto: string): string {
  // NFD separa la letra de su tilde, y después se tiran las tildes sueltas.
  return texto.normalize("NFD").replace(/[̀-ͯ]/g, "");
}

/**
 * El `UrlName` de un título.
 *
 * Cuando el título empieza con un número se le antepone una `A`: SmugMug exige que el primer
 * carácter sea una letra, y perder el año del nombre sería peor que ganar una letra.
 */
export function urlNameDeTitulo(titulo: string): string {
  let limpio = sinAcentos(titulo ?? "")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");

  if (!limpio) return "Album";
  if (/^[0-9]/.test(limpio)) limpio = `A${limpio}`;
  limpio = limpio.charAt(0).toUpperCase() + limpio.slice(1);

  if (limpio.length > MAX_URL_NAME) {
    limpio = limpio.slice(0, MAX_URL_NAME).replace(/-+$/, "");
  }
  return limpio || "Album";
}

/**
 * El mismo nombre con un número al final, para cuando SmugMug dice que ya existe. Recorta la
 * base si hace falta: el total tiene que seguir entrando en los 60 caracteres.
 */
export function conSufijo(urlName: string, numero: number): string {
  const cola = `-${numero}`;
  const base = urlName.slice(0, MAX_URL_NAME - cola.length).replace(/-+$/, "");
  return `${base}${cola}`;
}

/**
 * Cómo se lee el álbum de una cobertura: el evento y su fecha.
 *
 * La fecha se arma en hora de Argentina y no en la del servidor: en Vercel el reloj está en UTC,
 * así que una cobertura de las nueve de la noche aparecería con la fecha del día siguiente.
 */
export function nombreDeAlbumDeCobertura(evento: { titulo: string; inicio: Date }): string {
  const fecha = new Intl.DateTimeFormat("es-AR", {
    timeZone: "America/Argentina/Buenos_Aires",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(evento.inicio);

  const cola = ` — ${fecha}`;
  const titulo = (evento.titulo ?? "").trim() || "Cobertura";
  const recortado =
    titulo.length + cola.length > MAX_NOMBRE
      ? titulo.slice(0, MAX_NOMBRE - cola.length).trimEnd()
      : titulo;
  return `${recortado}${cola}`;
}
