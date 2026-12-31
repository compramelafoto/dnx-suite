import { ALFABETO_CODIGO } from "./cuentas";
import { redondear2 } from "./notas";

/** Tipo de TP: el escrito de siempre o el de fotografía (la entrega son fotos con datos de toma). */
export const TIPOS_TP = ["ESCRITO", "FOTOGRAFIA"] as const;
export type TipoTp = (typeof TIPOS_TP)[number];

/** Cualquier valor que no sea «FOTOGRAFIA» es un TP escrito. */
export function leerTipoTp(v: unknown): TipoTp {
  return v === "FOTOGRAFIA" ? "FOTOGRAFIA" : "ESCRITO";
}

/** Largo máximo del epígrafe de cada foto. */
export const MAX_EPIGRAFE = 200;
/** Lado máximo (px) cuando el navegador achica una foto de un TP de fotografía. */
export const LADO_MAX_FOTO_FOTOGRAFIA = 3000;
/** Calidad JPEG al achicar una foto de un TP de fotografía. */
export const CALIDAD_JPEG_FOTOGRAFIA = 0.92;

/** Mismo alfabeto que el código de curso (sin letras ni números que se confunden). */
export const ALFABETO_CODIGO_TP = ALFABETO_CODIGO;
const LARGO_CODIGO_TP = 8;

function azarSeguro(): number {
  const buf = new Uint32Array(1);
  globalThis.crypto.getRandomValues(buf);
  return buf[0] / 0x1_0000_0000;
}

/** Código de 8 caracteres para entrar al TP. `rand` devuelve un número en [0, 1). */
export function generarCodigoTp(rand: () => number = azarSeguro): string {
  let c = "";
  for (let i = 0; i < LARGO_CODIGO_TP; i++) {
    c += ALFABETO_CODIGO_TP[Math.floor(rand() * ALFABETO_CODIGO_TP.length)];
  }
  return c;
}

/** Reparte 100 % entre n consignas; el resto va a las primeras. */
export function repartirPesos(n: number): number[] {
  if (!Number.isInteger(n) || n <= 0) return [];
  const base = Math.floor(100 / n);
  const resto = 100 - base * n;
  return Array.from({ length: n }, (_, i) => base + (i < resto ? 1 : 0));
}

export function validarPesos(pesos: readonly number[]): { ok: true } | { ok: false; error: string } {
  if (pesos.length === 0) return { ok: false, error: "Cargá al menos una consigna." };
  if (pesos.some((p) => !Number.isInteger(p))) {
    return { ok: false, error: "Los pesos tienen que ser números enteros." };
  }
  if (pesos.some((p) => p <= 0)) {
    return { ok: false, error: "Cada consigna tiene que pesar más de 0 %." };
  }
  const suma = pesos.reduce((a, b) => a + b, 0);
  if (suma !== 100) {
    return { ok: false, error: `Los pesos tienen que sumar 100 %, ahora suman ${suma} %.` };
  }
  return { ok: true };
}

/** Nota sobre 10 ponderada por peso; null si falta algún puntaje. */
export function notaPonderada(items: readonly { peso: number; puntaje: number | null }[]): number | null {
  if (items.length === 0) return null;
  let total = 0;
  let pesos = 0;
  for (const it of items) {
    if (it.puntaje === null) return null;
    total += it.peso * it.puntaje;
    pesos += it.peso;
  }
  if (pesos <= 0) return null;
  return redondear2(total / pesos);
}

/** Lee un puntaje escrito a mano: coma o punto decimal, de 0 a 10 con un decimal; vacío = sin puntaje. */
export function leerPuntaje(
  texto: string,
): { ok: true; valor: number | null } | { ok: false; error: string } {
  const t = texto.trim().replace(",", ".");
  if (t === "") return { ok: true, valor: null };
  if (!/^-?\d+(\.\d+)?$/.test(t)) return { ok: false, error: "Escribí un número, por ejemplo 7,5." };
  const n = Number(t);
  if (n < 0 || n > 10) return { ok: false, error: "El puntaje va de 0 a 10." };
  if (Math.round(n * 10) / 10 !== n) return { ok: false, error: "El puntaje admite un solo decimal." };
  return { ok: true, valor: n };
}

