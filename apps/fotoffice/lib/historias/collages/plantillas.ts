import type { DesignBlock, DesignDocument, VariableContract } from "@repo/design-studio";
import type { Cuenta } from "../plan";
import type { TipoEvento } from "../tipo-evento";
import { LOGO_ASPECTO } from "./logos";
import { LOGO_REF, LOGO_REF_OSCURO } from "./recursos";

export { LOGO_REF, LOGO_REF_OSCURO, leerRecursoHistoria } from "./recursos";

/**
 * Plantillas de collage para las historias de eventos de DNX (@dnxestudio y @dnxfotografia).
 *
 * Estilo (spec 11.1, después de que Daniel rechazó las primeras 29): sobrio y editorial, como
 * un estudio de fotografía de alta gama. Las fotos son las protagonistas: van derechas, enteras
 * y con márgenes generosos sobre un fondo liso (blanco, negro, grafito o crema). Una sola
 * tipografía recta por pieza (DM Sans o Playfair Display, sin cursiva), un logo chico y como
 * único texto el nombre del evento («XV Valen», «Boda de Iván y Yami»). Nada de frases,
 * cursivas doradas, círculos, neón, degradados, polaroids ni fotos inclinadas.
 *
 * **Cabezas:** cada hueco tiene la proporción exacta de la foto que recibe (2:3 vertical o
 * 3:2 horizontal, que es como salen de la cámara), así que la foto entra entera. En un evento
 * real ~80 % de las fotos son horizontales: por eso la mayoría de las plantillas son de
 * horizontales.
 *
 * Variables:
 * - EVENTO: `foto1`…`fotoN` (N ≤ 4), `nombre` (puede venir vacío: la pieza tiene que quedar
 *   bien sin él) y `logo`.
 * - DEDICATORIA: `foto1` (vertical), `titulo` («Felices 16», «Feliz aniversario»), `nombre`
 *   («Valen», «Iván y Yami») y `logo`.
 *
 * El logo es blanco o negro según el fondo (`tintaLogo`); quien dibuja usa `refLogo`.
 *
 * Zona segura: Instagram tapa ~250 px arriba y abajo. Las fotos pueden pasar por debajo; el
 * texto y el logo, nunca (lo controla el test).
 */

export const STORY_W = 1080;
export const STORY_H = 1920;
export const SEGURA = 250;

export type Aspecto = "VERTICAL" | "HORIZONTAL";

export type PlantillaHistoria = {
  id: string;
  nombre: string;
  /** EVENTO: historias del evento. DEDICATORIA: aniversarios y cumpleaños. */
  uso: "EVENTO" | "DEDICATORIA";
  fotos: 1 | 2 | 3 | 4;
  /** Forma del hueco de foto1…fotoN, en orden: cada uno recibe una foto de esa forma. */
  huecos: Aspecto[];
  tipos: TipoEvento[] | "TODOS";
  /** Color del logo: blanco sobre fondo oscuro, negro sobre fondo claro. */
  tintaLogo: "BLANCA" | "NEGRA";
  document: DesignDocument;
  contract: VariableContract;
};

// ---------------------------------------------------------------------------
// Paleta: sólo neutros
// ---------------------------------------------------------------------------

const C = {
  blanco: "#ffffff",
  negro: "#0e0e0e",
  grafito: "#1d1d1d",
  crema: "#f3efe8",
  tinta: "#1a1a1a",
  claro: "#f2f2f2",
  gris: "#8a8a8a",
} as const;

type Fuente = "dmSans" | "playfairDisplay";

// ---------------------------------------------------------------------------
// Piezas
// ---------------------------------------------------------------------------

type OpcionesTexto = {
  /** Alto visual de la letra en píxeles de la historia (el Designer lo pide en puntos). */
  px: number;
  font: Fuente;
  color: string;
  lines?: number;
  align?: "left" | "center" | "right";
  valign?: "top" | "middle" | "bottom";
  upper?: boolean;
  lh?: number;
  /** Alto de la caja; sin él, el que piden los renglones. */
  h?: number;
};

