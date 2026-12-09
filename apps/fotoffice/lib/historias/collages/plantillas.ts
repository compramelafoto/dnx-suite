import type { DesignBlock, DesignDocument, VariableContract } from "@repo/design-studio";
import type { Cuenta } from "../plan";
import type { TipoEvento } from "../tipo-evento";
import { LOGO_ASPECTO } from "./logos";
import { LOGO_REF, LOGO_REF_OSCURO } from "./recursos";
import { repartir, type FotoConCaras, type HuecoLleno, type Reparto } from "./encuadre";

export { LOGO_REF, LOGO_REF_OSCURO, leerRecursoHistoria } from "./recursos";
export { LOGO_ASPECTO } from "./logos";

/**
 * Plantillas de collage para las historias de eventos de DNX (@dnxestudio y @dnxfotografia).
 *
 * Estilo (spec 11.1, después de que Daniel rechazó las primeras 29): sobrio y editorial, como
 * un estudio de fotografía de alta gama. Las fotos son las protagonistas: van derechas, enteras
 * y con márgenes generosos sobre un fondo liso (blanco, negro, grafito o crema). Una sola
 * tipografía recta por pieza (Montserrat, Poppins u Outfit, sin cursiva), un logo chico y como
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
 * El logo (la firma «Dnx») es blanco o negro según el fondo (`tintaLogo`); quien dibuja usa
 * `refLogo`.
 *
 * Dos estilos (`estilo`):
 * - SOBRIO: lo de arriba. Para todo; las bodas y las dedicatorias, sólo éste.
 * - NEON: para fiestas de XV y sesiones de noche. Fondo liso casi negro y uno o dos colores de
 *   luz (rosa, violeta, cian o blanco cálido) en marcos y filetes finos que brillan como un tubo
 *   de neón. El brillo se arma con varios trazos superpuestos, cada vez más anchos y más
 *   transparentes (el renderizador no sabe difuminar), y siempre queda afuera de las fotos.
 *   Nada de confeti, degradados de fondo ni letras cursivas.
 *
 * Zona segura: Instagram tapa ~250 px arriba y abajo. Las fotos pueden pasar por debajo; el
 * texto y el logo, nunca (lo controla el test).
 */

export const STORY_W = 1080;
export const STORY_H = 1920;
export const SEGURA = 250;

export type Aspecto = "VERTICAL" | "HORIZONTAL";
export type Estilo = "SOBRIO" | "NEON";

export type PlantillaHistoria = {
  id: string;
  nombre: string;
  /** EVENTO: historias del evento. DEDICATORIA: aniversarios y cumpleaños. */
  uso: "EVENTO" | "DEDICATORIA";
  estilo: Estilo;
  fotos: 1 | 2 | 3 | 4 | 5;
  /** Forma del hueco de foto1…fotoN, en orden: cada uno recibe una foto de esa forma. */
  huecos: Aspecto[];
  /**
   * Collage lleno (spec 12): los huecos no tienen la proporción de la cámara; cada foto se
   * recorta cuidando las caras (ver ./encuadre.ts). Sólo están en `PLANTILLAS_LLENAS`.
   */
  lleno?: true;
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

/** Montserrat para mayúsculas, Poppins para los títulos grandes y Outfit para el resto. */
type Fuente = "montserrat" | "poppins" | "outfit";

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
  estilo?: Estilo;
  fondo: string;
  tintaLogo: PlantillaHistoria["tintaLogo"];
  bloques: DesignBlock[];
  lleno?: true;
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
  if (huecos.length < 1 || huecos.length > (d.lleno ? 5 : 4)) throw new Error(`Plantilla ${d.id}: ${huecos.length} fotos`);
  return {
    id: d.id,
    nombre: d.nombre,
    uso,
    estilo: d.estilo ?? "SOBRIO",
    fotos: huecos.length as PlantillaHistoria["fotos"],
    huecos,
    tipos: "TODOS",
    tintaLogo: d.tintaLogo,
    ...(d.lleno ? { lleno: true as const } : {}),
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
    texto("nombre", NOMBRE, 60, 1210, 960, { px: 58, font: "outfit", color: C.tinta }),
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
    texto("nombre", NOMBRE, 60, 1380, 960, { px: 46, font: "montserrat", color: C.claro, upper: true }),
  ],
});

