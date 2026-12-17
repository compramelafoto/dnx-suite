// Lector propio de los datos de toma (EXIF) de las fotos de los TP de
// fotografía. Sin dependencias: sólo Uint8Array y DataView, así corre igual en
// el servidor y en el navegador (no usar Buffer, node:* ni sharp acá).
//
// Privacidad: sólo se leen los tags de las listas `TAGS_IFD0` / `TAGS_EXIF` /
// `TAGS_IFD1`. Nunca se entra al IFD GPS (0x8825) ni al de interoperabilidad
// (0xa005), y quedan afuera los números de serie, el dueño y el autor.

/** Nombre del tag → valor. Los racionales, como número decimal. */
export type ExifCrudo = Record<string, string | number | number[]>;

export type DatosToma = {
  tiempo?: string;
  diafragma?: string;
  iso?: number;
  focal?: string;
  focal35?: string;
  compensacion?: string;
  programa?: string;
  medicion?: string;
  flash?: string;
  balanceBlancos?: string;
  enfoque?: string;
  distanciaSujeto?: string;
  zoomDigital?: string;
  escena?: string;
  fecha?: string;
  camara?: string;
  objetivo?: string;
  objetivoRango?: string;
  software?: string;
  ancho?: number;
  alto?: number;
  orientacion?: string;
  espacioColor?: string;
};

export type DatosTomaAlumno = { tiempo?: string; diafragma?: string; iso?: string };

// ---------------------------------------------------------------------------
// Lectura de la estructura TIFF
// ---------------------------------------------------------------------------

const TAGS_IFD0: Record<number, string> = {
  0x010f: "Make",
  0x0110: "Model",
  0x0100: "ImageWidth",
  0x0101: "ImageHeight",
  0x0112: "Orientation",
  0x0131: "Software",
};

const TAGS_EXIF: Record<number, string> = {
  0x829a: "ExposureTime",
  0x829d: "FNumber",
  0x8822: "ExposureProgram",
  0x8827: "ISO",
  0x8833: "ISOSpeed",
  0x9003: "DateTimeOriginal",
  0x9204: "ExposureBiasValue",
  0x9206: "SubjectDistance",
  0x9207: "MeteringMode",
  0x9209: "Flash",
  0x920a: "FocalLength",
  0xa001: "ColorSpace",
  0xa002: "PixelXDimension",
  0xa003: "PixelYDimension",
  0xa403: "WhiteBalance",
  0xa404: "DigitalZoomRatio",
  0xa405: "FocalLengthIn35mmFormat",
  0xa406: "SceneCaptureType",
  0xa40c: "SubjectDistanceRange",
  0xa432: "LensInfo",
  0xa433: "LensMake",
  0xa434: "LensModel",
};

/** Del IFD1 (la miniatura) sólo se leen ancho y alto, con nombre propio. */
const TAGS_IFD1: Record<number, string> = {
  0x0100: "ThumbnailWidth",
  0x0101: "ThumbnailHeight",
};

const PUNTERO_EXIF = 0x8769;
const MAX_ENTRADAS = 500;
const MAX_VALORES = 64;
const MAX_TEXTO = 128;
const TAMANO_TIPO: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8 };