function texto(id: string, content: string, x: number, y: number, w: number, o: OpcionesTexto): DesignBlock {
  const lh = o.lh ?? 1.15;
  const lines = o.lines ?? 1;
  return {
    id,
    type: "text",
    x,
    y,
    width: w,
    height: o.h ?? Math.ceil(o.px * lh * lines) + 6,
    fontId: o.font,
    fontSize: Math.round(o.px * 0.75 * 100) / 100,
    fontWeight: "normal",
    fontStyle: "normal",
    color: o.color,
    align: o.align ?? "center",
    verticalAlign: o.valign ?? "middle",
    ...(o.upper ? { textTransform: "uppercase" as const } : {}),
    content,
    maxLines: lines,
    lineHeight: lh,
  };
}

/** Hueco de foto vertical (2:3) de ancho `w`. */
function fotoV(n: number, x: number, y: number, w: number): DesignBlock {
  return hueco(n, x, y, w, (w * 3) / 2);
}

/** Hueco de foto horizontal (3:2) de ancho `w`. */
function fotoH(n: number, x: number, y: number, w: number): DesignBlock {
  return hueco(n, x, y, w, (w * 2) / 3);
}

function hueco(n: number, x: number, y: number, w: number, h: number): DesignBlock {
  const r = (v: number) => Math.round(v * 100) / 100;
  return { id: `f${n}`, type: "image", x: r(x), y: r(y), width: r(w), height: r(h), variableKey: `foto${n}`, fit: "cover" };
}

/** Logo de la cuenta, de `ancho` píxeles. */
function logo(x: number, y: number, ancho: number): DesignBlock {
  return {
    id: "logo",
    type: "image",
    x: Math.round(x),
    y: Math.round(y),
    width: ancho,
    height: Math.round(ancho / LOGO_ASPECTO),
    variableKey: "logo",
    fit: "contain",
  };
}

/** Logo centrado en la historia. */
function logoCentrado(y: number, ancho: number): DesignBlock {
  return logo((STORY_W - ancho) / 2, y, ancho);
}

/** Filete recto y fino. */
function filete(id: string, x: number, y: number, w: number, color: string, grosor = 2): DesignBlock {
  return { id, type: "rect", x, y, width: w, height: grosor, fillColor: color };
}

// ---------------------------------------------------------------------------
// Contrato y armado
// ---------------------------------------------------------------------------

function contrato(uso: PlantillaHistoria["uso"], fotos: number): VariableContract {
  const variables: VariableContract["variables"] = [
    { key: "nombre", type: "text", label: "Nombre del evento (puede ir vacío)", required: false, sampleValue: "Boda de Iván y Yami", maxLength: 40 },
    { key: "logo", type: "image", label: "Logo de la cuenta", required: true, sampleValue: "dnx:logo-estudio" },
    ...Array.from({ length: fotos }, (_, i) => ({
      key: `foto${i + 1}`,
      type: "image" as const,
      label: `Foto ${i + 1}`,
      required: true,
      sampleValue: `foto-${i + 1}.jpg`,
    })),
  ];
  if (uso === "DEDICATORIA") {
    variables.unshift({ key: "titulo", type: "text", label: "Título", required: true, sampleValue: "Felices 16", maxLength: 30 });
    variables[1] = { ...variables[1]!, label: "Nombres", sampleValue: "Iván y Yami" } as (typeof variables)[number];
  }
  return { variables };
}

type Definicion = {
  id: string;
  nombre: string;
  uso?: PlantillaHistoria["uso"];
  fondo: string;
  tintaLogo: PlantillaHistoria["tintaLogo"];
  bloques: DesignBlock[];
};