const horizontalCrema = armar({
  id: "horizontal-crema",
  nombre: "Una horizontal sobre crema con el nombre en serif arriba",
  fondo: C.crema,
  tintaLogo: "NEGRA",
  bloques: [
    texto("nombre", NOMBRE, 60, 520, 960, { px: 74, font: "poppins", color: C.tinta }),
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
    texto("nombre", NOMBRE, 60, 1420, 960, { px: 54, font: "outfit", color: C.tinta }),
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
    texto("nombre", NOMBRE, 90, 1548, 780, { px: 46, font: "montserrat", color: C.claro, align: "left", upper: true, h: 90 }),
    logo(900, 1540, 90),
  ],
});

const verticalGrafito = armar({
  id: "vertical-grafito",
  nombre: "Una vertical centrada sobre grafito con el nombre en serif arriba",
  fondo: C.grafito,
  tintaLogo: "BLANCA",
  bloques: [
    texto("nombre", NOMBRE, 60, 300, 960, { px: 68, font: "poppins", color: C.claro }),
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
    texto("nombre", NOMBRE, 90, 1572, 780, { px: 44, font: "outfit", color: C.tinta, align: "left", h: 80 }),
    logo(910, 1572, 80),
  ],
});

const dosHorizontalesNegra = armar({
  id: "dos-horizontales-negra",
  nombre: "Dos horizontales grandes sobre negro, nombre y logo arriba",
  fondo: C.negro,
  tintaLogo: "BLANCA",
  bloques: [
    texto("nombre", NOMBRE, 60, 268, 800, { px: 42, font: "montserrat", color: C.claro, align: "left", upper: true, h: 84 }),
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
    texto("nombre", NOMBRE, 60, 1450, 820, { px: 62, font: "poppins", color: C.tinta, align: "left", h: 100 }),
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
    texto("nombre", NOMBRE, 60, 1340, 960, { px: 54, font: "outfit", color: C.tinta }),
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
    texto("nombre", NOMBRE, 60, 1350, 960, { px: 68, font: "poppins", color: C.tinta }),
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
    texto("nombre", NOMBRE, 760, 1340, 270, { px: 44, font: "outfit", color: C.claro, align: "left", valign: "bottom", lines: 4, lh: 1.15, h: 300 }),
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
    texto("nombre", NOMBRE, 60, 1380, 960, { px: 54, font: "outfit", color: C.tinta }),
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
    texto("nombre", NOMBRE, 60, 1400, 820, { px: 44, font: "montserrat", color: C.claro, align: "left", upper: true, h: 90 }),
    logo(940, 1396, 80),
  ],
});

const cuatroHorizontalesCrema = armar({
  id: "cuatro-horizontales-crema",
  nombre: "Cuatro horizontales en grilla con nombre en serif arriba, sobre crema",
  fondo: C.crema,
  tintaLogo: "NEGRA",
  bloques: [
    texto("nombre", NOMBRE, 60, 480, 960, { px: 68, font: "poppins", color: C.tinta }),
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
    texto("nombre", NOMBRE, 60, 1250, 960, { px: 54, font: "outfit", color: C.tinta }),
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
    texto("nombre", NOMBRE, 560, 1300, 460, { px: 64, font: "poppins", color: C.tinta, align: "left", valign: "bottom", lines: 3, lh: 1.1, h: 310 }),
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
    texto("nombre", NOMBRE, 60, 1390, 960, { px: 46, font: "montserrat", color: C.claro, upper: true }),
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
    texto("nombre", NOMBRE, 90, 1582, 800, { px: 42, font: "outfit", color: C.tinta, align: "left", h: 76 }),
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
    texto("titulo", TITULO, 60, 1365, 960, { px: 70, font: "outfit", color: C.tinta }),
    texto("nombre", NOMBRE, 60, 1455, 960, { px: 42, font: "outfit", color: C.gris }),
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
    texto("titulo", TITULO, 60, 1455, 960, { px: 78, font: "poppins", color: C.claro }),
    texto("nombre", NOMBRE, 60, 1560, 960, { px: 46, font: "poppins", color: C.gris }),
  ],
});