function leerTiff(vista: DataView, inicio: number, fin: number, salida: ExifCrudo): void {
  if (fin - inicio < 8) return;
  const marca = vista.getUint16(inicio);
  let le: boolean;
  if (marca === 0x4949) le = true;
  else if (marca === 0x4d4d) le = false;
  else return;
  if (vista.getUint16(inicio + 2, le) !== 42) return;

  const vistos = new Set<number>();
  const enRango = (rel: number, largo: number) => rel >= 0 && largo >= 0 && inicio + rel + largo <= fin;

  // Lee un IFD; devuelve el offset del siguiente (o 0) y el puntero Exif si lo hay.
  function leerIfd(rel: number, tags: Record<number, string>): { siguiente: number; exif: number } {
    const nada = { siguiente: 0, exif: 0 };
    if (rel === 0 || vistos.has(rel) || !enRango(rel, 2)) return nada;
    vistos.add(rel);
    const cantidad = vista.getUint16(inicio + rel, le);
    if (cantidad > MAX_ENTRADAS) return nada;
    let exif = 0;
    for (let i = 0; i < cantidad; i++) {
      const entrada = rel + 2 + i * 12;
      if (!enRango(entrada, 12)) return nada;
      const a = inicio + entrada;
      const tag = vista.getUint16(a, le);
      const tipo = vista.getUint16(a + 2, le);
      const cuenta = vista.getUint32(a + 4, le);
      if (tag === PUNTERO_EXIF && tags === TAGS_IFD0 && (tipo === 4 || tipo === 13)) {
        exif = vista.getUint32(a + 8, le);
        continue;
      }
      const nombre = tags[tag];
      if (!nombre || nombre in salida) continue; // un tag repetido se lee una sola vez
      const tamano = TAMANO_TIPO[tipo];
      if (!tamano || cuenta === 0) continue;
      const total = tamano * cuenta;
      if (total > fin - inicio) continue;
      const relValor = total <= 4 ? entrada + 8 : vista.getUint32(a + 8, le);
      if (!enRango(relValor, total)) continue;
      const valor = leerValor(vista, inicio + relValor, tipo, cuenta, le);
      if (valor === undefined) continue;
      salida[nombre] = valor;
      if (nombre === "ExposureTime" && tipo === 5 && cuenta === 1) {
        const p = inicio + relValor;
        salida.ExposureTimeFraccion = [vista.getUint32(p, le), vista.getUint32(p + 4, le)];
      }
    }
    const finEntradas = rel + 2 + cantidad * 12;
    const siguiente = enRango(finEntradas, 4) ? vista.getUint32(inicio + finEntradas, le) : 0;
    return { siguiente, exif };
  }

  const ifd0 = leerIfd(vista.getUint32(inicio + 4, le), TAGS_IFD0);
  if (ifd0.exif) leerIfd(ifd0.exif, TAGS_EXIF);
  if (ifd0.siguiente) leerIfd(ifd0.siguiente, TAGS_IFD1);
}

const UTF8 = new TextDecoder("utf-8", { fatal: true });
const LATIN1 = new TextDecoder("latin1");

function leerValor(
  vista: DataView,
  p: number,
  tipo: number,
  cuenta: number,
  le: boolean,
): string | number | number[] | undefined {
  if (tipo === 2) {
    // Tope de 128 caracteres: un archivo armado a propósito no puede meter
    // megas de texto en la ficha ni en el pedido a la IA.
    const tope = Math.min(cuenta, MAX_TEXTO);
    let largo = 0;
    while (largo < tope && vista.getUint8(p + largo) !== 0) largo++;
    const bytes = new Uint8Array(vista.buffer, vista.byteOffset + p, largo);
    let texto: string;
    try {
      texto = UTF8.decode(bytes);
    } catch {
      texto = LATIN1.decode(bytes);
    }
    texto = texto.trim();
    return texto ? texto : undefined;
  }
  if (tipo === 7 || cuenta > MAX_VALORES) return undefined;
  const valores: number[] = [];
  for (let i = 0; i < cuenta; i++) {
    let v: number;
    switch (tipo) {
      case 1:
        v = vista.getUint8(p + i);
        break;
      case 6:
        v = vista.getInt8(p + i);
        break;
      case 3:
        v = vista.getUint16(p + i * 2, le);
        break;
      case 8:
        v = vista.getInt16(p + i * 2, le);
        break;
      case 4:
        v = vista.getUint32(p + i * 4, le);
        break;
      case 9:
        v = vista.getInt32(p + i * 4, le);
        break;
      case 5: {
        const den = vista.getUint32(p + i * 8 + 4, le);
        v = den === 0 ? NaN : vista.getUint32(p + i * 8, le) / den;
        break;
      }
      case 10: {
        const den = vista.getInt32(p + i * 8 + 4, le);
        v = den === 0 ? NaN : vista.getInt32(p + i * 8, le) / den;
        break;
      }
      default:
        return undefined;
    }
    valores.push(v);
  }
  if (valores.length === 1) return Number.isFinite(valores[0]) ? valores[0] : undefined;
  return valores;
}

// ---------------------------------------------------------------------------
// Ubicar el bloque TIFF dentro de JPEG, PNG y WebP
// ---------------------------------------------------------------------------

const EXIF_ENCABEZADO = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00]; // "Exif\0\0"

function empiezaCon(bytes: Uint8Array, desde: number, patron: number[]): boolean {
  if (desde < 0 || desde + patron.length > bytes.length) return false;
  for (let i = 0; i < patron.length; i++) if (bytes[desde + i] !== patron[i]) return false;
  return true;
}

function esJpeg(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8;
}

type Segmento = { inicio: number; largo: number; marcador: number };