function armar(d: Definicion): PlantillaHistoria {
  const uso = d.uso ?? "EVENTO";
  // Las formas de los huecos salen de las cajas: una sola fuente de verdad.
  const huecos: Aspecto[] = [];
  for (let n = 1; ; n++) {
    const b = d.bloques.find((x) => x.type === "image" && x.variableKey === `foto${n}`);
    if (!b) break;
    huecos.push(b.height > b.width ? "VERTICAL" : "HORIZONTAL");
  }
  if (huecos.length < 1 || huecos.length > 4) throw new Error(`Plantilla ${d.id}: ${huecos.length} fotos`);
  return {
    id: d.id,
    nombre: d.nombre,
    uso,
    fotos: huecos.length as PlantillaHistoria["fotos"],
    huecos,
    tipos: "TODOS",
    tintaLogo: d.tintaLogo,
    contract: contrato(uso, huecos.length),
    document: {
      schemaVersion: 1,
      metadata: { name: `dnx-historia-${d.id}`, description: `Historia DNX: ${d.nombre}.` },
      format: { medium: "SCREEN", width: STORY_W, height: STORY_H },
      sides: [{ id: "historia", name: "Historia", background: d.fondo, blocks: d.bloques }],
    },
  };
}

const NOMBRE = "{{nombre}}";
const TITULO = "{{titulo}}";

// ---------------------------------------------------------------------------
// Una horizontal
// ---------------------------------------------------------------------------

const horizontalBlanca = armar({
  id: "horizontal-blanca",
  nombre: "Una horizontal grande sobre blanco, el nombre debajo y el logo al pie",
  fondo: C.blanco,
  tintaLogo: "NEGRA",
  bloques: [
    fotoH(1, 60, 520, 960),
    texto("nombre", NOMBRE, 60, 1210, 960, { px: 58, font: "dmSans", color: C.tinta }),
    logoCentrado(1360, 96),
  ],
});

const horizontalNegra = armar({
  id: "horizontal-negra",
  nombre: "Una horizontal a todo el ancho sobre negro, logo arriba y nombre en mayúsculas abajo",
  fondo: C.negro,
  tintaLogo: "BLANCA",
  bloques: [
    logoCentrado(420, 100),
    fotoH(1, 0, 600, STORY_W),
    texto("nombre", NOMBRE, 60, 1380, 960, { px: 46, font: "dmSans", color: C.claro, upper: true }),
  ],
});

const horizontalCrema = armar({
  id: "horizontal-crema",
  nombre: "Una horizontal sobre crema con el nombre en serif arriba",
  fondo: C.crema,
  tintaLogo: "NEGRA",
  bloques: [
    texto("nombre", NOMBRE, 60, 520, 960, { px: 74, font: "playfairDisplay", color: C.tinta }),
    filete("filete", 500, 650, 80, C.tinta),
    fotoH(1, 90, 700, 900),
    logoCentrado(1400, 90),
  ],
});

// ---------------------------------------------------------------------------
// Una vertical
// ---------------------------------------------------------------------------

const verticalBlanca = armar({
  id: "vertical-blanca",
  nombre: "Una vertical grande sobre blanco, nombre y logo debajo",
  fondo: C.blanco,
  tintaLogo: "NEGRA",
  bloques: [
    fotoV(1, 160, 250, 760),
    texto("nombre", NOMBRE, 60, 1420, 960, { px: 54, font: "dmSans", color: C.tinta }),
    logoCentrado(1530, 84),
  ],
});

const verticalNegra = armar({
  id: "vertical-negra",
  nombre: "Una vertical casi a todo el alto sobre negro, pie con nombre y logo",
  fondo: C.negro,
  tintaLogo: "BLANCA",
  bloques: [
    fotoV(1, 90, 150, 900),
    texto("nombre", NOMBRE, 90, 1548, 780, { px: 46, font: "dmSans", color: C.claro, align: "left", upper: true, h: 90 }),
    logo(900, 1540, 90),
  ],
});

