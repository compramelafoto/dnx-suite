/**
 * Encuadre de las fotos en los collages llenos (spec 12): cada foto se recorta para llenar su
 * hueco sin cortar caras ni cabezas, y con una composición correcta.
 *
 * Todo en fracciones de la foto ya derecha (0 a 1, origen arriba a la izquierda). Las caras
 * salen de Rekognition `DetectFaces` (ver ../caras.ts). Puro: sin red ni disco.
 */

export type CajaCara = { left: number; top: number; width: number; height: number };
export type Recorte = { left: number; top: number; width: number; height: number };

export type FotoConCaras = { ancho: number; alto: number; caras: CajaCara[] };
/**
 * Hueco del collage, en píxeles de la historia. `tapadoArriba`: cuántos píxeles de arriba del
 * hueco tapa Instagram (foto de perfil y nombre); ahí no puede quedar una cara importante.
 */
export type HuecoLleno = { ancho: number; alto: number; tapadoArriba: number };

/** Las caras menores a esta fracción de la más grande son de fondo. */
const CARA_RELEVANTE = 0.35;
/** Caras más chicas que esto (fracción del alto de la foto) no cuentan: público lejano, cuadros. */
const CARA_MINIMA = 0.025;
/** Aire alrededor de una cara importante, en tamaños de cara: pelo arriba, mentón y cuello abajo. */
const AIRE = { arriba: 0.85, abajo: 0.5, costados: 0.3 } as const;
/** Altura de los ojos en el recorte: el tercio superior. */
const OJOS = 0.36;
/** Acercamientos que se prueban: primero la foto lo más entera posible. */
const ESCALAS = [1, 0.92, 0.85] as const;
const PASOS = 40;

const acotar = (v: number, min: number, max: number) => Math.min(Math.max(v, min), max);

type Rect = { x0: number; y0: number; x1: number; y1: number };

const rectDe = (c: CajaCara): Rect => ({ x0: c.left, y0: c.top, x1: c.left + c.width, y1: c.top + c.height });

/** Qué fracción de la cara queda dentro del recorte. */
function fraccionAdentro(c: CajaCara, r: Rect): number {
  const ix = Math.max(0, Math.min(c.left + c.width, r.x1) - Math.max(c.left, r.x0));
  const iy = Math.max(0, Math.min(c.top + c.height, r.y1) - Math.max(c.top, r.y0));
  return (ix * iy) / (c.width * c.height);
}

/** Caras válidas (con medidas) y cuáles son las importantes. */
export function clasificarCaras(caras: CajaCara[]): { todas: CajaCara[]; importantes: CajaCara[] } {
  const todas = caras.filter(
    (c) =>
      [c.left, c.top, c.width, c.height].every((n) => Number.isFinite(n)) &&
      c.width > 0 &&
      c.height >= CARA_MINIMA,
  );
  const mayor = Math.max(0, ...todas.map((c) => c.height));
  return { todas, importantes: todas.filter((c) => c.height >= mayor * CARA_RELEVANTE) };
}

export type Encuadre = { recorte: Recorte; puntaje: number; caraPrincipal: number };

/**
 * El mejor recorte de `foto` para `hueco`, o `null` si no hay forma de llenarlo sin cortar una
 * cara importante (o si la foto no tiene caras: sin caras no se recorta a ciegas).
 *
 * Reglas (spec 12): cada cara importante entra entera con su aire, o queda afuera del todo
 * (y entra al menos una); las caras de fondo, mejor enteras o afuera; ojos en el tercio
 * superior; un grupo al centro y una persona sola en un tercio o al centro; nunca cortar justo
 * debajo del mentón; ninguna cara importante en la parte tapada por Instagram.
 *
 * `puntaje`: más alto es mejor (cuánta foto conserva menos las penalizaciones).
 * `caraPrincipal`: alto de la cara más grande que entró, en fracción del alto del hueco.
 */
export function encuadrar(foto: FotoConCaras, hueco: HuecoLleno): Encuadre | null {
  if (foto.ancho <= 0 || foto.alto <= 0 || hueco.ancho <= 0 || hueco.alto <= 0) return null;
  const { todas, importantes } = clasificarCaras(foto.caras);
  if (importantes.length === 0) return null;

  const aspectoFoto = foto.ancho / foto.alto;
  const aspectoHueco = hueco.ancho / hueco.alto;
  // Recorte más grande con la forma del hueco, en fracciones de la foto.
  const wMax = aspectoFoto > aspectoHueco ? aspectoHueco / aspectoFoto : 1;
  const hMax = aspectoFoto > aspectoHueco ? 1 : aspectoFoto / aspectoHueco;
  const tapado = acotar(hueco.tapadoArriba / hueco.alto, 0, 1);

  // `as`: TypeScript no sigue las asignaciones dentro de los bucles y lo daría por siempre null.
  let mejor = null as Encuadre | null;
  for (const escala of ESCALAS) {
    const w = wMax * escala;
    const h = hMax * escala;
    for (let i = 0; i <= PASOS; i++) {
      for (let j = 0; j <= PASOS; j++) {
        const x0 = (1 - w) * (i / PASOS);
        const y0 = (1 - h) * (j / PASOS);
        const r: Rect = { x0, y0, x1: x0 + w, y1: y0 + h };
        const puntaje = puntuar(r, w, h, todas, importantes, tapado);
        if (puntaje === null) continue;
        if (!mejor || puntaje.total > mejor.puntaje) {
          mejor = { puntaje: puntaje.total, caraPrincipal: puntaje.caraPrincipal, recorte: { left: x0, top: y0, width: w, height: h } };
        }
      }
    }
    // Si a esta escala ya hay un buen recorte, no hace falta acercar más.
    if (mejor && mejor.puntaje > 0.25) break;
  }
  return mejor;
}