/** Segmentos de un JPEG hasta el SOS, con el marcador incluido en `largo`. */
function segmentosJpeg(bytes: Uint8Array): Segmento[] {
  const salida: Segmento[] = [];
  let p = 2;
  while (p + 4 <= bytes.length) {
    if (bytes[p] !== 0xff) break;
    const marcador = bytes[p + 1];
    if (marcador === 0xff) {
      p++; // relleno
      continue;
    }
    if (marcador === 0xd9 || marcador === 0xda) break;
    if ((marcador >= 0xd0 && marcador <= 0xd7) || marcador === 0x01) {
      p += 2;
      continue;
    }
    const largo = (bytes[p + 2] << 8) | bytes[p + 3];
    if (largo < 2 || p + 2 + largo > bytes.length) break;
    salida.push({ inicio: p, largo: largo + 2, marcador });
    p += 2 + largo;
  }
  return salida;
}

function esSegmentoExif(bytes: Uint8Array, s: Segmento): boolean {
  return s.marcador === 0xe1 && empiezaCon(bytes, s.inicio + 4, EXIF_ENCABEZADO);
}

function saltarEncabezadoExif(bytes: Uint8Array, inicio: number, fin: number): [number, number] {
  return empiezaCon(bytes, inicio, EXIF_ENCABEZADO) ? [inicio + 6, fin] : [inicio, fin];
}

