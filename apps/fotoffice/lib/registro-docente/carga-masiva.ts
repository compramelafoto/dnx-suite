/**
 * «Cargar muchas clases»: la docente escribe (o pega, o la IA le arma a partir de su documento)
 * la lista de unidades y clases en texto simple, y se crean todas de una vez. Módulo PURO.
 *
 * Formato (pensado para que se pueda escribir sin leer instrucciones):
 *   Unidad 1: La Revolución de Mayo      → empieza una unidad ("Eje", "Bloque" y "Módulo" también)
 *   Las invasiones inglesas              → cualquier otro renglón es una clase
 *   Clase 2: El Cabildo abierto          → "Clase N:" o "N." al principio se sacan del título
 *   - Causas internas y externas         → con sangría, o con guion debajo de una clase sin guion: temas
 *   Tarea: leer páginas 12 a 15          → la tarea de la clase de arriba
 *   Traer: mapa político de América      → lo que tienen que traer ("Llevar:" también)
 * Los renglones vacíos no cuentan.
 */

export const MAX_CLASES_POR_CARGA = 300;
export const MAX_UNIDADES_POR_CARGA = 40;
export const MAX_TITULO = 200;
/** Archivos (PDF o fotos) que la IA lee de una vez. */
export const MAX_ARCHIVOS_CARGA = 10;
const MAX_CAMPO = 4000;

export type ClaseCargada = { titulo: string; temas: string; tarea: string | null; paraTraer: string | null };
export type UnidadCargada = {
  /** null: las clases van a la última unidad que ya tiene la planificación (o a una «Unidad 1» nueva). */
  titulo: string | null;
  clases: ClaseCargada[];
};
export type LoteCargado = { unidades: UnidadCargada[] };

export type ResultadoLectura =
  | { ok: true; lote: LoteCargado; clases: number }
  | { ok: false; error: string };

/** "Unidad 2: …", "Unidad II …", "Eje 3 - …": con número. */
const RE_UNIDAD_NUMERO = /^(?:unidad|eje|bloque|m[oó]dulo)\s*(?:n[°º.]?\s*)?([0-9]+|[ivxlc]+)\b\s*[:.\-–—)]?\s*(.*)$/i;
/** "Unidad: …" o "Unidad" sola. ("Unidades de medida" o "Eje cafetero" no son unidades.) */
const RE_UNIDAD_SIN_NUMERO = /^(?:unidad|eje|bloque|m[oó]dulo)\s*(?:[:.\-–—)]\s*(.*))?$/i;
/** "Clase 3: …", "Clase: …", "1. …", "2) …", "3 - …". ("25 de Mayo" no: el número tiene que llevar signo.) */
const RE_CLASE = /^(?:clase\s*(?:n[°º.]?\s*)?\d*\s*[:.\-–—)]?|\d{1,3}\s*[.)\-–—:])\s*(.*)$/i;
const RE_VINETA = /^[-•*·▪◦‣–]\s+/;
const RE_SANGRIA = /^(?:\t|\s{2,})/;
const RE_TAREA = /^(tarea|actividad(?:es)?)\s*:\s*(.*)$/i;
const RE_TRAER = /^(traer|llevar|para\s+traer|materiales?\s+para\s+(?:traer|llevar))\s*:\s*(.*)$/i;

const recortar = (t: string, max: number) => (t.length > max ? `${t.slice(0, max - 1)}…` : t);
const limpio = (t: string) => t.replace(/\s+/g, " ").trim();

function sumar(previo: string | null, nuevo: string): string {
  return previo ? `${previo}\n${nuevo}` : nuevo;
}