/**
 * Último instante del día de `fecha` en Argentina (UTC-3, sin horario de verano).
 * `fecha` es una columna @db.Date: se toma su día en UTC.
 */
export function finDelDiaArgentina(fecha: Date): Date {
  return new Date(
    Date.UTC(fecha.getUTCFullYear(), fecha.getUTCMonth(), fecha.getUTCDate(), 23, 59, 59, 999) +
      3 * 60 * 60 * 1000,
  );
}

export function esTarde(entregadaAt: Date, entregaHasta: Date | null): boolean {
  if (!entregaHasta) return false;
  return entregadaAt.getTime() > finDelDiaArgentina(entregaHasta).getTime();
}

export const ESTADOS_ENTREGA = ["BORRADOR", "ENTREGADA", "APROBADA"] as const;
export type EstadoEntrega = (typeof ESTADOS_ENTREGA)[number];

/** El estudiante puede tocar su entrega mientras no esté aprobada y el TP siga abierto. */
export function puedeEditarEntrega(e: { estado: EstadoEntrega; tpCerrado: boolean }): boolean {
  if (e.tpCerrado) return false;
  return e.estado === "BORRADOR" || e.estado === "ENTREGADA";
}

export const MAX_FOTOS_ENTREGA = 12;
export const MAX_BYTES_FOTO = 8 * 1024 * 1024;
export const TIPOS_FOTO = ["image/jpeg", "image/png", "image/webp"] as const;

const EXTENSION: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};
const EXTENSIONES = new Set(Object.values(EXTENSION));

export function carpetaDeEntrega(tpId: string, entregaId: string): string {
  return `registro-docente/tp/${tpId}/${entregaId}`;
}

export function claveDeFoto(tpId: string, entregaId: string, id: string, tipo: string): string {
  const ext = EXTENSION[tipo];
  if (!ext) throw new Error("Tipo de foto no permitido.");
  return `${carpetaDeEntrega(tpId, entregaId)}/${id}.${ext}`;
}

/** Extensión que corresponde a un tipo de foto permitido, o null. */
export function extensionDeTipoFoto(tipo: string): string | null {
  return EXTENSION[tipo] ?? null;
}

/**
 * Forma general de la clave de una foto de entrega: `registro-docente/tp/<tp>/<entrega>/<archivo>.<ext>`.
 * No sabe a qué entrega pertenece; para eso, `esClaveDeEntrega`.
 */
export function esClaveDeFotoTp(clave: string): boolean {
  if (clave.includes("..")) return false;
  const partes = clave.split("/");
  if (partes.length !== 5 || partes[0] !== "registro-docente" || partes[1] !== "tp") return false;
  if (!partes[2] || !partes[3]) return false;
  // La carpeta del material del TP no es una entrega.
  if (partes[3] === CARPETA_MATERIAL) return false;
  const archivo = partes[4];
  const punto = archivo.lastIndexOf(".");
  if (punto <= 0) return false;
  return EXTENSIONES.has(archivo.slice(punto + 1));
}

const CARPETA_MATERIAL = "material";
const EXTENSION_MATERIAL: Record<string, string> = { "application/pdf": "pdf", ...EXTENSION };
const EXTENSIONES_MATERIAL = new Set(Object.values(EXTENSION_MATERIAL));

/** `registro-docente/tp/<tpId>/material/<id>.<pdf|jpg|png|webp>` */
export function claveDeMaterial(tpId: string, id: string, tipo: string): string {
  const ext = EXTENSION_MATERIAL[tipo];
  if (!ext) throw new Error("Tipo de material no permitido.");
  return `registro-docente/tp/${tpId}/${CARPETA_MATERIAL}/${id}.${ext}`;
}

