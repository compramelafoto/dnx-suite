/**
 * Celular del equipo (reglas puras, sin base ni UI): cuánto dura el vínculo, cómo se nombra cada
 * celular y qué tipo de QR se escaneó. Las rutas y las pantallas llaman acá antes de tocar nada.
 */

/** Días que dura un celular vinculado antes de pedir que se vuelva a vincular. */
export const DURACION_VINCULO_DIAS = 180;
/** Minutos que vale el código de vinculación que muestra el fotógrafo. */
export const VIDA_CODIGO_MIN = 10;
/** Máximo de celulares vinculados a la vez por fotógrafo. */
export const MAX_CELULARES = 10;
/** Cookie del celular vinculado. */
export const COOKIE_EQUIPO = "equipo_cel";

const LARGO_MAXIMO_NOMBRE = 40;
const UNA_HORA_MS = 60 * 60 * 1000;

/** Nombre del celular: recortado; null si no es texto, está vacío o pasa de 40 caracteres. */
export function nombreDelCelular(crudo: unknown): string | null {
  if (typeof crudo !== "string") return null;
  const nombre = crudo.trim();
  if (!nombre || Array.from(nombre).length > LARGO_MAXIMO_NOMBRE) return null;
  return nombre;
}

/** El vínculo sirve si no se dio de baja, no venció y todavía tiene su clave guardada. */
export function vinculoVigente(
  d: { bajaAt: Date | null; venceAt: Date | null; tokenHash: string | null },
  ahora: Date,
): boolean {
  if (d.bajaAt) return false;
  if (!d.tokenHash) return false;
  if (d.venceAt && d.venceAt.getTime() <= ahora.getTime()) return false;
  return true;
}

/** «Último uso» se actualiza como mucho una vez por hora, para no escribir en cada pantalla. */
export function tocaActualizarUso(ultimoUsoAt: Date | null, ahora: Date): boolean {
  if (!ultimoUsoAt) return true;
  return ahora.getTime() - ultimoUsoAt.getTime() > UNA_HORA_MS;
}

/** Nota que queda en el historial del pedido cuando lo marca un celular del equipo. */
export function notaDelEquipo(nombre: string): string {
  return `Listo para retirar (celular del equipo: ${nombre})`;
}

export type QrEscaneado =
  | { tipo: "VINCULO"; codigo: string }
  | { tipo: "SOBRE"; codigo: string }
  | { tipo: "OTRO" };

const HOSTS_PROPIOS = new Set(["compramelafoto.com", "www.compramelafoto.com"]);
const RUTAS_VINCULO = [/^\/equipo\/vincular\/([^/]+)\/?$/];
const RUTAS_SOBRE = [/^\/q\/([^/]+)\/?$/, /^\/escolar\/entrega\/([^/]+)\/?$/, /^\/pedido\/entrega\/([^/]+)\/?$/];

/**
 * Qué es lo que se escaneó: un código de vinculación, un sobre de entrega u otra cosa.
 * Acepta enlaces de compramelafoto.com, del mismo origen (`origen`) o rutas relativas.
 */
export function tipoDeQrEscaneado(texto: string, origen?: string): QrEscaneado {
  const OTRO: QrEscaneado = { tipo: "OTRO" };
  const t = (texto ?? "").trim();
  if (!t) return OTRO;

  let ruta: string;
  if (t.startsWith("/") && !t.startsWith("//")) {
    ruta = t.split(/[?#]/)[0];
  } else {
    let url: URL;
    try {
      url = new URL(t);
    } catch {
      return OTRO;
    }
    if (url.protocol !== "https:" && url.protocol !== "http:") return OTRO;
    const esPropio = HOSTS_PROPIOS.has(url.hostname.toLowerCase()) || (!!origen && url.origin === origen);
    if (!esPropio) return OTRO;
    ruta = url.pathname;
  }

  const buscar = (patrones: RegExp[]): string | null => {
    for (const p of patrones) {
      const m = p.exec(ruta);
      if (!m) continue;
      try {
        const codigo = decodeURIComponent(m[1]).trim();
        return codigo || null;
      } catch {
        return null;
      }
    }
    return null;
  };

  const vinculo = buscar(RUTAS_VINCULO);
  if (vinculo) return { tipo: "VINCULO", codigo: vinculo };
  const sobre = buscar(RUTAS_SOBRE);
  if (sobre) return { tipo: "SOBRE", codigo: sobre };
  return OTRO;
}

/**
 * iPhone (o iPad/iPod) abierto en el navegador y no en la app instalada. Ahí las cookies de la app
 * van aparte, así que vincular en Safari no serviría: hay que hacerlo desde la app.
 */
export function esIphoneFueraDeLaApp(ua: string, standalone: boolean): boolean {
  if (standalone) return false;
  return /\b(iPhone|iPad|iPod)\b/i.test(ua ?? "");
}

/** Aviso del lector de la app cuando el QR no es de un sobre ni de vinculación. */
export const NO_ES_UN_SOBRE = "Este QR no es de un sobre.";

export type QueHacerConElQr =
  | { accion: "VINCULAR"; codigo: string }
  | { accion: "ABRIR_SOBRE"; codigo: string }
  | { accion: "AVISAR"; texto: string };

/**
 * Lo que hace la app con un QR leído. Lo que no es nuestro sólo se avisa: nunca se navega a un
 * enlace ajeno (y la cámara sigue mirando).
 */
export function queHacerConElQr(texto: string, origen?: string): QueHacerConElQr {
  const qr = tipoDeQrEscaneado(texto, origen);
  if (qr.tipo === "VINCULO") return { accion: "VINCULAR", codigo: qr.codigo };
  if (qr.tipo === "SOBRE") return { accion: "ABRIR_SOBRE", codigo: qr.codigo };
  return { accion: "AVISAR", texto: NO_ES_UN_SOBRE };
}

/**
 * Tras fallar al abrir un sobre (o al vincular), el mismo QR se ignora este tiempo: si no, la cámara
 * lo vuelve a leer al instante y repite el pedido sin fin (y gasta el límite por IP de todo el estudio).
 */
export const IGNORAR_TRAS_FALLA_MS = 3000;

/** ¿Se ignora esta lectura? Sólo si es el mismo texto que falló y todavía no pasó el plazo. */
export function debeIgnorarLectura(
  ignorada: { texto: string; hasta: number } | null,
  texto: string,
  ahora: number,
): boolean {
  return !!ignorada && ignorada.texto === texto && ahora < ignorada.hasta;
}

/**
 * Chrome de Android: el único que comparte las cookies con la app instalada. Samsung Internet, Edge,
 * Opera y Firefox también dicen «Chrome/» o son otro navegador: ahí no se canjea el código.
 */
export function esChromeDeAndroid(ua: string): boolean {
  const u = ua ?? "";
  // «; wv)» marca un WebView (navegador interno de Instagram, Facebook, etc.): no es Chrome.
  if (/; wv\)/.test(u)) return false;
  return /\bAndroid\b/i.test(u) && /Chrome\//.test(u) && !/SamsungBrowser|Firefox|FxiOS|EdgA|OPR/.test(u);
}