function puntuar(
  r: Rect,
  w: number,
  h: number,
  todas: CajaCara[],
  importantes: CajaCara[],
  tapado: number,
): { total: number; caraPrincipal: number } | null {
  let pena = 0;
  const adentro: CajaCara[] = [];
  for (const c of importantes) {
    const f = fraccionAdentro(c, r);
    if (f < 0.02) {
      pena += 0.25; // queda afuera: se pierde una persona, pero no se la corta
      continue;
    }
    // Entra: tiene que entrar entera, con su aire (el aire puede salirse de la foto, no del recorte).
    const z = {
      x0: Math.max(0, c.left - c.width * AIRE.costados),
      x1: Math.min(1, c.left + c.width * (1 + AIRE.costados)),
      y0: Math.max(0, c.top - c.height * AIRE.arriba),
      y1: Math.min(1, c.top + c.height * (1 + AIRE.abajo)),
    };
    const eps = 1e-9;
    if (z.x0 < r.x0 - eps || z.x1 > r.x1 + eps || z.y0 < r.y0 - eps || z.y1 > r.y1 + eps) return null;
    // Ninguna cara importante en la parte del hueco que tapa Instagram.
    if (tapado > 0 && (c.top - r.y0) / h < tapado) return null;
    adentro.push(c);
  }
  if (adentro.length === 0) return null;

  // Caras de fondo cortadas por la mitad: se ven mal.
  for (const c of todas) {
    if (importantes.includes(c)) continue;
    const f = fraccionAdentro(c, r);
    if (f > 0.05 && f < 0.95) pena += 0.08;
  }

  const u = adentro.map(rectDe).reduce((a, b) => ({
    x0: Math.min(a.x0, b.x0),
    y0: Math.min(a.y0, b.y0),
    x1: Math.max(a.x1, b.x1),
    y1: Math.max(a.y1, b.y1),
  }));
  // Ojos en el tercio superior.
  const ojos = (u.y0 + (u.y1 - u.y0) * 0.4 - r.y0) / h;
  pena += Math.abs(ojos - OJOS) * 0.9;
  // Grupo al centro; persona sola en el tercio o el centro más cercano.
  const cx = ((u.x0 + u.x1) / 2 - r.x0) / w;
  const objetivo =
    adentro.length === 1
      ? [1 / 3, 1 / 2, 2 / 3].reduce((p, t) => (Math.abs(t - cx) < Math.abs(p - cx) ? t : p))
      : 0.5;
  pena += Math.abs(cx - objetivo) * 0.6;
  // No cortar justo debajo del mentón: o entra el torso o el recorte es un retrato cerrado.
  const altoCara = u.y1 - u.y0;
  if ((r.y1 - u.y1) / altoCara < 1.2) pena += 0.3;

  const caraPrincipal = Math.max(...adentro.map((c) => c.height)) / h;
  return { total: w * h * 0.6 - pena, caraPrincipal };
}

export type Reparto = {
  /** Para cada hueco, el índice de la foto (en `fotos`) que va en él. */
  orden: number[];
  /** El recorte de cada hueco, en el mismo orden. */
  recortes: Recorte[];
  /** Puntaje de cada hueco (mismo orden): sirve para descartar repartos con un hueco flojo. */
  valores: number[];
  puntaje: number;
};

/**
 * Reparte `fotos` entre `huecos` (una por hueco, sin repetir) de la forma que más puntaje da
 * sin cortar ninguna cara. `null` si no alcanzan las fotos o no hay ningún reparto posible.
 *
 * El hueco más grande prefiere la foto donde la cara principal se ve más grande (la foto
 * protagonista); en los chicos, una cara diminuta resta.
 */
export function repartir(fotos: FotoConCaras[], huecos: HuecoLleno[]): Reparto | null {
  if (huecos.length === 0 || fotos.length < huecos.length) return null;
  const mayor = huecos.reduce((m, h, i) => (h.ancho * h.alto > huecos[m]!.ancho * huecos[m]!.alto ? i : m), 0);
  // Encuadre de cada foto en cada hueco, una sola vez.
  const tabla = huecos.map((h, k) =>
    fotos.map((f) => {
      const e = encuadrar(f, h);
      if (!e) return null;
      const caraPx = e.caraPrincipal * h.alto;
      let extra = 0;
      if (caraPx < 40) extra -= 0.2; // cara diminuta: no se reconoce a nadie
      if (e.caraPrincipal > 0.45) extra -= 0.15; // cara enorme en un hueco chico: queda apretado
      if (k === mayor) extra += Math.min(e.caraPrincipal, 0.3); // protagonista en el grande
      return { ...e, valor: e.puntaje + extra };
    }),
  );

  let mejor: Reparto | null = null;
  const usadas = new Set<number>();
  const orden: number[] = [];
  let suma = 0;
  const probar = (k: number) => {
    if (k === huecos.length) {
      if (!mejor || suma > mejor.puntaje + 1e-9) {
        mejor = {
          orden: [...orden],
          recortes: orden.map((i, n) => tabla[n]![i]!.recorte),
          valores: orden.map((i, n) => tabla[n]![i]!.valor),
          puntaje: suma,
        };
      }
      return;
    }
    for (let i = 0; i < fotos.length; i++) {
      const e = tabla[k]![i];
      if (usadas.has(i) || !e) continue;
      usadas.add(i);
      orden.push(i);
      suma += e.valor;
      probar(k + 1);
      suma -= e.valor;
      orden.pop();
      usadas.delete(i);
    }
  };
  probar(0);
  return mejor;
}