const verticalGrafito = armar({
  id: "vertical-grafito",
  nombre: "Una vertical centrada sobre grafito con el nombre en serif arriba",
  fondo: C.grafito,
  tintaLogo: "BLANCA",
  bloques: [
    texto("nombre", NOMBRE, 60, 300, 960, { px: 68, font: "playfairDisplay", color: C.claro }),
    fotoV(1, 200, 430, 680),
    logoCentrado(1520, 84),
  ],
});

// ---------------------------------------------------------------------------
// Dos horizontales
// ---------------------------------------------------------------------------

const dosHorizontalesBlanca = armar({
  id: "dos-horizontales-blanca",
  nombre: "Dos horizontales apiladas sobre blanco, pie con nombre y logo",
  fondo: C.blanco,
  tintaLogo: "NEGRA",
  bloques: [
    fotoH(1, 90, 300, 900),
    fotoH(2, 90, 930, 900),
    texto("nombre", NOMBRE, 90, 1572, 780, { px: 44, font: "dmSans", color: C.tinta, align: "left", h: 80 }),
    logo(910, 1572, 80),
  ],
});

const dosHorizontalesNegra = armar({
  id: "dos-horizontales-negra",
  nombre: "Dos horizontales grandes sobre negro, nombre y logo arriba",
  fondo: C.negro,
  tintaLogo: "BLANCA",
  bloques: [
    texto("nombre", NOMBRE, 60, 268, 800, { px: 42, font: "dmSans", color: C.claro, align: "left", upper: true, h: 84 }),
    logo(940, 262, 80),
    fotoH(1, 60, 380, 960),
    fotoH(2, 60, 1040, 960),
  ],
});

const dosHorizontalesEscalonadas = armar({
  id: "dos-horizontales-escalonadas",
  nombre: "Dos horizontales escalonadas sobre crema, nombre en serif al pie",
  fondo: C.crema,
  tintaLogo: "NEGRA",
  bloques: [
    fotoH(1, 60, 330, 780),
    fotoH(2, 240, 880, 780),
    texto("nombre", NOMBRE, 60, 1450, 820, { px: 62, font: "playfairDisplay", color: C.tinta, align: "left", h: 100 }),
    logo(930, 1440, 90),
  ],
});

// ---------------------------------------------------------------------------
// Tres horizontales
// ---------------------------------------------------------------------------

const tresHorizontalesGrandeArriba = armar({
  id: "tres-horizontales-grande-arriba",
  nombre: "Una horizontal grande y dos chicas debajo, sobre blanco",
  fondo: C.blanco,
  tintaLogo: "NEGRA",
  bloques: [
    fotoH(1, 60, 290, 960),
    fotoH(2, 60, 960, 465),
    fotoH(3, 555, 960, 465),
    texto("nombre", NOMBRE, 60, 1340, 960, { px: 54, font: "dmSans", color: C.tinta }),
    logoCentrado(1470, 84),
  ],
});

const tresHorizontalesGrandeAbajo = armar({
  id: "tres-horizontales-grande-abajo",
  nombre: "Dos horizontales chicas arriba y una grande debajo, sobre crema",
  fondo: C.crema,
  tintaLogo: "NEGRA",
  bloques: [
    fotoH(1, 60, 300, 465),
    fotoH(2, 555, 300, 465),
    fotoH(3, 60, 640, 960),
    texto("nombre", NOMBRE, 60, 1350, 960, { px: 68, font: "playfairDisplay", color: C.tinta }),
    logoCentrado(1490, 84),
  ],
});

const tresHorizontalesColumna = armar({
  id: "tres-horizontales-columna",
  nombre: "Tres horizontales en columna sobre negro, logo y nombre al costado",
  fondo: C.negro,
  tintaLogo: "BLANCA",
  bloques: [
    fotoH(1, 60, 280, 660),
    fotoH(2, 60, 740, 660),
    fotoH(3, 60, 1200, 660),
    logo(760, 280, 100),
    texto("nombre", NOMBRE, 760, 1340, 270, { px: 44, font: "dmSans", color: C.claro, align: "left", valign: "bottom", lines: 4, lh: 1.15, h: 300 }),
  ],
});

