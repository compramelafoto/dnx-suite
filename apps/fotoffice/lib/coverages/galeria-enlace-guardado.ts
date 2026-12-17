/**
 * Si el enlace que quedó guardado de una galería todavía lleva a alguna parte. Módulo PURO.
 *
 * Las galerías viejas de Foto Positiva no viven en FOTOFFICE: son una dirección copiada en una
 * columna, de cuando las fotos se entregaban por Google Fotos o por SmugMug. De las 476 que hay,
 * sólo 137 están emparejadas con su álbum; las otras son ese enlace y nada más.
 *
 * Y no todos sirven. **La cuenta `andrespreumayr.smugmug.com` fue dada de baja**: SmugMug
 * contesta «Page Not Found» hasta en su portada, así que las 30 entregas que apuntan ahí están
 * rotas y no hay nada que mirar. Otras dos tienen una frase escrita donde iba la dirección.
 *
 * Ofrecer esos enlaces como si anduvieran es peor que no ofrecerlos: quien los toca se lleva una
 * pantalla de error de otro sitio y no entiende si se rompió FOTOFFICE, si se borraron las fotos
 * o si hizo algo mal. Esta función separa los que abren de los que no, para que la bandeja sólo
 * ofrezca los primeros y la ficha explique los segundos.
 *
 * Es puro y sin red a propósito: no comprueba que el álbum exista hoy —eso sería un pedido a
 * otro sitio por cada fila de una bandeja de 593 pedidos— sino que descarta lo que ya sabemos
 * que no puede andar.
 */

export type EstadoDeEnlaceGuardado =
  /** Abre: se puede ofrecer el enlace tal cual. */
  | { estado: "SIRVE"; url: string }
  /** Apunta a una cuenta dada de baja: no hay nada del otro lado. */
  | { estado: "CUENTA_BORRADA" }
  /** Lo que hay guardado no es una dirección (una frase, un guión). */
  | { estado: "NO_ES_ENLACE" }
  /** La columna está vacía. */
  | { estado: "SIN_ENLACE" };

/**
 * Cuentas que ya no existen. Se comparan por dominio exacto, no por «contiene»: una comparación
 * por texto suelto daría por rota a `no-andrespreumayr.smugmug.com`, que es otra cuenta.
 */
const CUENTAS_DADAS_DE_BAJA = new Set(["andrespreumayr.smugmug.com"]);

export function estadoDelEnlaceGuardado(url: string | null | undefined): EstadoDeEnlaceGuardado {
  const limpio = url?.trim();
  if (!limpio) return { estado: "SIN_ENLACE" };

  let direccion: URL;
  try {
    direccion = new URL(limpio);
  } catch {
    return { estado: "NO_ES_ENLACE" };
  }

  // Sólo http y https. `javascript:` es código de quien cargó el dato y `ftp:` no lo abre ningún
  // navegador: los dos se parsean bien, así que el `try` de arriba no alcanza.
  if (direccion.protocol !== "http:" && direccion.protocol !== "https:") {
    return { estado: "NO_ES_ENLACE" };
  }

  if (CUENTAS_DADAS_DE_BAJA.has(direccion.hostname.toLowerCase())) {
    return { estado: "CUENTA_BORRADA" };
  }

  return { estado: "SIRVE", url: limpio };
}