const dedicatoriaCrema = armar({
  id: "dedicatoria-crema",
  nombre: "Dedicatoria: título en serif arriba, vertical y nombres al pie, sobre crema",
  uso: "DEDICATORIA",
  fondo: C.crema,
  tintaLogo: "NEGRA",
  bloques: [
    texto("titulo", TITULO, 90, 262, 900, { px: 76, font: "poppins", color: C.tinta, align: "left", h: 100 }),
    fotoV(1, 90, 390, 760),
    logo(880, 1414, 110),
    texto("nombre", NOMBRE, 90, 1560, 900, { px: 48, font: "poppins", color: C.tinta, align: "left", h: 80 }),
  ],
});

// ---------------------------------------------------------------------------
// Neón (fiestas de XV y sesiones de noche)
// ---------------------------------------------------------------------------

/** Fondo de las piezas de neón: casi negro, liso. */
const NOCHE = "#0b0b0d";
/** Texto de las piezas de neón: blanco apenas cálido. */
const TEXTO_NOCHE = "#f4efe9";

/** Un color de neón: la luz (el tubo y su brillo) y el núcleo, casi blanco, del centro del tubo. */
type Neon = { luz: string; nucleo: string };
const NEON = {
  rosa: { luz: "#ff3d9a", nucleo: "#ffd0e6" },
  violeta: { luz: "#9b5cff", nucleo: "#e4d4ff" },
  cian: { luz: "#22d3ee", nucleo: "#d4f8ff" },
  calido: { luz: "#ffc98a", nucleo: "#fff4e4" },
} satisfies Record<string, Neon>;

/**
 * Capas de un tubo de neón, de afuera hacia adentro: el brillo es cada vez más angosto y más
 * opaco, y en el centro va el núcleo casi blanco. `ancho` es el grosor total que ocupa la luz.
 */
const CAPAS_NEON: { ancho: number; opacidad: number; nucleo?: boolean }[] = [
  { ancho: 26, opacidad: 0.08 },
  { ancho: 15, opacidad: 0.16 },
  { ancho: 8, opacidad: 0.35 },
  { ancho: 3.5, opacidad: 1 },
  { ancho: 1.4, opacidad: 0.9, nucleo: true },
];
/** Marco de neón alrededor de una caja (x, y, w, h), separado `aire` píxeles de ella. */
function marcoNeon(id: string, caja: { x: number; y: number; w: number; h: number }, n: Neon, aire = 28): DesignBlock[] {
  const x = caja.x - aire;
  const y = caja.y - aire;
  const w = caja.w + aire * 2;
  const h = caja.h + aire * 2;
  // El renderizador dibuja el borde hacia adentro de la caja: cada capa se agranda la mitad de su
  // grosor para que todas queden centradas sobre el mismo tubo (x, y, w, h).
  return CAPAS_NEON.map((c, i) => ({
    id: `${id}-${i}`,
    type: "rect" as const,
    x: x - c.ancho / 2,
    y: y - c.ancho / 2,
    width: w + c.ancho,
    height: h + c.ancho,
    strokeColor: c.nucleo ? n.nucleo : n.luz,
    strokeWidth: c.ancho,
    cornerRadius: 10 + c.ancho / 2,
    opacity: c.opacidad,
  }));
}

/** Filete de neón horizontal (o vertical) que arranca en (x, y) y mide `largo`, con puntas redondeadas. */
function lineaNeon(id: string, x: number, y: number, largo: number, n: Neon, vertical = false): DesignBlock[] {
  return CAPAS_NEON.map((c, i) => {
    const g = c.ancho;
    const geo = vertical
      ? { x: x - g / 2, y: y - g / 2, width: g, height: largo + g }
      : { x: x - g / 2, y: y - g / 2, width: largo + g, height: g };
    return {
      id: `${id}-${i}`,
      type: "rect" as const,
      ...geo,
      fillColor: c.nucleo ? n.nucleo : n.luz,
      cornerRadius: g / 2,
      opacity: c.opacidad,
    };
  });
}