/** Lee el texto y arma el lote. Nunca tira: los problemas vuelven como `error` para la pantalla. */
export function leerTextoDeClases(texto: string): ResultadoLectura {
  const unidades: UnidadCargada[] = [];
  let unidad: UnidadCargada | null = null;
  let clase: ClaseCargada | null = null;
  let clases = 0;
  // Si las clases mismas vienen con viñeta (una lista pegada), otra viñeta es otra clase, no un tema.
  let claseConVineta = false;

  const nuevaUnidad = (titulo: string | null) => {
    unidad = { titulo, clases: [] };
    unidades.push(unidad);
    clase = null;
    claseConVineta = false;
  };
  const nuevaClase = (titulo: string) => {
    if (!unidad) nuevaUnidad(null);
    clase = { titulo: recortar(titulo, MAX_TITULO), temas: "", tarea: null, paraTraer: null };
    unidad!.clases.push(clase);
    clases++;
  };

  for (const crudo of texto.replace(/\r\n?/g, "\n").split("\n")) {
    if (!crudo.trim()) continue;
    const renglon = limpio(crudo);

    const mNumero = RE_UNIDAD_NUMERO.exec(renglon);
    const mSinNumero = mNumero ? null : RE_UNIDAD_SIN_NUMERO.exec(renglon);
    if (mNumero || mSinNumero) {
      const titulo = limpio((mNumero ? mNumero[2] : mSinNumero![1]) ?? "");
      nuevaUnidad(titulo ? recortar(titulo, MAX_TITULO) : `Unidad ${mNumero?.[1] ?? unidades.length + 1}`);
      continue;
    }
    const mTarea = RE_TAREA.exec(renglon);
    if (mTarea && clase) {
      const c = clase as ClaseCargada;
      c.tarea = recortar(sumar(c.tarea, limpio(mTarea[2])), MAX_CAMPO);
      continue;
    }
    const mTraer = RE_TRAER.exec(renglon);
    if (mTraer && clase) {
      const c = clase as ClaseCargada;
      c.paraTraer = recortar(sumar(c.paraTraer, limpio(mTraer[2])), MAX_CAMPO);
      continue;
    }
    const esTema = clase !== null && (RE_SANGRIA.test(crudo) || (RE_VINETA.test(crudo) && !claseConVineta));
    if (esTema) {
      const c = clase as unknown as ClaseCargada;
      const tema = limpio(crudo.replace(RE_SANGRIA, "").replace(RE_VINETA, ""));
      if (tema) c.temas = recortar(c.temas ? `${c.temas}\n${tema}` : tema, MAX_CAMPO);
      continue;
    }
    const conVineta = RE_VINETA.test(crudo);
    const mClase = RE_CLASE.exec(renglon);
    const titulo = limpio(mClase ? mClase[1] : renglon.replace(/^[-•*·▪◦‣–]\s+/, ""));
    nuevaClase(titulo || renglon);
    // Después de crearla: si fue la primera, `nuevaUnidad` habría borrado la marca.
    claseConVineta = conVineta;
  }

  const conClases = unidades.filter((u) => u.clases.length > 0 || u.titulo);
  if (clases === 0) return { ok: false, error: "No encontramos ninguna clase. Escribí una clase por renglón." };
  if (clases > MAX_CLASES_POR_CARGA) {
    return { ok: false, error: `Son ${clases} clases: de una vez se pueden cargar hasta ${MAX_CLASES_POR_CARGA}. Dividilas en dos cargas.` };
  }
  if (conClases.length > MAX_UNIDADES_POR_CARGA) {
    return { ok: false, error: `Son ${conClases.length} unidades: de una vez se pueden cargar hasta ${MAX_UNIDADES_POR_CARGA}.` };
  }
  return { ok: true, lote: { unidades: conClases }, clases };
}

/** El lote vuelto a texto, en el mismo formato: así lo que arma la IA se revisa y se corrige a mano. */
export function textoDeLote(lote: LoteCargado): string {
  const partes: string[] = [];
  lote.unidades.forEach((u, i) => {
    if (u.titulo) partes.push(`${i > 0 ? "\n" : ""}Unidad ${i + 1}: ${limpio(u.titulo)}`);
    for (const c of u.clases) {
      partes.push(limpio(c.titulo));
      for (const t of c.temas.split("\n").map(limpio).filter(Boolean)) partes.push(`- ${t}`);
      if (c.tarea?.trim()) partes.push(`Tarea: ${limpio(c.tarea)}`);
      if (c.paraTraer?.trim()) partes.push(`Traer: ${limpio(c.paraTraer)}`);
    }
  });
  return partes.join("\n");
}

/** Para unir con una unidad que ya existe: sin mayúsculas, acentos ni "Unidad N:" adelante. */
export function claveDeUnidad(titulo: string): string {
  return titulo
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/^(unidad|eje|bloque|modulo)\s*([0-9]+|[ivxlc]+)?\s*[:.\-–—)]?\s*/, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Lo que devuelve la IA (JSON), validado y llevado a un lote. Lo que no tiene forma se descarta en
 * silencio: igual la docente lo revisa como texto antes de crear nada.
 */
export function loteDeRespuestaIa(valor: unknown): LoteCargado | null {
  if (!valor || typeof valor !== "object") return null;
  const unidadesCrudas = (valor as { unidades?: unknown }).unidades;
  if (!Array.isArray(unidadesCrudas)) return null;
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const unidades: UnidadCargada[] = [];
  for (const u of unidadesCrudas) {
    if (!u || typeof u !== "object") continue;
    const clasesCrudas = (u as { clases?: unknown }).clases;
    const clases: ClaseCargada[] = [];
    for (const c of Array.isArray(clasesCrudas) ? clasesCrudas : []) {
      if (!c || typeof c !== "object") continue;
      const titulo = limpio(str((c as { titulo?: unknown }).titulo));
      if (!titulo) continue;
      const temasCrudos = (c as { temas?: unknown }).temas;
      const temas = Array.isArray(temasCrudos) ? temasCrudos.map(str).filter(Boolean).join("\n") : str(temasCrudos);
      clases.push({
        titulo: recortar(titulo, MAX_TITULO),
        temas: recortar(temas, MAX_CAMPO),
        tarea: str((c as { tarea?: unknown }).tarea) || null,
        paraTraer: str((c as { paraTraer?: unknown }).paraTraer) || null,
      });
    }
    const titulo = limpio(str((u as { titulo?: unknown }).titulo)) || null;
    if (clases.length || titulo) unidades.push({ titulo: titulo ? recortar(claveConMayuscula(titulo), MAX_TITULO) : null, clases });
  }
  return unidades.some((u) => u.clases.length) ? { unidades } : null;
}

/** "Unidad 1: La Revolución" → "La Revolución" (el número lo pone la pantalla). */
function claveConMayuscula(titulo: string): string {
  const sin = titulo.replace(/^(unidad|eje|bloque|m[oó]dulo)\s*(?:n[°º.]?\s*)?([0-9]+|[ivxlc]+)?\s*[:.\-–—)]\s*/i, "").trim();
  return sin || titulo;
}