// ---------------------------------------------------------------------------
// Cuatro horizontales
// ---------------------------------------------------------------------------

const cuatroHorizontalesGrilla = armar({
  id: "cuatro-horizontales-grilla",
  nombre: "Cuatro horizontales en grilla de dos por dos sobre blanco",
  fondo: C.blanco,
  tintaLogo: "NEGRA",
  bloques: [
    logoCentrado(460, 90),
    fotoH(1, 30, 630, 495),
    fotoH(2, 555, 630, 495),
    fotoH(3, 30, 990, 495),
    fotoH(4, 555, 990, 495),
    texto("nombre", NOMBRE, 60, 1380, 960, { px: 54, font: "dmSans", color: C.tinta }),
  ],
});

const cuatroHorizontalesTira = armar({
  id: "cuatro-horizontales-tira",
  nombre: "Una horizontal grande y una tira de tres chicas, sobre negro",
  fondo: C.negro,
  tintaLogo: "BLANCA",
  bloques: [
    fotoH(1, 60, 440, 960),
    fotoH(2, 60, 1110, 300),
    fotoH(3, 390, 1110, 300),
    fotoH(4, 720, 1110, 300),
    filete("filete", 60, 1370, 960, "#3a3a3a", 1),
    texto("nombre", NOMBRE, 60, 1400, 820, { px: 44, font: "dmSans", color: C.claro, align: "left", upper: true, h: 90 }),
    logo(940, 1396, 80),
  ],
});

const cuatroHorizontalesCrema = armar({
  id: "cuatro-horizontales-crema",
  nombre: "Cuatro horizontales en grilla con nombre en serif arriba, sobre crema",
  fondo: C.crema,
  tintaLogo: "NEGRA",
  bloques: [
    texto("nombre", NOMBRE, 60, 480, 960, { px: 68, font: "playfairDisplay", color: C.tinta }),
    fotoH(1, 60, 620, 465),
    fotoH(2, 555, 620, 465),
    fotoH(3, 60, 960, 465),
    fotoH(4, 555, 960, 465),
    logoCentrado(1340, 84),
  ],
});

// ---------------------------------------------------------------------------
// Mezclas (verticales y horizontales)
// ---------------------------------------------------------------------------

// Vertical a la izquierda tan alta como dos horizontales apiladas, con el mismo espacio (20 px)
// entre todas: ancho vertical + 20 + ancho horizontal = 1000, y 1,5·V = 2·(2/3)·H + 20.
const ANCHO_H_MEZCLA = 1480 / (17 / 6);
const ANCHO_V_MEZCLA = 1000 - ANCHO_H_MEZCLA;

const verticalYDosHorizontales = armar({
  id: "vertical-y-dos-horizontales",
  nombre: "Una vertical y dos horizontales a su lado, sobre blanco",
  fondo: C.blanco,
  tintaLogo: "NEGRA",
  bloques: [
    fotoV(1, 40, 460, ANCHO_V_MEZCLA),
    fotoH(2, 60 + ANCHO_V_MEZCLA, 460, ANCHO_H_MEZCLA),
    fotoH(3, 60 + ANCHO_V_MEZCLA, 480 + (ANCHO_H_MEZCLA * 2) / 3, ANCHO_H_MEZCLA),
    texto("nombre", NOMBRE, 60, 1250, 960, { px: 54, font: "dmSans", color: C.tinta }),
    logoCentrado(1380, 84),
  ],
});

const horizontalYVertical = armar({
  id: "horizontal-y-vertical",
  nombre: "Una horizontal grande arriba y una vertical debajo con el nombre al costado, sobre crema",
  fondo: C.crema,
  tintaLogo: "NEGRA",
  bloques: [
    fotoH(1, 60, 280, 960),
    fotoV(2, 60, 950, 440),
    logo(560, 950, 90),
    texto("nombre", NOMBRE, 560, 1300, 460, { px: 64, font: "playfairDisplay", color: C.tinta, align: "left", valign: "bottom", lines: 3, lh: 1.1, h: 310 }),
  ],
});