/** Devuelve [inicio, fin) del bloque TIFF, o null. */
function ubicarTiff(bytes: Uint8Array): [number, number] | null {
  if (esJpeg(bytes)) {
    for (const s of segmentosJpeg(bytes)) {
      if (esSegmentoExif(bytes, s)) return [s.inicio + 10, s.inicio + s.largo];
    }
    return null;
  }
  const vista = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // PNG: firma de 8 bytes y chunks largo(4, BE) tipo(4) datos crc(4).
  if (empiezaCon(bytes, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    let p = 8;
    while (p + 8 <= bytes.length) {
      const largo = vista.getUint32(p);
      const fin = p + 8 + largo;
      if (fin > bytes.length) return null;
      if (empiezaCon(bytes, p + 4, [0x65, 0x58, 0x49, 0x66])) return saltarEncabezadoExif(bytes, p + 8, fin);
      p = fin + 4;
    }
    return null;
  }
  // WebP: RIFF....WEBP y chunks fourcc(4) largo(4, LE) datos (alineados a par).
  if (empiezaCon(bytes, 0, [0x52, 0x49, 0x46, 0x46]) && empiezaCon(bytes, 8, [0x57, 0x45, 0x42, 0x50])) {
    let p = 12;
    while (p + 8 <= bytes.length) {
      const largo = vista.getUint32(p + 4, true);
      const fin = p + 8 + largo;
      if (fin > bytes.length) return null;
      if (empiezaCon(bytes, p, [0x45, 0x58, 0x49, 0x46])) return saltarEncabezadoExif(bytes, p + 8, fin);
      p = fin + (largo % 2);
    }
  }
  return null;
}

/**
 * Lee los tags EXIF de la lista desde un JPEG, PNG o WebP. Nunca lanza: ante
 * un archivo roto devuelve lo que pudo leer, o null si no leyó nada.
 */
export function leerExif(bytes: Uint8Array): ExifCrudo | null {
  const salida: ExifCrudo = {};
  try {
    const rango = ubicarTiff(bytes);
    if (!rango) return null;
    const vista = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    leerTiff(vista, rango[0], rango[1], salida);
  } catch {
    // devuelve lo que haya podido leer
  }
  return Object.keys(salida).length > 0 ? salida : null;
}

// ---------------------------------------------------------------------------
// Datos de toma en español
// ---------------------------------------------------------------------------

function numero(v: unknown): number | undefined {
  if (Array.isArray(v)) v = v[0];
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}

function texto(v: unknown): string | undefined {
  return typeof v === "string" && v.trim() ? v.trim() : undefined;
}

/** 2.8 → «2,8»; 8 → «8». */
function decimal(n: number, decimales = 1): string {
  return String(Number(n.toFixed(decimales))).replace(".", ",");
}

function formatearTiempo(valor: number, fraccion: unknown): string {
  if (valor >= 1) return `${decimal(valor)} s`;
  if (Array.isArray(fraccion) && fraccion[0] === 1 && fraccion[1] > 0) return `1/${fraccion[1]} s`;
  const inversa = 1 / valor;
  if (inversa >= 10 || Math.abs(inversa - Math.round(inversa)) < 0.05) return `1/${Math.round(inversa)} s`;
  return `${decimal(valor)} s`;
}

/** Une marca y modelo sin repetir la marca si el modelo ya la trae. */
function unirMarca(marca: string | undefined, modelo: string | undefined): string | undefined {
  if (!modelo) return marca;
  if (!marca) return modelo;
  const primera = marca.split(/\s+/)[0].toLowerCase();
  return modelo.toLowerCase().startsWith(primera) ? modelo : `${marca} ${modelo}`;
}

const PROGRAMAS: Record<number, string> = {
  1: "Manual",
  2: "Programa automático",
  3: "Prioridad de diafragma",
  4: "Prioridad de tiempo de exposición",
  5: "Creativo (profundidad de campo)",
  6: "Acción",
  7: "Retrato",
  8: "Paisaje",
};

const MEDICIONES: Record<number, string> = {
  1: "Promedio",
  2: "Ponderada al centro",
  3: "Puntual",
  4: "Multipunto",
  5: "Matricial (evaluativa)",
  6: "Parcial",
};

const BALANCES: Record<number, string> = { 0: "Automático", 1: "Manual" };
const ESCENAS: Record<number, string> = { 0: "Estándar", 1: "Paisaje", 2: "Retrato", 3: "Nocturna" };
const RANGOS_DISTANCIA: Record<number, string> = { 1: "Macro", 2: "Cercano", 3: "Lejano" };
const ESPACIOS: Record<number, string> = { 1: "sRGB", 2: "Adobe RGB", 0xffff: "Sin calibrar" };
const ORIENTACIONES: Record<number, string> = {
  1: "Horizontal (normal)",
  2: "Espejada horizontal",
  3: "Girada 180°",
  4: "Espejada vertical",
  5: "Espejada y girada 90° en sentido antihorario",
  6: "Girada 90° en sentido horario",
  7: "Espejada y girada 90° en sentido horario",
  8: "Girada 90° en sentido antihorario",
};

function rangoObjetivo(info: unknown): string | undefined {
  if (!Array.isArray(info) || info.length < 2) return undefined;
  const [fMin, fMax, aMin, aMax] = info;
  if (!Number.isFinite(fMin) || fMin <= 0) return undefined;
  let salida = !(fMax > fMin) ? `${decimal(fMin)} mm` : `${decimal(fMin)}-${decimal(fMax)} mm`;
  if (Number.isFinite(aMin) && aMin > 0) {
    salida += aMax > aMin ? ` f/${decimal(aMin)}-${decimal(aMax)}` : ` f/${decimal(aMin)}`;
  }
  return salida;
}

/** Traduce el EXIF crudo a los datos de toma; null si no queda ningún campo. */
export function datosTomaDesdeExif(e: ExifCrudo | null): DatosToma | null {
  if (!e) return null;
  const d: DatosToma = {};

  const tiempo = numero(e.ExposureTime);
  if (tiempo !== undefined && tiempo > 0) d.tiempo = formatearTiempo(tiempo, e.ExposureTimeFraccion);
  const f = numero(e.FNumber);
  if (f !== undefined && f > 0) d.diafragma = `f/${decimal(f)}`;
  const iso = numero(e.ISO) ?? numero(e.ISOSpeed);
  if (iso !== undefined && iso > 0) d.iso = iso;
  const focal = numero(e.FocalLength);
  if (focal !== undefined && focal > 0) d.focal = `${decimal(focal)} mm`;
  const focal35 = numero(e.FocalLengthIn35mmFormat);
  if (focal35 !== undefined && focal35 > 0) d.focal35 = `${focal35} mm (equiv. 35 mm)`;
  const comp = numero(e.ExposureBiasValue);
  if (comp !== undefined) {
    const t = decimal(comp);
    d.compensacion = t === "0" || t === "-0" ? "0 EV" : `${comp > 0 ? "+" : ""}${t} EV`;
  }
  const programa = PROGRAMAS[numero(e.ExposureProgram) ?? -1];
  if (programa) d.programa = programa;
  const medicion = MEDICIONES[numero(e.MeteringMode) ?? -1];
  if (medicion) d.medicion = medicion;
  const flash = numero(e.Flash);
  if (flash !== undefined) d.flash = flash & 1 ? "Disparó" : "No disparó";
  const balance = BALANCES[numero(e.WhiteBalance) ?? -1];
  if (balance) d.balanceBlancos = balance;
  const enfoque = RANGOS_DISTANCIA[numero(e.SubjectDistanceRange) ?? -1];
  if (enfoque) d.enfoque = enfoque;
  const distancia = numero(e.SubjectDistance);
  if (distancia !== undefined && distancia > 0 && distancia < 0xffffffff) d.distanciaSujeto = `${decimal(distancia, 2)} m`;
  const zoom = numero(e.DigitalZoomRatio);
  if (zoom !== undefined && zoom > 1) d.zoomDigital = `${decimal(zoom)}x`;
  const escena = ESCENAS[numero(e.SceneCaptureType) ?? -1];
  if (escena) d.escena = escena;
  const fecha = texto(e.DateTimeOriginal);
  if (fecha) d.fecha = fecha.replace(/^(\d{4}):(\d{2}):(\d{2})/, "$1-$2-$3");

  const camara = unirMarca(texto(e.Make), texto(e.Model));
  if (camara) d.camara = camara;
  const objetivo = unirMarca(texto(e.LensMake), texto(e.LensModel));
  if (objetivo) d.objetivo = objetivo;
  const rango = rangoObjetivo(e.LensInfo);
  if (rango) d.objetivoRango = rango;
  const software = texto(e.Software);
  if (software) d.software = software;
  const ancho = numero(e.PixelXDimension) ?? numero(e.ImageWidth);
  const alto = numero(e.PixelYDimension) ?? numero(e.ImageHeight);
  if (ancho !== undefined && ancho > 0) d.ancho = ancho;
  if (alto !== undefined && alto > 0) d.alto = alto;
  const orientacion = ORIENTACIONES[numero(e.Orientation) ?? -1];
  if (orientacion) d.orientacion = orientacion;
  const espacio = ESPACIOS[numero(e.ColorSpace) ?? -1];
  if (espacio) d.espacioColor = espacio;

  return Object.keys(d).length > 0 ? d : null;
}

/** Renglones «Tiempo de exposición: 1/1000 s», para la ficha y para la IA. */
export function textoDatosToma(d: DatosToma): string[] {
  const r: string[] = [];
  const poner = (etiqueta: string, valor: string | number | undefined) => {
    if (valor !== undefined && valor !== "") r.push(`${etiqueta}: ${valor}`);
  };
  poner("Tiempo de exposición", d.tiempo);
  poner("Diafragma", d.diafragma);
  poner("ISO", d.iso);
  poner("Distancia focal", d.focal);
  poner("Focal equivalente", d.focal35);
  poner("Compensación de exposición", d.compensacion);
  poner("Modo de exposición", d.programa);
  poner("Medición", d.medicion);
  poner("Flash", d.flash);
  poner("Balance de blancos", d.balanceBlancos);
  poner("Enfoque", d.enfoque);
  poner("Distancia al sujeto", d.distanciaSujeto);
  poner("Zoom digital", d.zoomDigital);
  poner("Tipo de escena", d.escena);
  poner("Fecha y hora de la toma", d.fecha);
  poner("Cámara", d.camara);
  poner("Objetivo", d.objetivo);
  poner("Rango del objetivo", d.objetivoRango);
  poner("Programa de edición", d.software);
  if (d.ancho && d.alto) r.push(`Tamaño original: ${d.ancho} × ${d.alto} px`);
  poner("Orientación", d.orientacion);
  poner("Espacio de color", d.espacioColor);
  return r;
}

// ---------------------------------------------------------------------------
// Injertar el EXIF del original en la foto que achicó el navegador
// ---------------------------------------------------------------------------

/** Pone Orientation = 1 dentro de una copia del segmento APP1 (si el tag está). */
function orientacionNormal(segmento: Uint8Array): void {
  const tiff = 10;
  if (segmento.length < tiff + 8) return;
  const vista = new DataView(segmento.buffer, segmento.byteOffset, segmento.byteLength);
  const marca = vista.getUint16(tiff);
  const le = marca === 0x4949;
  if (!le && marca !== 0x4d4d) return;
  const ifd0 = tiff + vista.getUint32(tiff + 4, le);
  if (ifd0 + 2 > segmento.length) return;
  const cantidad = Math.min(vista.getUint16(ifd0, le), MAX_ENTRADAS);
  for (let i = 0; i < cantidad; i++) {
    const a = ifd0 + 2 + i * 12;
    if (a + 12 > segmento.length) return;
    if (vista.getUint16(a, le) === 0x0112 && vista.getUint16(a + 2, le) === 3) {
      vista.setUint16(a + 8, 1, le);
      return;
    }
  }
}

/**
 * Copia el segmento APP1 Exif del JPEG original a continuación del SOI del
 * JPEG nuevo (y saca el Exif que la nueva pudiera traer). La orientación queda
 * en «normal», porque el navegador ya giró los píxeles al dibujarla. Si alguno
 * no es JPEG o el original no tiene EXIF, devuelve `nueva` sin cambios.
 *
 * OJO, privacidad: se copia el APP1 entero, así que el resultado CONSERVA el
 * GPS, los números de serie, el dueño y la MakerNote del original. Sirve sólo
 * para que el servidor pueda leer los datos de toma; el servidor está obligado
 * a quitar todos los metadatos del archivo al confirmar la subida.
 */
export function injertarExif(original: Uint8Array, nueva: Uint8Array): Uint8Array {
  try {
    if (!esJpeg(original) || !esJpeg(nueva)) return nueva;
    const fuente = segmentosJpeg(original).find((s) => esSegmentoExif(original, s));
    if (!fuente) return nueva;
    const segmento = original.slice(fuente.inicio, fuente.inicio + fuente.largo);
    orientacionNormal(segmento);

    const quitar = segmentosJpeg(nueva).filter((s) => esSegmentoExif(nueva, s));
    const largoQuitado = quitar.reduce((t, s) => t + s.largo, 0);
    const salida = new Uint8Array(nueva.length - largoQuitado + segmento.length);
    salida.set(nueva.subarray(0, 2), 0);
    salida.set(segmento, 2);
    let destino = 2 + segmento.length;
    let desde = 2;
    for (const s of quitar) {
      salida.set(nueva.subarray(desde, s.inicio), destino);
      destino += s.inicio - desde;
      desde = s.inicio + s.largo;
    }
    salida.set(nueva.subarray(desde), destino);
    return salida;
  } catch {
    return nueva;
  }
}

// ---------------------------------------------------------------------------
// Datos que escribe el alumno a mano
// ---------------------------------------------------------------------------

const MAX_DATO_ALUMNO = 20;

/** Tiempo, diafragma e ISO escritos por el alumno: recorta a 20 y descarta vacíos. */
export function leerDatosTomaAlumno(v: unknown): DatosTomaAlumno | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const salida: DatosTomaAlumno = {};
  for (const clave of ["tiempo", "diafragma", "iso"] as const) {
    const crudo = o[clave];
    const t =
      typeof crudo === "string" ? crudo.trim() : typeof crudo === "number" && Number.isFinite(crudo) ? String(crudo) : "";
    if (t) salida[clave] = t.slice(0, MAX_DATO_ALUMNO);
  }
  return Object.keys(salida).length > 0 ? salida : null;
}

