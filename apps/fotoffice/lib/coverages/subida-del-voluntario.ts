/**
 * El enlace con el que el voluntario sube sus fotos a SmugMug. Módulo PURO: arma y decide, no
 * hace. Quien hace es `subida-del-voluntario-server.ts`.
 *
 * **Por qué el voluntario sube directo a SmugMug y no a FotOffice.** El navegador no puede subirle
 * a `upload.smugmug.com` (contesta 403 al preflight, sin encabezados CORS), así que la idea obvia
 * —subir desde nuestra pantalla— obliga a que la foto pase primero por un depósito nuestro y
 * después a SmugMug: dos viajes por la red, lugar ocupado en R2 mientras espera y una cola que
 * mantener. La subida de invitados de SmugMug evita todo eso: el voluntario entra a una dirección
 * de SmugMug y sube ahí, con lo cual la foto hace un solo viaje y nunca toca nuestro depósito.
 *
 * **La clave de subida no es una contraseña de lectura.** Quien tiene el enlace puede AGREGAR
 * fotos al álbum, y nada más: no puede ver las que ya están (si el álbum es privado), ni borrar,
 * ni tocar lo que subieron otros. Por eso un álbum privado con enlace de subida es la combinación
 * más cuidadosa: el voluntario entrega su material sin ver el del resto.
 *
 * **Pero el enlace es la única llave que hay.** Cualquiera que lo tenga sube a ese álbum, así que
 * la clave se genera al azar y no se arma con el nombre del evento ni con nada adivinable.
 */

/** Alfabeto sin letras que se confunden al leerlas en voz alta o copiarlas a mano. */
const LETRAS = "abcdefghijkmnopqrstuvwxyz23456789";
const LARGO = 16;

/**
 * Una clave de subida nueva.
 *
 * Al azar de verdad (`crypto`), no `Math.random`: con esta clave cualquiera agrega fotos al álbum
 * de una ONG, así que adivinarla tiene que ser inútil.
 */
export function claveDeSubida(): string {
  const bytes = new Uint8Array(LARGO);
  globalThis.crypto.getRandomValues(bytes);
  let clave = "";
  for (const b of bytes) clave += LETRAS[b % LETRAS.length];
  return clave;
}

/**
 * La dirección donde el voluntario suelta sus fotos.
 *
 * Es la que SmugMug muestra en los ajustes de la galería cuando se le pone clave de subida; se
 * arma sola con el nombre de la cuenta, el álbum y la clave. Devuelve `null` si falta cualquiera
 * de los tres: una dirección a medias llevaría al voluntario a una página de error.
 */
export function enlaceDeSubida(datos: {
  nickName: string;
  albumKey: string | null;
  uploadKey: string | null;
}): string | null {
  const nick = datos.nickName?.trim();
  const album = datos.albumKey?.trim();
  const clave = datos.uploadKey?.trim();
  if (!nick || !album || !clave) return null;
  return `https://${encodeURIComponent(nick)}.smugmug.com/upload/${encodeURIComponent(album)}/${encodeURIComponent(clave)}`;
}

/** Estados en los que el voluntario va a cubrir el evento (o ya lo cubrió). */
const CUBRIENDO = new Set(["ACEPTADA", "CONFIRMADA", "CUMPLIDA"]);

/**
 * Si esta asignación cubre el evento.
 *
 * La usa el servidor para cortar antes de preguntarle nada a SmugMug: a quien no va a cubrir no
 * hay por qué irle a buscar un álbum.
 */
export function estaCubriendo(estadoDeLaAsignacion: string): boolean {
  return CUBRIENDO.has(estadoDeLaAsignacion);
}

export type MotivoParaNoMostrar =
  /** No aceptó, se dio de baja o lo reemplazaron: no es su evento. */
  | "NO_ESTA_CUBRIENDO"
  /** La cobertura todavía no tiene álbum en SmugMug. */
  | "SIN_ALBUM"
  /** El álbum existe pero nadie le puso clave de subida (los de antes de esta función). */
  | "SIN_CLAVE_DE_SUBIDA";

export type DecisionDeSubida =
  | { mostrar: true; enlace: string }
  | { mostrar: false; motivo: MotivoParaNoMostrar };

/**
 * Si a este voluntario se le muestra el enlace para subir.
 *
 * **Primero mira si está cubriendo.** A quien se dio de baja no se le cuenta siquiera si hay
 * álbum: el estado de su asignación ya dice que ese evento no es suyo, y el resto no le incumbe.
 */
export function decidirMostrarSubida(estado: {
  estadoDeLaAsignacion: string;
  nickName: string;
  albumKey: string | null;
  uploadKey: string | null;
}): DecisionDeSubida {
  if (!CUBRIENDO.has(estado.estadoDeLaAsignacion)) {
    return { mostrar: false, motivo: "NO_ESTA_CUBRIENDO" };
  }
  if (!estado.albumKey?.trim()) return { mostrar: false, motivo: "SIN_ALBUM" };
  if (!estado.uploadKey?.trim()) return { mostrar: false, motivo: "SIN_CLAVE_DE_SUBIDA" };

  const enlace = enlaceDeSubida(estado);
  if (!enlace) return { mostrar: false, motivo: "SIN_ALBUM" };
  return { mostrar: true, enlace };
}