const caja = (b: DesignBlock) => ({ x: b.x, y: b.y, w: b.width, h: b.height });

/** Caja que envuelve varias fotos. */
function envolver(...bs: DesignBlock[]) {
  const x0 = Math.min(...bs.map((b) => b.x));
  const y0 = Math.min(...bs.map((b) => b.y));
  const x1 = Math.max(...bs.map((b) => b.x + b.width));
  const y1 = Math.max(...bs.map((b) => b.y + b.height));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

const nombreNeon = (y: number, color = TEXTO_NOCHE, px = 46) =>
  texto("nombre", NOMBRE, 60, y, 960, { px, font: "montserrat", color, upper: true });

const neonMarcoRosa = (() => {
  const f1 = fotoH(1, 110, 620, 860);
  return armar({
    id: "neon-marco-rosa",
    nombre: "Neón: una horizontal con marco rosa",
    estilo: "NEON",
    fondo: NOCHE,
    tintaLogo: "BLANCA",
    bloques: [logoCentrado(400, 100), ...marcoNeon("marco", caja(f1), NEON.rosa), f1, nombreNeon(1290, NEON.rosa.nucleo)],
  });
})();

const neonMarcoVioleta = (() => {
  const f1 = fotoV(1, 200, 330, 680);
  return armar({
    id: "neon-marco-violeta",
    nombre: "Neón: una vertical con marco violeta",
    estilo: "NEON",
    fondo: NOCHE,
    tintaLogo: "BLANCA",
    bloques: [...marcoNeon("marco", caja(f1), NEON.violeta), f1, nombreNeon(1440, NEON.violeta.nucleo), logoCentrado(1540, 90)],
  });
})();

const neonDosHorizontalesCian = (() => {
  const f1 = fotoH(1, 130, 330, 820);
  const f2 = fotoH(2, 130, 940, 820);
  return armar({
    id: "neon-dos-horizontales-cian",
    nombre: "Neón: dos horizontales dentro de un marco cian",
    estilo: "NEON",
    fondo: NOCHE,
    tintaLogo: "BLANCA",
    bloques: [
      ...marcoNeon("marco", envolver(f1, f2), NEON.cian),
      f1,
      f2,
      texto("nombre", NOMBRE, 102, 1562, 780, { px: 42, font: "montserrat", color: TEXTO_NOCHE, align: "left", upper: true, h: 76 }),
      logo(898, 1562, 80),
    ],
  });
})();

const neonTresHorizontales = (() => {
  const f1 = fotoH(1, 120, 400, 840);
  const f2 = fotoH(2, 120, 1000, 410);
  const f3 = fotoH(3, 550, 1000, 410);
  return armar({
    id: "neon-tres-horizontales",
    nombre: "Neón: una horizontal grande y dos chicas en un marco rosa, filete violeta",
    estilo: "NEON",
    fondo: NOCHE,
    tintaLogo: "BLANCA",
    bloques: [
      logoCentrado(270, 90),
      ...marcoNeon("marco", envolver(f1, f2, f3), NEON.rosa, 30),
      f1,
      f2,
      f3,
      ...lineaNeon("filete", 440, 1380, 200, NEON.violeta),
      nombreNeon(1420),
    ],
  });
})();

const neonCuatroGrilla = (() => {
  const fotos = [fotoH(1, 40, 620, 480), fotoH(2, 560, 620, 480), fotoH(3, 40, 970, 480), fotoH(4, 560, 970, 480)];
  return armar({
    id: "neon-cuatro-grilla",
    nombre: "Neón: cuatro horizontales entre un filete violeta y uno rosa",
    estilo: "NEON",
    fondo: NOCHE,
    tintaLogo: "BLANCA",
    bloques: [
      logoCentrado(330, 100),
      ...lineaNeon("arriba", 40, 568, 1000, NEON.violeta),
      ...fotos,
      ...lineaNeon("abajo", 40, 1342, 1000, NEON.rosa),
      nombreNeon(1410),
    ],
  });
})();

// Vertical + dos horizontales con 20 px entre todas y 80 de margen: V + H = 900, 1,5·V = 4/3·H + 20.
const H_MEZCLA_NEON = 1330 / (17 / 6);
const V_MEZCLA_NEON = 900 - H_MEZCLA_NEON;

const neonVerticalDosHorizontales = (() => {
  const f1 = fotoV(1, 80, 560, V_MEZCLA_NEON);
  const f2 = fotoH(2, 100 + V_MEZCLA_NEON, 560, H_MEZCLA_NEON);
  const f3 = fotoH(3, 100 + V_MEZCLA_NEON, 580 + (H_MEZCLA_NEON * 2) / 3, H_MEZCLA_NEON);
  return armar({
    id: "neon-vertical-dos-horizontales",
    nombre: "Neón: una vertical y dos horizontales en un marco cian",
    estilo: "NEON",
    fondo: NOCHE,
    tintaLogo: "BLANCA",
    bloques: [logoCentrado(330, 100), ...marcoNeon("marco", envolver(f1, f2, f3), NEON.cian), f1, f2, f3, nombreNeon(1330, NEON.cian.nucleo)],
  });
})();

const neonHorizontalLineas = (() => {
  const f1 = fotoH(1, 0, 600, STORY_W);
  return armar({
    id: "neon-horizontal-lineas",
    nombre: "Neón: una horizontal a todo el ancho entre dos filetes rosas",
    estilo: "NEON",
    fondo: NOCHE,
    tintaLogo: "BLANCA",
    bloques: [
      logoCentrado(420, 100),
      ...lineaNeon("arriba", 240, 556, 600, NEON.rosa),
      f1,
      ...lineaNeon("abajo", 240, 1364, 600, NEON.rosa),
      nombreNeon(1410),
    ],
  });
})();

const neonDosVerticales = (() => {
  const f1 = fotoV(1, 90, 520, 400);
  const f2 = fotoV(2, 590, 520, 400);
  return armar({
    id: "neon-dos-verticales",
    nombre: "Neón: dos verticales, una con marco rosa y otra violeta",
    estilo: "NEON",
    fondo: NOCHE,
    tintaLogo: "BLANCA",
    bloques: [
      logoCentrado(330, 100),
      ...marcoNeon("marco1", caja(f1), NEON.rosa, 24),
      ...marcoNeon("marco2", caja(f2), NEON.violeta, 24),
      f1,
      f2,
      nombreNeon(1230),
    ],
  });
})();

const neonCuatroTira = (() => {
  const f1 = fotoH(1, 100, 420, 880);
  const ancho = (880 - 40) / 3;
  const chicas = [0, 1, 2].map((k) => fotoH(k + 2, 100 + k * (ancho + 20), 1030, ancho));
  return armar({
    id: "neon-cuatro-tira",
    nombre: "Neón: una horizontal grande y tres chicas en un marco blanco cálido",
    estilo: "NEON",
    fondo: NOCHE,
    tintaLogo: "BLANCA",
    bloques: [logoCentrado(290, 90), ...marcoNeon("marco", envolver(f1, ...chicas), NEON.calido), f1, ...chicas, nombreNeon(1350)],
  });
})();

const neonVerticalLineas = (() => {
  const f1 = fotoV(1, 180, 300, 720);
  return armar({
    id: "neon-vertical-lineas",
    nombre: "Neón: una vertical entre dos filetes cian",
    estilo: "NEON",
    fondo: NOCHE,
    tintaLogo: "BLANCA",
    bloques: [
      ...lineaNeon("izquierda", 124, 300, 1080, NEON.cian, true),
      ...lineaNeon("derecha", 956, 300, 1080, NEON.cian, true),
      f1,
      nombreNeon(1450),
      logoCentrado(1550, 90),
    ],
  });
})();

/**
 * Orden pensado para que dos seguidas cambien de fondo y de forma. No se rota por orden: la
 * elige `elegirPlantilla` según las fotos que hay y la semilla.
 */

// ---------------------------------------------------------------------------
// Llenas (spec 12): las fotos ocupan casi toda la historia
// ---------------------------------------------------------------------------

/** Borde, separación entre fotos y área de fotos de las llenas. */
const LLENO = { borde: 30, separacion: 14, fotosHasta: 1550 } as const;
/** Lo que tapa Instagram arriba (foto de perfil y nombre): ahí no puede quedar una cara. */
export const TAPADO_ARRIBA = 200;

/** Diseños de huecos en fracciones del área de fotos: [x, y, ancho, alto]. */
const DISENOS_LLENOS: Record<string, { nombre: string; huecos: [number, number, number, number][] }> = {
  "dos-apiladas": { nombre: "Dos fotos apiladas, la de arriba más grande", huecos: [[0, 0, 1, 0.56], [0, 0.56, 1, 0.44]] },
  "tres-arriba-grande": {
    nombre: "Una grande arriba y dos abajo",
    huecos: [[0, 0, 1, 0.56], [0, 0.56, 0.5, 0.44], [0.5, 0.56, 0.5, 0.44]],
  },
  "tres-columna": {
    nombre: "Una alta a la izquierda y dos apiladas a la derecha",
    huecos: [[0, 0, 0.56, 1], [0.56, 0, 0.44, 0.5], [0.56, 0.5, 0.44, 0.5]],
  },
  "tres-filas": { nombre: "Tres franjas a todo el ancho", huecos: [[0, 0, 1, 0.34], [0, 0.34, 1, 0.33], [0, 0.67, 1, 0.33]] },
  "cuatro-grilla": {
    nombre: "Cuatro en grilla de dos por dos",
    huecos: [[0, 0, 0.5, 0.5], [0.5, 0, 0.5, 0.5], [0, 0.5, 0.5, 0.5], [0.5, 0.5, 0.5, 0.5]],
  },
  "cuatro-grande-arriba": {
    nombre: "Una grande arriba y tres abajo",
    huecos: [[0, 0, 1, 0.55], [0, 0.55, 0.34, 0.45], [0.34, 0.55, 0.33, 0.45], [0.67, 0.55, 0.33, 0.45]],
  },
  "cinco-mosaico": {
    nombre: "Mosaico de cinco: dos a la izquierda y tres a la derecha",
    huecos: [[0, 0, 0.58, 0.6], [0, 0.6, 0.58, 0.4], [0.58, 0, 0.42, 0.34], [0.58, 0.34, 0.42, 0.33], [0.58, 0.67, 0.42, 0.33]],
  },
};

function huecosLlenos(disenio: [number, number, number, number][]): DesignBlock[] {
  const { borde: m, separacion: g, fotosHasta } = LLENO;
  const aw = STORY_W - 2 * m;
  const ah = fotosHasta - m;
  return disenio.map(([x, y, w, h], i) => {
    // Media separación en cada borde interno.
    const x0 = m + x * aw + (x > 0 ? g / 2 : 0);
    const y0 = m + y * ah + (y > 0 ? g / 2 : 0);
    const x1 = m + (x + w) * aw - (x + w < 0.999 ? g / 2 : 0);
    const y1 = m + (y + h) * ah - (y + h < 0.999 ? g / 2 : 0);
    return hueco(i + 1, Math.round(x0), Math.round(y0), Math.round(x1 - x0), Math.round(y1 - y0));
  });
}

type FondoLleno = { sufijo: string; fondo: string; tinta: string; tintaLogo: PlantillaHistoria["tintaLogo"]; font: Fuente; upper?: true };
const FONDOS_LLENOS: FondoLleno[] = [
  { sufijo: "blanca", fondo: C.blanco, tinta: C.tinta, tintaLogo: "NEGRA", font: "outfit" },
  { sufijo: "negra", fondo: C.negro, tinta: C.claro, tintaLogo: "BLANCA", font: "montserrat", upper: true },
  { sufijo: "crema", fondo: C.crema, tinta: C.tinta, tintaLogo: "NEGRA", font: "poppins" },
  { sufijo: "grafito", fondo: C.grafito, tinta: C.claro, tintaLogo: "BLANCA", font: "outfit" },
];

/** Nombre a la izquierda y logo a la derecha, en la franja de abajo (dentro de la zona segura). */
function pieLleno(f: FondoLleno): DesignBlock[] {
  const y = LLENO.fotosHasta + 22;
  const anchoLogo = 104;
  return [
    texto("nombre", NOMBRE, LLENO.borde, y, STORY_W - 2 * LLENO.borde - anchoLogo - 30, {
      px: f.upper ? 44 : 54,
      font: f.font,
      color: f.tinta,
      align: "left",
      upper: f.upper,
      h: 80,
    }),
    logo(STORY_W - LLENO.borde - anchoLogo, y + 40 - Math.round(anchoLogo / LOGO_ASPECTO / 2), anchoLogo),
  ];
}

/**
 * Las llenas: cada diseño con dos fondos (uno claro y uno oscuro, alternando entre los cuatro),
 * así hay variedad sin repetir siempre el mismo color.
 */
export const PLANTILLAS_LLENAS: PlantillaHistoria[] = Object.entries(DISENOS_LLENOS).flatMap(([id, d], k) =>
  [FONDOS_LLENOS[(k * 2) % 4]!, FONDOS_LLENOS[(k * 2 + 1) % 4]!].map((f) =>
    armar({
      id: `lleno-${id}-${f.sufijo}`,
      nombre: `${d.nombre}, a pantalla llena sobre ${f.sufijo}`,
      fondo: f.fondo,
      tintaLogo: f.tintaLogo,
      lleno: true,
      bloques: [...huecosLlenos(d.huecos), ...pieLleno(f)],
    }),
  ),
);

/** Los huecos de una llena, con cuánto de cada uno tapa Instagram arriba. */
export function huecosParaEncuadre(p: PlantillaHistoria): HuecoLleno[] {
  const bloques = p.document.sides.flatMap((s) => s.blocks);
  return Array.from({ length: p.fotos }, (_, i) => {
    const b = bloques.find((x) => x.type === "image" && x.variableKey === `foto${i + 1}`)!;
    return { ancho: b.width, alto: b.height, tapadoArriba: Math.max(0, TAPADO_ARRIBA - b.y) };
  });
}

/** El diseño de una llena, sin el color: `lleno-tres-filas-crema` → `tres-filas`. */
export function disenioDeLlena(id: string): string | null {
  const m = /^lleno-(.+)-(blanca|negra|crema|grafito)$/.exec(id);
  return m ? m[1]! : null;
}

/** Un reparto se acepta si ningún hueco queda flojo (cara diminuta, mala composición, mucho recorte). */
const HUECO_MINIMO = -0.1;
/** Entre las de la misma cantidad de fotos, sólo compiten las que no están muy por debajo de la mejor. */
const TOLERANCIA = 0.15;

/**
 * Elige la llena y el reparto de fotos (spec 12):
 * - Descarta las de los dos últimos diseños de la cuenta (sin importar el color), salvo que no
 *   quede otra.
 * - De las que se pueden armar sin cortar caras y sin ningún hueco flojo, prefiere las de más
 *   fotos (un collage más rico); entre esas, varía según la semilla dentro de las que están
 *   cerca de la mejor.
 * `null` si ninguna se puede armar así.
 */
export function elegirLlena(input: {
  fotos: FotoConCaras[];
  ultimasDeLaCuenta: string[];
  semilla: number;
}): { plantilla: PlantillaHistoria; reparto: Reparto } | null {
  const recientes = new Set(
    input.ultimasDeLaCuenta
      .slice(0, 2)
      .map(disenioDeLlena)
      .filter((d): d is string => d !== null),
  );
  const r = mezclar(input.semilla);
  const posibles = PLANTILLAS_LLENAS.filter((p) => p.fotos <= input.fotos.length);
  const elegir = (lista: PlantillaHistoria[]) => {
    const aptas = lista.flatMap((p) => {
      const reparto = repartir(input.fotos, huecosParaEncuadre(p));
      if (!reparto || Math.min(...reparto.valores) < HUECO_MINIMO) return [];
      return [{ plantilla: p, reparto, media: reparto.puntaje / p.fotos }];
    });
    if (aptas.length === 0) return null;
    const masFotos = Math.max(...aptas.map((a) => a.plantilla.fotos));
    const deEsas = aptas.filter((a) => a.plantilla.fotos === masFotos);
    const tope = Math.max(...deEsas.map((a) => a.media));
    const cerca = deEsas.filter((a) => a.media >= tope - TOLERANCIA);
    const a = cerca[r % cerca.length]!;
    return { plantilla: a.plantilla, reparto: a.reparto };
  };
  return elegir(posibles.filter((p) => !recientes.has(disenioDeLlena(p.id)!))) ?? elegir(posibles);
}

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
  neonMarcoRosa,
  neonDosHorizontalesCian,
  neonTresHorizontales,
  neonCuatroGrilla,
  neonMarcoVioleta,
  neonVerticalDosHorizontales,
  neonHorizontalLineas,
  neonDosVerticales,
  neonCuatroTira,
  neonVerticalLineas,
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

/** Estilos que puede llevar una historia, en orden de preferencia. */
function estilosPara(tipo: TipoEvento, nocturna: boolean, ultimo: Estilo | undefined, r: number): Estilo[] {
  if (tipo === "XV") {
    // Fiesta de XV: mitad y mitad, alternando con la última historia de la cuenta.
    const primero: Estilo = ultimo ? (ultimo === "NEON" ? "SOBRIO" : "NEON") : (r >>> 11) & 1 ? "NEON" : "SOBRIO";
    return primero === "NEON" ? ["NEON", "SOBRIO"] : ["SOBRIO", "NEON"];
  }
  if (tipo === "SESION" && nocturna) return ["NEON", "SOBRIO"];
  // Bodas (a Daniel le gustan sobrias) y todo lo demás.
  return ["SOBRIO"];
}

/**
 * Elige la plantilla de una historia del evento (nunca una de dedicatoria).
 *
 * - Estilo: BODA y los demás tipos, sólo SOBRIO. XV, SOBRIO o NEON alternando con la última de
 *   la cuenta (sin una anterior conocida, la semilla decide). SESION, NEON si es de noche
 *   (`nocturna`, ver `esNocturna` en ../nocturna.ts) y si no SOBRIO. Si el estilo preferido no
 *   tiene ninguna que se pueda llenar, prueba el otro permitido.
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
  /** Fotos de noche: decide el estilo de las sesiones. Sin dato, de día. */
  nocturna?: boolean;
}): PlantillaHistoria {
  const recientes = new Set(input.ultimasDeLaCuenta.slice(0, 2));
  const libres = DE_EVENTO.filter((p) => !recientes.has(p.id));
  const sirveTipo = (p: PlantillaHistoria) => p.tipos === "TODOS" || p.tipos.includes(input.tipo);
  const r = mezclar(input.semilla);
  const ultimo = DE_EVENTO.find((p) => p.id === input.ultimasDeLaCuenta[0])?.estilo;

  for (const estilo of estilosPara(input.tipo, input.nocturna === true, ultimo, r)) {
    for (let n = Math.min(4, input.aspectos.length); n >= 1; n--) {
      const aptas = libres.filter(
        (p) => p.estilo === estilo && p.fotos === n && sirveTipo(p) && asignarFotos(p, input.aspectos) !== null,
      );
      if (aptas.length > 0) return aptas[r % aptas.length]!;
    }
  }

  // Sin una que encaje (sólo pasa sin fotos): cualquiera sobria libre de una foto.
  const resto = libres.filter((p) => p.estilo === "SOBRIO" && p.fotos === 1);
  const lista = resto.length > 0 ? resto : DE_EVENTO.filter((p) => p.estilo === "SOBRIO");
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