// ---------------------------------------------------------------------------
// Datos de toma guardados en la base
// ---------------------------------------------------------------------------

const CLAVES_TEXTO_TOMA = [
  "tiempo",
  "diafragma",
  "focal",
  "focal35",
  "compensacion",
  "programa",
  "medicion",
  "flash",
  "balanceBlancos",
  "enfoque",
  "distanciaSujeto",
  "zoomDigital",
  "escena",
  "fecha",
  "camara",
  "objetivo",
  "objetivoRango",
  "software",
  "orientacion",
  "espacioColor",
] as const satisfies readonly (keyof DatosToma)[];
const CLAVES_NUMERO_TOMA = ["iso", "ancho", "alto"] as const satisfies readonly (keyof DatosToma)[];
const MAX_TEXTO_TOMA_GUARDADO = 120;

/**
 * Lee `datosToma` tal como viene de la base (Json): sólo las claves de `DatosToma` con el tipo
 * que corresponde, los textos recortados. Cualquier otra clave (GPS, serie, dueño) queda afuera.
 */
export function leerDatosToma(v: unknown): DatosToma | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const salida: DatosToma = {};
  for (const clave of CLAVES_TEXTO_TOMA) {
    const t = typeof o[clave] === "string" ? (o[clave] as string).trim() : "";
    if (t) salida[clave] = t.slice(0, MAX_TEXTO_TOMA_GUARDADO);
  }
  for (const clave of CLAVES_NUMERO_TOMA) {
    const n = o[clave];
    if (typeof n === "number" && Number.isFinite(n)) salida[clave] = n;
  }
  return Object.keys(salida).length > 0 ? salida : null;
}