const dosVerticales = armar({
  id: "dos-verticales",
  nombre: "Dos verticales lado a lado sobre negro",
  fondo: C.negro,
  tintaLogo: "BLANCA",
  bloques: [
    logoCentrado(450, 90),
    fotoV(1, 40, 600, 485),
    fotoV(2, 555, 600, 485),
    texto("nombre", NOMBRE, 60, 1390, 960, { px: 46, font: "dmSans", color: C.claro, upper: true }),
  ],
});

const horizontalYDosVerticales = armar({
  id: "horizontal-y-dos-verticales",
  nombre: "Una horizontal arriba y dos verticales debajo, sobre blanco",
  fondo: C.blanco,
  tintaLogo: "NEGRA",
  bloques: [
    fotoH(1, 90, 270, 900),
    fotoV(2, 90, 900, 435),
    fotoV(3, 555, 900, 435),
    texto("nombre", NOMBRE, 90, 1582, 800, { px: 42, font: "dmSans", color: C.tinta, align: "left", h: 76 }),
    logo(920, 1582, 70),
  ],
});

// ---------------------------------------------------------------------------
// Dedicatorias (aniversarios y cumpleaños): una vertical, título y nombres
// ---------------------------------------------------------------------------

const dedicatoriaBlanca = armar({
  id: "dedicatoria-blanca",
  nombre: "Dedicatoria: vertical sobre blanco, título y nombres debajo",
  uso: "DEDICATORIA",
  fondo: C.blanco,
  tintaLogo: "NEGRA",
  bloques: [
    fotoV(1, 180, 250, 720),
    texto("titulo", TITULO, 60, 1365, 960, { px: 70, font: "dmSans", color: C.tinta }),
    texto("nombre", NOMBRE, 60, 1455, 960, { px: 42, font: "dmSans", color: C.gris }),
    logoCentrado(1560, 76),
  ],
});

const dedicatoriaNegra = armar({
  id: "dedicatoria-negra",
  nombre: "Dedicatoria: logo arriba, vertical sobre negro y título en serif",
  uso: "DEDICATORIA",
  fondo: C.negro,
  tintaLogo: "BLANCA",
  bloques: [
    logoCentrado(262, 84),
    fotoV(1, 190, 390, 700),
    texto("titulo", TITULO, 60, 1455, 960, { px: 78, font: "playfairDisplay", color: C.claro }),
    texto("nombre", NOMBRE, 60, 1560, 960, { px: 46, font: "playfairDisplay", color: C.gris }),
  ],
});

const dedicatoriaCrema = armar({
  id: "dedicatoria-crema",
  nombre: "Dedicatoria: título en serif arriba, vertical y nombres al pie, sobre crema",
  uso: "DEDICATORIA",
  fondo: C.crema,
  tintaLogo: "NEGRA",
  bloques: [
    texto("titulo", TITULO, 90, 262, 900, { px: 76, font: "playfairDisplay", color: C.tinta, align: "left", h: 100 }),
    fotoV(1, 90, 390, 760),
    logo(880, 1414, 110),
    texto("nombre", NOMBRE, 90, 1560, 900, { px: 48, font: "playfairDisplay", color: C.tinta, align: "left", h: 80 }),
  ],
});

/**
 * Orden pensado para que dos seguidas cambien de fondo y de forma. No se rota por orden: la
 * elige `elegirPlantilla` según las fotos que hay y la semilla.
 */
export const PLANTILLAS: PlantillaHistoria[] = [
  horizontalBlanca,
  dosHorizontalesNegra,
  tresHorizontalesGrandeAbajo,
  cuatroHorizontalesGrilla,
  verticalNegra,
  horizontalCrema,
  tresHorizontalesColumna,
  verticalYDosHorizontales,
  cuatroHorizontalesTira,
  verticalBlanca,
  dosHorizontalesEscalonadas,
  horizontalNegra,
  tresHorizontalesGrandeArriba,
  horizontalYVertical,
  cuatroHorizontalesCrema,
  verticalGrafito,
  dosHorizontalesBlanca,
  dosVerticales,
  horizontalYDosVerticales,
  dedicatoriaBlanca,
  dedicatoriaNegra,
  dedicatoriaCrema,
];