/** Extensión que corresponde a un tipo de material permitido, o null. */
export function extensionDeTipoMaterial(tipo: string): string | null {
  return EXTENSION_MATERIAL[tipo] ?? null;
}

/** ¿Es una clave de material de ESE TP? Una sola carpeta, sin `..`. */
export function esClaveDeMaterial(clave: string, tpId: string): boolean {
  const prefijo = `registro-docente/tp/${tpId}/${CARPETA_MATERIAL}/`;
  if (!tpId || !clave.startsWith(prefijo)) return false;
  const resto = clave.slice(prefijo.length);
  if (!resto || resto.includes("/") || resto.includes("..")) return false;
  const punto = resto.lastIndexOf(".");
  if (punto <= 0) return false;
  return EXTENSIONES_MATERIAL.has(resto.slice(punto + 1));
}

/** Forma general de una clave de material (sin saber de qué TP). */
export function esClaveDeMaterialGeneral(clave: string): boolean {
  const partes = clave.split("/");
  return partes.length === 5 && !!partes[2] && esClaveDeMaterial(clave, partes[2]);
}

/** ¿La clave es un archivo de foto suelto (una sola carpeta, sin `..`) directo dentro de `carpeta`? */
function esFotoDentroDe(clave: string, carpeta: string): boolean {
  const prefijo = `${carpeta}/`;
  if (!clave.startsWith(prefijo)) return false;
  const resto = clave.slice(prefijo.length);
  if (!resto || resto.includes("/") || resto.includes("..")) return false;
  const punto = resto.lastIndexOf(".");
  if (punto <= 0) return false;
  return EXTENSIONES.has(resto.slice(punto + 1));
}

export function esClaveDeEntrega(clave: string, tpId: string, entregaId: string): boolean {
  return esFotoDentroDe(clave, carpetaDeEntrega(tpId, entregaId));
}

// ── Subidas de un TP de fotografía ──
//
// El navegador sube el ORIGINAL (con GPS y series) a este prefijo; `confirmarFoto` guarda la versión
// limpia bajo `registro-docente/tp/…` y borra la subida. Si la confirmación no llega nunca (cerró la
// pestaña, se cortó la red), el original queda acá sin fila que lo nombre: una regla de vencimiento
// de R2 sobre este prefijo (1 día) lo borra. Nada guardado en la base apunta nunca a este prefijo.

/** Prefijo de las subidas de los TP de fotografía. Lleva una regla de vencimiento de 1 día en R2. */
export const PREFIJO_SUBIDAS_TP_FOTOGRAFIA = "registro-docente/tp-subidas/";

export function carpetaDeSubida(tpId: string, entregaId: string): string {
  return `${PREFIJO_SUBIDAS_TP_FOTOGRAFIA}${tpId}/${entregaId}`;
}

/** `registro-docente/tp-subidas/<tp>/<entrega>/<id>.<ext>`: la misma estructura que `claveDeFoto`. */
export function claveDeSubidaFoto(tpId: string, entregaId: string, id: string, tipo: string): string {
  const ext = EXTENSION[tipo];
  if (!ext) throw new Error("Tipo de foto no permitido.");
  return `${carpetaDeSubida(tpId, entregaId)}/${id}.${ext}`;
}

/** ¿Es la subida de una foto de ESA entrega? */
export function esClaveDeSubidaEntrega(clave: string, tpId: string, entregaId: string): boolean {
  if (!tpId || !entregaId) return false;
  return esFotoDentroDe(clave, carpetaDeSubida(tpId, entregaId));
}

/** Forma general de una clave de subida (sin saber de qué entrega). */
export function esClaveDeSubidaFotoTp(clave: string): boolean {
  if (!clave.startsWith(PREFIJO_SUBIDAS_TP_FOTOGRAFIA)) return false;
  const partes = clave.slice(PREFIJO_SUBIDAS_TP_FOTOGRAFIA.length).split("/");
  if (partes.length !== 3 || !partes[0] || !partes[1]) return false;
  return esClaveDeSubidaEntrega(clave, partes[0], partes[1]);
}
