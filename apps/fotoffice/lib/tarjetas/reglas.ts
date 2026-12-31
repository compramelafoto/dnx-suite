/**
 * Tarjetas souvenir: las reglas puras (sin base ni servidor, las usa también la pantalla). Un juego son
 * 10 tarjetas en 5 hojas de 13x18, dos por hoja. Las fotos salen de lo que el cliente eligió para el
 * fotolibro: ya están editadas, así que no se descarta ninguna; sólo se prefieren las horizontales.
 */

export const TARJETAS_POR_JUEGO = 10;
export const HOJAS = 5;
export const CANTIDAD_POR_OMISION = 60;
export const CANTIDAD_MAX = 1000;
export const NOMBRE_MAX = 40;
const ZOOM_MAX = 3;

/** Las tareas de «Aprobar las tarjetas souvenir»: se cierran al aprobar, no se tildan a mano. */
export const PREFIJO_TAREA = "tarjetas:";
export function esTareaDeAprobacion(origenKey: string | null): boolean {
  return origenKey?.startsWith(PREFIJO_TAREA) ?? false;
}

export type FotoElegible = { id: string; width: number | null; height: number | null; order: number };
/** Como en los fotolibros: `zoom` desde 1 (la foto justa en el marco); `x` e `y` de -1 a 1 (−1 muestra arriba o a la izquierda). */
export type Encuadre = { zoom: number; x: number; y: number };
export type Pieza = { fotoId: string; encuadre: Encuadre; revisar: boolean };

const CENTRADA: Encuadre = { zoom: 1, x: 0, y: 0 };
/** Una vertical recortada a lo ancho pierde mucho: se corre hacia arriba, donde suele estar la cara. */
const HACIA_ARRIBA: Encuadre = { zoom: 1, x: 0, y: -0.6 };

export function esHorizontal(f: { width: number | null; height: number | null }): boolean {
  return f.width !== null && f.height !== null && f.width > f.height;
}

/** La pieza con la que entra una foto: la que no es horizontal queda marcada para revisar. */
export function piezaDe(f: FotoElegible): Pieza {
  const horizontal = esHorizontal(f);
  return { fotoId: f.id, encuadre: { ...(horizontal ? CENTRADA : HACIA_ARRIBA) }, revisar: !horizontal };
}

/** `cuantas` elementos repartidos de punta a punta (si alcanzan, todos distintos). */
function repartir<T>(lista: readonly T[], cuantas: number): T[] {
  if (cuantas <= 0) return [];
  if (lista.length <= cuantas) return [...lista];
  if (cuantas === 1) return [lista[0]!];
  return Array.from({ length: cuantas }, (_, i) => lista[Math.round((i * (lista.length - 1)) / (cuantas - 1))]!);
}

const porOrden = (a: FotoElegible, b: FotoElegible) => a.order - b.order || a.id.localeCompare(b.id);

export function elegirFotos(fotos: readonly FotoElegible[]): Pieza[] | null {
  if (fotos.length < TARJETAS_POR_JUEGO) return null;
  const orden = [...fotos].sort(porOrden);
  const horizontales = repartir(orden.filter(esHorizontal), TARJETAS_POR_JUEGO);
  const resto = repartir(orden.filter((f) => !esHorizontal(f)), TARJETAS_POR_JUEGO - horizontales.length);
  return [...horizontales, ...resto].sort(porOrden).map(piezaDe);
}

/** La cantidad del renglón del pedido, si cuenta tarjetas («100»). Un «1» o un «2» son juegos: va la de siempre. */
export function cantidadDelPedido(cantidad: unknown): number {
  const n = typeof cantidad === "number" ? cantidad : NaN;
  return Number.isInteger(n) && n >= TARJETAS_POR_JUEGO && n <= CANTIDAD_MAX ? n : CANTIDAD_POR_OMISION;
}

export function copiasPorHoja(cantidad: number): number {
  return Math.max(1, Math.ceil(cantidad / TARJETAS_POR_JUEGO));
}

export function textoDeTarjeta(nombre: string): string {
  const limpio = nombre.normalize("NFC").replace(/\s+/g, " ").trim().toLocaleUpperCase("es-AR").replace(/\s*\bXV$/, "").trim();
  return limpio === "" ? "" : `${limpio} XV`;
}

/** El nombre de la quinceañera según el cuestionario. Nunca el del contacto, que suele ser la madre o el padre. */
export function nombreSugerido(respuestas: unknown): string | null {
  if (!Array.isArray(respuestas)) return null;
  for (const r of respuestas as unknown[]) {
    if (typeof r !== "object" || r === null) continue;
    const { preguntaId, seccion, valor } = r as Record<string, unknown>;
    if (preguntaId !== "nombre" || typeof seccion !== "string" || !/quincea/i.test(seccion) || typeof valor !== "string") continue;
    const nombre = valor.replace(/\s+/g, " ").trim().slice(0, NOMBRE_MAX);
    if (nombre) return nombre;
  }
  return null;
}

/** «Sesión de Uma XV» o «XV de Uma» → «Uma». Cualquier otro nombre de galería no dice de quién es. */
export function nombreDeGaleria(galeria: string): string | null {
  const m = /^(?:.*\bde\s+)?(\S.*?)\s+XV$/i.exec(galeria.trim()) ?? /^XV\s+(?:de\s+)?(\S.*)$/i.exec(galeria.trim());
  const nombre = m?.[1]?.replace(/\s+/g, " ").trim().slice(0, NOMBRE_MAX) ?? "";
  return nombre && !/sesi[oó]n|fiesta|cumple/i.test(nombre) ? nombre : null;
}

export function huellaDeSeleccion(ids: readonly string[]): string {
  return [...ids].sort().join(",");
}

export function indicaciones(p: { cantidad: number; entrega: string | null }): string {
  const copias = copiasPorHoja(p.cantidad);
  const cuando = p.entrega ? `Las necesitamos para el ${p.entrega.split("-").reverse().join("/")}.` : null;
  return [
    `Son ${copias * HOJAS} copias 13x18 en total, papel brillo: ${copias} ${copias === 1 ? "COPIA" : "COPIAS"} DE CADA UNA de las ${HOJAS} hojas.`,
    "Imprimir la hoja completa, con sus márgenes blancos, sin recortar ni ampliar. No hace falta cortarlas al medio: las cortamos nosotros.",
    cuando,
  ].filter(Boolean).join("\n");
}

const acotar = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const esNumero = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

/** Lee las piezas guardadas (o mandadas por la pantalla): 10 fotos distintas, con el encuadre dentro de sus límites. */
export function leerPiezas(json: unknown): Pieza[] | null {
  if (!Array.isArray(json) || json.length !== TARJETAS_POR_JUEGO) return null;
  const piezas: Pieza[] = [];
  for (const p of json as unknown[]) {
    if (typeof p !== "object" || p === null) return null;
    const { fotoId, encuadre, revisar } = p as Record<string, unknown>;
    if (typeof fotoId !== "string" || fotoId === "" || fotoId.length > 64 || typeof encuadre !== "object" || encuadre === null) return null;
    const { zoom, x, y } = encuadre as Record<string, unknown>;
    if (!esNumero(zoom) || !esNumero(x) || !esNumero(y)) return null;
    piezas.push({ fotoId, encuadre: { zoom: acotar(zoom, 1, ZOOM_MAX), x: acotar(x, -1, 1), y: acotar(y, -1, 1) }, revisar: revisar === true });
  }
  return new Set(piezas.map((p) => p.fotoId)).size === TARJETAS_POR_JUEGO ? piezas : null;
}