const DE_EVENTO = PLANTILLAS.filter((p) => p.uso === "EVENTO");
const DE_DEDICATORIA = PLANTILLAS.filter((p) => p.uso === "DEDICATORIA");

// ---------------------------------------------------------------------------
// Elección
// ---------------------------------------------------------------------------

/** Mezcla un entero (splitmix32): semillas seguidas no dan elecciones seguidas. */
function mezclar(semilla: number): number {
  let x = (Math.trunc(Number.isFinite(semilla) ? semilla : 0) | 0) + 0x9e3779b9;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return (x ^ (x >>> 16)) >>> 0;
}

/**
 * Qué foto va en cada hueco: para foto1…fotoN, el índice (en `aspectos`) de una foto de la
 * misma forma, tomando las primeras que sirven y sin repetir. `null` si no alcanzan.
 */
export function asignarFotos(plantilla: PlantillaHistoria, aspectos: Aspecto[]): number[] | null {
  const usadas = new Set<number>();
  const elegidas: number[] = [];
  for (const forma of plantilla.huecos) {
    const i = aspectos.findIndex((a, k) => a === forma && !usadas.has(k));
    if (i < 0) return null;
    usadas.add(i);
    elegidas.push(i);
  }
  return elegidas;
}

/**
 * Elige la plantilla de una historia del evento (nunca una de dedicatoria).
 *
 * - `aspectos`: la forma de cada foto disponible. Usa la mayor cantidad de fotos posible (hasta
 *   4): prueba primero plantillas de esa cantidad y, si ninguna se puede llenar con esas
 *   formas, de una menos. Qué foto va en cada hueco lo dice `asignarFotos`.
 * - Nunca repite ninguna de las dos últimas de la cuenta (`ultimasDeLaCuenta[0]` y `[1]`).
 * - Determinista: la misma entrada da siempre la misma plantilla.
 */
export function elegirPlantilla(input: {
  tipo: TipoEvento;
  aspectos: Aspecto[];
  ultimasDeLaCuenta: string[];
  semilla: number;
}): PlantillaHistoria {
  const recientes = new Set(input.ultimasDeLaCuenta.slice(0, 2));
  const libres = DE_EVENTO.filter((p) => !recientes.has(p.id));
  const sirveTipo = (p: PlantillaHistoria) => p.tipos === "TODOS" || p.tipos.includes(input.tipo);
  const r = mezclar(input.semilla);

  for (let n = Math.min(4, input.aspectos.length); n >= 1; n--) {
    const aptas = libres.filter((p) => p.fotos === n && sirveTipo(p) && asignarFotos(p, input.aspectos) !== null);
    if (aptas.length > 0) return aptas[r % aptas.length]!;
  }

  // Sin una que encaje (sólo pasa sin fotos): cualquiera libre de una foto.
  const resto = libres.filter((p) => p.fotos === 1);
  const lista = resto.length > 0 ? resto : DE_EVENTO;
  return lista[r % lista.length]!;
}

/** Plantilla de una dedicatoria (aniversario o cumpleaños). Determinista por semilla. */
export function elegirPlantillaDedicatoria(semilla: number): PlantillaHistoria {
  return DE_DEDICATORIA[mezclar(semilla) % DE_DEDICATORIA.length]!;
}

/** Referencia del logo de la cuenta en el color que pide la plantilla. */
export function refLogo(plantilla: PlantillaHistoria, cuenta: Cuenta): string {
  return plantilla.tintaLogo === "NEGRA" ? LOGO_REF_OSCURO[cuenta] : LOGO_REF[cuenta];
}
