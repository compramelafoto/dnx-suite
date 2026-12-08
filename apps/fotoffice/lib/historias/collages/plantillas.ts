import type { DesignBlock, DesignDocument, VariableContract } from "@repo/design-studio";
import type { TipoEvento } from "../tipo-evento";
import { LOGO_ASPECTO } from "./logos";
import { refBrillo, refLineal, refLiso } from "./recursos";

export { LOGO_REF, leerRecursoHistoria } from "./recursos";

/**
 * Plantillas de collage para las historias de eventos de DNX (@dnxestudio y @dnxfotografia).
 *
 * Estilo pedido por Daniel: LLAMATIVO. Fondos de color y degradados, marcos, polaroids, fotos
 * inclinadas, tiras de película, letras grandes, bandas y formas superpuestas. Elegantes para
 * bodas y XV (oro, vino, rosa, negro editorial) y con neón para los cumpleaños. Nada de
 * naranja, nada de botones redondeados, nada sobrio tipo CompraMeLaFoto.
 *
 * Todo lo que se dibuja es lo que el renderizador del Designer sabe hacer (ver
 * packages/design-studio/src/render/pdf.ts): rectángulos lisos con borde y giro, líneas, texto
 * girado e imágenes con recorte rectangular, circular u ovalado. Los degradados, halos y
 * círculos de color son imágenes que genera `leerRecursoHistoria` (ver recursos.ts).
 *
 * Variables de cada plantilla: `foto1`…`fotoN`, `frase` (≤ 40 letras), `nombre` (puede venir
 * vacío: la pieza tiene que quedar bien sin él) y `logo` (una de `LOGO_REF`). El logo es
 * blanco: siempre se apoya sobre algo oscuro.
 *
 * Zona segura: Instagram tapa ~250 px arriba y abajo. Las fotos pueden pasar por debajo; el
 * texto y el logo, nunca (lo controla el test).
 */

export const STORY_W = 1080;
export const STORY_H = 1920;
export const SEGURA = 250;

type Aspecto = "VERTICAL" | "HORIZONTAL";

export type PlantillaHistoria = {
  id: string;
  nombre: string;
  fotos: 1 | 2 | 3 | 4 | 5;
  /** Formas de foto que admite: la foto 1…N que reciba tiene que ser de una de estas. */
  aspectos: Aspecto[];
  tipos: TipoEvento[] | "TODOS";
  document: DesignDocument;
  contract: VariableContract;
};

// ---------------------------------------------------------------------------
// Paleta (sin naranja)
// ---------------------------------------------------------------------------

const C = {
  oro: "#e2c27b",
  oroOscuro: "#a8833a",
  champagne: "#f3e6c8",
  vino: "#5b1530",
  vinoOscuro: "#22050f",
  bordo: "#7a1238",
  blush: "#f6d9dc",
  rosa: "#e8a3b5",
  negro: "#0c0c0c",
  carbon: "#1b1b1d",
  crema: "#f4ede1",
  blanco: "#ffffff",
  esmeralda: "#0f4a3a",
  esmeraldaOscuro: "#04201a",
  noche: "#13224a",
  nocheOscuro: "#050a1c",
  plata: "#d9dee8",
  violeta: "#5b2bb5",
  violetaOscuro: "#16063a",
  fucsia: "#e0177a",
  magenta: "#ff2bd6",
  cian: "#22e7ff",
  lima: "#c8ff3a",
  rojo: "#b3122e",
  rojoOscuro: "#3d040e",
  lila: "#c9b3f5",
} as const;

const FIESTA: TipoEvento[] = ["XV", "CUMPLE", "EMPRESA", "OTRO"];
const ROMANTICO: TipoEvento[] = ["BODA", "XV", "BAUTISMO", "SESION"];
const V: Aspecto[] = ["VERTICAL"];
const H: Aspecto[] = ["HORIZONTAL"];
const VH: Aspecto[] = ["VERTICAL", "HORIZONTAL"];

// ---------------------------------------------------------------------------
// Piezas sueltas
// ---------------------------------------------------------------------------

type Fuente = "dmSans" | "playfairDisplay" | "cinzel" | "greatVibes" | "barlowCondensed" | "merriweather" | "inter";

type OpcionesTexto = {
  /** Alto visual de la letra en píxeles de la historia (el Designer lo pide en puntos). */
  px: number;
  font: Fuente;
  color: string;
  lines?: number;
  bold?: boolean;
  italic?: boolean;
  align?: "left" | "center" | "right";
  valign?: "top" | "middle" | "bottom";
  upper?: boolean;
  lh?: number;
  rot?: number;
  op?: number;
  /** Alto de la caja; sin él, el que piden los renglones. */
  h?: number;
};

function texto(id: string, content: string, x: number, y: number, w: number, o: OpcionesTexto): DesignBlock {
  const lh = o.lh ?? 1.1;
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
    fontWeight: o.bold ? "bold" : "normal",
    fontStyle: o.italic ? "italic" : "normal",
    color: o.color,
    align: o.align ?? "center",
    verticalAlign: o.valign ?? "middle",
    ...(o.upper ? { textTransform: "uppercase" as const } : {}),
    content,
    maxLines: lines,
    lineHeight: lh,
    ...(o.rot ? { rotation: o.rot } : {}),
    ...(o.op !== undefined ? { opacity: o.op } : {}),
  };
}

/** El mismo texto, oscuro y corrido unos píxeles: hace de sombra para leerse sobre cualquier cosa. */
function conSombra(b: DesignBlock, color = "#000000", d = 5, op = 0.55): DesignBlock[] {
  if (b.type !== "text") return [b];
  return [{ ...b, id: `${b.id}-sombra`, color, x: b.x + d, y: b.y + d, opacity: op }, b];
}

function rect(
  id: string,
  x: number,
  y: number,
  w: number,
  h: number,
  o: { fill?: string; stroke?: string; sw?: number; r?: number; rot?: number; op?: number },
): DesignBlock {
  return {
    id,
    type: "rect",
    x,
    y,
    width: w,
    height: h,
    ...(o.fill ? { fillColor: o.fill } : {}),
    ...(o.stroke ? { strokeColor: o.stroke, strokeWidth: o.sw ?? 4 } : {}),
    ...(o.r ? { cornerRadius: o.r } : {}),
    ...(o.rot ? { rotation: o.rot } : {}),
    ...(o.op !== undefined ? { opacity: o.op } : {}),
  };
}

function pintura(id: string, ref: string, x: number, y: number, w: number, h: number, o: { rot?: number; op?: number; mask?: "circle" | "ellipse" } = {}): DesignBlock {
  return {
    id,
    type: "image",
    x,
    y,
    width: w,
    height: h,
    resourceRef: ref,
    fit: "cover",
    ...(o.mask ? { mask: o.mask } : {}),
    ...(o.rot ? { rotation: o.rot } : {}),
    ...(o.op !== undefined ? { opacity: o.op } : {}),
  };
}

/** Degradado de arriba hacia abajo en una caja. */
function degradado(id: string, x: number, y: number, w: number, h: number, colores: string[], o: { rot?: number; op?: number } = {}): DesignBlock {
  return pintura(id, refLineal(w, h, ...colores), x, y, w, h, o);
}

/** Fondo de toda la historia. */
function fondo(...colores: string[]): DesignBlock {
  return degradado("fondo", 0, 0, STORY_W, STORY_H, colores);
}

/** Halo de luz redondo. */
function halo(id: string, cx: number, cy: number, d: number, color: string): DesignBlock {
  return pintura(id, refBrillo(d, d, color), cx - d / 2, cy - d / 2, d, d);
}

/** Círculo u óvalo de color liso. */
function ovalo(id: string, x: number, y: number, w: number, h: number, color: string, o: { rot?: number; op?: number } = {}): DesignBlock {
  return pintura(id, refLiso(color), x, y, w, h, { ...o, mask: w === h ? "circle" : "ellipse" });
}

function foto(
  n: number,
  x: number,
  y: number,
  w: number,
  h: number,
  o: { rot?: number; mask?: "circle" | "ellipse"; r?: number } = {},
): DesignBlock {
  return {
    id: `f${n}`,
    type: "image",
    x,
    y,
    width: w,
    height: h,
    variableKey: `foto${n}`,
    fit: "cover",
    ...(o.mask ? { mask: o.mask } : {}),
    ...(o.r ? { cornerRadius: o.r } : {}),
    ...(o.rot ? { rotation: o.rot } : {}),
  };
}

/** El logo blanco de la cuenta, de `ancho` píxeles. */
function logo(x: number, y: number, ancho: number, rot = 0): DesignBlock {
  return {
    id: "logo",
    type: "image",
    x,
    y,
    width: ancho,
    height: Math.round(ancho / LOGO_ASPECTO),
    variableKey: "logo",
    fit: "contain",
    ...(rot ? { rotation: rot } : {}),
  };
}

/** Sello: disco de color con aro y el logo adentro. Centro (cx, cy), diámetro d. */
function sello(cx: number, cy: number, d: number, disco: string, aro?: string): DesignBlock[] {
  const anchoLogo = Math.round(d * 0.6);
  const altoLogo = Math.round(anchoLogo / LOGO_ASPECTO);
  const piezas: DesignBlock[] = [];
  if (aro) piezas.push(ovalo("sello-aro", cx - d / 2 - 8, cy - d / 2 - 8, d + 16, d + 16, aro));
  piezas.push(ovalo("sello", cx - d / 2, cy - d / 2, d, d, disco));
  piezas.push(logo(Math.round(cx - anchoLogo / 2), Math.round(cy - altoLogo / 2), anchoLogo));
  return piezas;
}

/**
 * Gira un grupo de bloques como si fueran una sola pieza: cada uno se mueve alrededor de
 * (cx, cy) y suma el giro. El renderizador gira cada bloque alrededor de su propio centro, así
 * que sin esto el marco y la foto de una polaroid se separarían.
 */
function girar(bloques: DesignBlock[], cx: number, cy: number, grados: number): DesignBlock[] {
  const rad = (grados * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sen = Math.sin(rad);
  return bloques.map((b) => {
    const bx = b.x + b.width / 2 - cx;
    const by = b.y + b.height / 2 - cy;
    const nx = cx + bx * cos - by * sen;
    const ny = cy + bx * sen + by * cos;
    return {
      ...b,
      x: Math.round((nx - b.width / 2) * 10) / 10,
      y: Math.round((ny - b.height / 2) * 10) / 10,
      rotation: (b.rotation ?? 0) + grados,
    };
  });
}

/**
 * Polaroid: marco blanco con la foto cuadrada arriba y un pie más ancho abajo. `pie` es lo que
 * va escrito en el pie (en general el nombre). Se gira entera.
 */
function polaroid(
  n: number,
  x: number,
  y: number,
  lado: number,
  rot: number,
  o: { pie?: DesignBlock; marco?: string; sombra?: boolean } = {},
): DesignBlock[] {
  const borde = Math.round(lado * 0.06);
  const pieAlto = Math.round(lado * 0.24);
  const w = lado + borde * 2;
  const h = lado + borde + pieAlto;
  const piezas: DesignBlock[] = [];
  if (o.sombra !== false) piezas.push(rect(`sombra${n}`, x + 14, y + 18, w, h, { fill: "#000000", op: 0.35 }));
  piezas.push(rect(`marco${n}`, x, y, w, h, { fill: o.marco ?? C.blanco }));
  piezas.push(foto(n, x + borde, y + borde, lado, lado));
  if (o.pie) piezas.push({ ...o.pie, x: x + borde, y: y + borde + lado + 4, width: lado, height: pieAlto - 8 });
  return girar(piezas, x + w / 2, y + h / 2, rot);
}

/** Foto con borde blanco (o del color dado) y sombra, girada. */
function enmarcada(n: number, x: number, y: number, w: number, h: number, rot: number, o: { borde?: number; color?: string; sombra?: boolean } = {}): DesignBlock[] {
  const b = o.borde ?? 16;
  const piezas: DesignBlock[] = [];
  if (o.sombra !== false) piezas.push(rect(`sombra${n}`, x - b + 14, y - b + 18, w + b * 2, h + b * 2, { fill: "#000000", op: 0.35 }));
  piezas.push(rect(`marco${n}`, x - b, y - b, w + b * 2, h + b * 2, { fill: o.color ?? C.blanco }));
  piezas.push(foto(n, x, y, w, h));
  return girar(piezas, x + w / 2, y + h / 2, rot);
}

/**
 * Tira de película: banda oscura con perforaciones y los cuadros (fotos) uno al lado del otro
 * (horizontal) o uno debajo del otro (vertical). Devuelve la tira ya girada.
 */
function tira(
  fotos: number[],
  x: number,
  y: number,
  w: number,
  h: number,
  o: { vertical?: boolean; rot?: number; color?: string; agujero?: string; id?: string } = {},
): DesignBlock[] {
  const id = o.id ?? "tira";
  const piezas: DesignBlock[] = [rect(id, x, y, w, h, { fill: o.color ?? "#141414" })];
  const margen = 64; // franja de perforaciones
  const agujero = o.agujero ?? "#efe9dc";
  const paso = 58;
  if (o.vertical) {
    for (let yy = y + 20; yy + 34 <= y + h - 10; yy += paso) {
      piezas.push(rect(`${id}-pi-${yy}`, x + 18, yy, 28, 36, { fill: agujero, r: 5 }));
      piezas.push(rect(`${id}-pd-${yy}`, x + w - 46, yy, 28, 36, { fill: agujero, r: 5 }));
    }
    const gap = 26;
    const altoCuadro = (h - 2 * 30 - gap * (fotos.length - 1)) / fotos.length;
    fotos.forEach((n, i) => piezas.push(foto(n, x + margen, Math.round(y + 30 + i * (altoCuadro + gap)), w - margen * 2, Math.round(altoCuadro))));
  } else {
    for (let xx = x + 20; xx + 34 <= x + w - 10; xx += paso) {
      piezas.push(rect(`${id}-pa-${xx}`, xx, y + 18, 36, 28, { fill: agujero, r: 5 }));
      piezas.push(rect(`${id}-pb-${xx}`, xx, y + h - 46, 36, 28, { fill: agujero, r: 5 }));
    }
    const gap = 26;
    const anchoCuadro = (w - 2 * 30 - gap * (fotos.length - 1)) / fotos.length;
    fotos.forEach((n, i) => piezas.push(foto(n, Math.round(x + 30 + i * (anchoCuadro + gap)), y + margen, Math.round(anchoCuadro), h - margen * 2)));
  }
  return o.rot ? girar(piezas, x + w / 2, y + h / 2, o.rot) : piezas;
}

// ---------------------------------------------------------------------------
// Contrato y armado
// ---------------------------------------------------------------------------

function contrato(fotos: number): VariableContract {
  return {
    variables: [
      { key: "frase", type: "text", label: "Frase", required: true, sampleValue: "Una noche para recordar", maxLength: 40 },
      { key: "nombre", type: "text", label: "Nombre (puede ir vacío)", required: false, sampleValue: "Sofía y Franco", maxLength: 40 },
      { key: "logo", type: "image", label: "Logo de la cuenta", required: true, sampleValue: "dnx:logo-estudio" },
      ...Array.from({ length: fotos }, (_, i) => ({
        key: `foto${i + 1}`,
        type: "image" as const,
        label: `Foto ${i + 1}`,
        required: true,
        sampleValue: `foto-${i + 1}.jpg`,
      })),
    ],
  };
}

type Definicion = {
  id: string;
  nombre: string;
  fotos: PlantillaHistoria["fotos"];
  aspectos: Aspecto[];
  tipos: TipoEvento[] | "TODOS";
  fondo: string;
  bloques: DesignBlock[];
};

function armar(d: Definicion): PlantillaHistoria {
  // Ids únicos dentro de la pieza: los recortes del PDF se nombran por id.
  const vistos = new Map<string, number>();
  const bloques = d.bloques.map((b) => {
    const n = vistos.get(b.id) ?? 0;
    vistos.set(b.id, n + 1);
    return n === 0 ? b : { ...b, id: `${b.id}-${n}` };
  });
  return {
    id: d.id,
    nombre: d.nombre,
    fotos: d.fotos,
    aspectos: d.aspectos,
    tipos: d.tipos,
    contract: contrato(d.fotos),
    document: {
      schemaVersion: 1,
      metadata: { name: `dnx-historia-${d.id}`, description: `Historia de evento DNX: ${d.nombre}.` },
      format: { medium: "SCREEN", width: STORY_W, height: STORY_H },
      sides: [{ id: "historia", name: "Historia", background: d.fondo, blocks: bloques }],
    },
  };
}

const FRASE = "{{frase}}";
const NOMBRE = "{{nombre}}";

// ---------------------------------------------------------------------------
// Una foto
// ---------------------------------------------------------------------------

const revistaPortada = armar({
  id: "revista-portada",
  nombre: "Portada de revista: foto a sangre, degradado negro y título grande",
  fotos: 1,
  aspectos: V,
  tipos: "TODOS",
  fondo: C.negro,
  bloques: [
    foto(1, 0, 0, STORY_W, STORY_H),
    degradado("sombra-arriba", 0, 0, STORY_W, 560, ["000000b0", "00000000"]),
    degradado("sombra-abajo", 0, 980, STORY_W, 940, ["00000000", "000000c8", "000000f0"]),
    logo(64, 262, 150),
    rect("filete", 70, 1262, 150, 8, { fill: C.oro }),
    texto("frase", FRASE, 70, 1290, 940, { px: 92, font: "playfairDisplay", bold: true, color: C.blanco, lines: 2, align: "left", lh: 1.05 }),
    texto("nombre", NOMBRE, 70, 1500, 940, { px: 120, font: "greatVibes", color: C.oro, align: "left", h: 160 }),
  ],
});

const polaroidGigante = armar({
  id: "polaroid-gigante",
  nombre: "Polaroid gigante inclinada sobre degradado vino",
  fotos: 1,
  aspectos: VH,
  tipos: "TODOS",
  fondo: C.vinoOscuro,
  bloques: [
    fondo(C.bordo, C.vino, C.vinoOscuro),
    halo("halo", 540, 760, 1300, "e2c27b55"),
    ...polaroid(1, 115, 300, 760, -4, {
      pie: texto("nombre", NOMBRE, 0, 0, 760, { px: 110, font: "greatVibes", color: C.vino, h: 170 }),
    }),
    texto("frase", FRASE, 70, 1340, 940, { px: 66, font: "playfairDisplay", italic: true, bold: true, color: C.champagne, lines: 2 }),
    ...sello(540, 1572, 150, C.vinoOscuro, C.oro),
  ],
});

const arcoRomantico = armar({
  id: "arco-romantico",
  nombre: "Óvalo con aro dorado sobre rosa empolvado",
  fotos: 1,
  aspectos: V,
  tipos: ROMANTICO,
  fondo: C.blush,
  bloques: [
    fondo("#fbe9ea", C.blush, "#efc3cb"),
    ovalo("aro-fino", 100, 382, 880, 1124, C.oroOscuro),
    ovalo("aro-claro", 108, 390, 864, 1108, "#fbe9ea"),
    ovalo("aro", 124, 406, 832, 1076, C.oro),
    foto(1, 136, 418, 808, 1052, { mask: "ellipse" }),
    ...sello(540, 330, 150, C.vino, C.oro),
    texto("nombre", NOMBRE, 60, 1470, 960, { px: 118, font: "greatVibes", color: C.vino, h: 140 }),
    texto("frase", FRASE, 60, 1600, 960, { px: 50, font: "playfairDisplay", italic: true, color: C.bordo, h: 66 }),
  ],
});

const cineInclinado = armar({
  id: "cine-inclinado",
  nombre: "Tira de película inclinada sobre negro",
  fotos: 1,
  aspectos: H,
  tipos: "TODOS",
  fondo: C.negro,
  bloques: [
    fondo("#1d1d22", C.negro),
    halo("halo", 540, 960, 1500, "ffffff22"),
    logo(465, 258, 150),
    texto("nombre", NOMBRE, 40, 420, 1000, { px: 116, font: "greatVibes", color: C.oro, h: 150 }),
    ...tira([1], -60, 560, 1200, 860, { rot: -4 }),
    ...conSombra(texto("frase", FRASE, 50, 1440, 980, { px: 104, font: "barlowCondensed", bold: true, upper: true, color: C.blanco, lines: 2, lh: 0.98 })),
  ],
});

const neonDobleMarco = armar({
  id: "neon-doble-marco",
  nombre: "Doble marco neón fucsia y celeste",
  fotos: 1,
  aspectos: V,
  tipos: FIESTA,
  fondo: C.violetaOscuro,
  bloques: [
    fondo("#2a0a5e", C.violetaOscuro, "#07021a"),
    halo("halo-fucsia", 260, 480, 1100, "ff2bd666"),
    halo("halo-cian", 860, 1300, 1100, "22e7ff55"),
    rect("marco-cian", 108, 288, 864, 1132, { stroke: C.cian, sw: 12, rot: 4 }),
    rect("marco-fucsia", 128, 300, 824, 1108, { stroke: C.magenta, sw: 12, rot: -3 }),
    foto(1, 160, 330, 760, 1048, { rot: -3 }),
    ...conSombra(texto("nombre", NOMBRE, 60, 1290, 960, { px: 128, font: "greatVibes", color: C.lima, rot: -6, h: 160 }), "#16063a", 6, 0.9),
    ...conSombra(texto("frase", FRASE, 60, 1450, 760, { px: 96, font: "barlowCondensed", bold: true, upper: true, color: C.blanco, lines: 2, align: "left", lh: 0.98 }), C.magenta, 5, 0.8),
    ...sello(925, 1555, 150, "#07021a", C.cian),
  ],
});

const bandaDiagonal = armar({
  id: "banda-diagonal",
  nombre: "Foto en diagonal cruzada por bandas doradas, azul noche",
  fotos: 1,
  aspectos: H,
  tipos: "TODOS",
  fondo: C.nocheOscuro,
  bloques: [
    fondo(C.noche, C.nocheOscuro),
    degradado("banda-fondo", -200, 640, 1480, 760, ["1f3570", "0a1433"], { rot: -7 }),
    rect("banda-oro-arriba", -200, 600, 1480, 18, { fill: C.oro, rot: -7 }),
    rect("banda-oro-abajo", -200, 1420, 1480, 10, { fill: C.oro, rot: -7 }),
    ...enmarcada(1, 90, 720, 900, 600, -7, { borde: 0, sombra: true }),
    logo(70, 262, 140),
    texto("nombre", NOMBRE, 230, 300, 800, { px: 116, font: "greatVibes", color: C.oro, align: "right", h: 150 }),
    texto("frase", FRASE, 60, 1450, 960, { px: 84, font: "playfairDisplay", bold: true, color: C.blanco, lines: 2, lh: 1.05 }),
  ],
});

const marcoDorado = armar({
  id: "marco-dorado",
  nombre: "Marco dorado fino sobre negro, letras Cinzel",
  fotos: 1,
  aspectos: V,
  tipos: "TODOS",
  fondo: C.negro,
  bloques: [
    fondo("#171310", C.negro),
    halo("halo", 540, 900, 1400, "e2c27b33"),
    logo(485, 255, 110),
    rect("marco-exterior", 130, 384, 820, 1068, { stroke: C.oro, sw: 3 }),
    rect("marco-interior", 146, 400, 788, 1036, { stroke: C.oroOscuro, sw: 2 }),
    foto(1, 166, 420, 748, 996),
    texto("nombre", NOMBRE, 40, 1462, 1000, { px: 112, font: "greatVibes", color: C.oro, h: 128 }),
    texto("frase", FRASE, 60, 1590, 960, { px: 40, font: "cinzel", bold: true, color: C.champagne, lines: 2, lh: 1.15, h: 76 }),
  ],
});

// ---------------------------------------------------------------------------
// Dos fotos
// ---------------------------------------------------------------------------

const dosPolaroids = armar({
  id: "dos-polaroids",
  nombre: "Dos polaroids cruzadas sobre verde esmeralda, sello vino",
  fotos: 2,
  aspectos: VH,
  tipos: "TODOS",
  fondo: C.esmeraldaOscuro,
  bloques: [
    fondo("#14604b", C.esmeralda, C.esmeraldaOscuro),
    halo("halo", 300, 600, 1000, "e2c27b44"),
    ...polaroid(1, 50, 290, 540, -7),
    ...polaroid(2, 430, 760, 540, 6, {
      pie: texto("nombre", NOMBRE, 0, 0, 540, { px: 84, font: "greatVibes", color: C.esmeralda, h: 120 }),
    }),
    ...sello(860, 470, 230, C.vino, C.oro),
    texto("frase", FRASE, 60, 1500, 960, { px: 66, font: "playfairDisplay", italic: true, bold: true, color: C.champagne, lines: 2 }),
  ],
});

const dosFranjas = armar({
  id: "dos-franjas",
  nombre: "Dos fotos a lo ancho y una banda vino con filetes dorados",
  fotos: 2,
  aspectos: H,
  tipos: "TODOS",
  fondo: C.vinoOscuro,
  bloques: [
    foto(1, 0, 0, STORY_W, 740),
    foto(2, 0, 1180, STORY_W, 740),
    degradado("banda", 0, 740, STORY_W, 440, [C.bordo, C.vino, C.vinoOscuro]),
    rect("filete-arriba", 0, 740, STORY_W, 10, { fill: C.oro }),
    rect("filete-abajo", 0, 1170, STORY_W, 10, { fill: C.oro }),
    ...sello(170, 960, 200, C.vinoOscuro, C.oro),
    texto("nombre", NOMBRE, 300, 770, 740, { px: 108, font: "greatVibes", color: C.oro, align: "left", h: 150 }),
    texto("frase", FRASE, 300, 925, 740, { px: 62, font: "playfairDisplay", bold: true, color: C.blanco, lines: 3, align: "left", lh: 1.05, valign: "top", h: 210 }),
  ],
});

const dosCirculos = armar({
  id: "dos-circulos",
  nombre: "Dos fotos en círculo con aros dorado y vino sobre champagne",
  fotos: 2,
  aspectos: VH,
  tipos: "TODOS",
  fondo: C.champagne,
  bloques: [
    fondo("#fbf4e4", C.champagne, "#e8d3a6"),
    ovalo("deco-1", 700, 1100, 420, 420, "e8a3b588"),
    ovalo("aro1", 44, 284, 732, 732, C.oro),
    foto(1, 60, 300, 700, 700, { mask: "circle" }),
    ovalo("aro2", 530, 860, 500, 500, C.vino),
    foto(2, 544, 874, 472, 472, { mask: "circle" }),
    ...sello(905, 420, 210, C.vino, C.oro),
    texto("nombre", NOMBRE, 50, 1370, 980, { px: 120, font: "greatVibes", color: C.vino, h: 150 }),
    texto("frase", FRASE, 60, 1515, 960, { px: 64, font: "playfairDisplay", italic: true, bold: true, color: C.bordo, lines: 2, h: 145 }),
  ],
});

const dosNeonDiagonal = armar({
  id: "dos-neon-diagonal",
  nombre: "Fucsia con banda violeta en diagonal y dos fotos con borde blanco",
  fotos: 2,
  aspectos: V,
  tipos: FIESTA,
  fondo: C.fucsia,
  bloques: [
    fondo("#ff3d9a", C.fucsia, "#6a0b6e"),
    rect("banda", -300, 760, 1700, 420, { fill: C.violeta, rot: -18 }),
    rect("banda-lima", -300, 1210, 1700, 26, { fill: C.lima, rot: -18 }),
    ...enmarcada(1, 80, 300, 440, 640, -6, { borde: 16 }),
    ...enmarcada(2, 560, 500, 440, 640, 7, { borde: 16 }),
    ...conSombra(texto("frase", FRASE, 50, 1290, 980, { px: 112, font: "barlowCondensed", bold: true, upper: true, color: C.blanco, lines: 2, lh: 0.95 }), "#3a0040", 6, 0.8),
    ...conSombra(texto("nombre", NOMBRE, 50, 1520, 760, { px: 104, font: "greatVibes", color: C.lima, align: "left", h: 140 }), "#3a0040", 5, 0.8),
    ...sello(935, 1580, 150, "#2a0640", C.lima),
  ],
});

const dosEditorial = armar({
  id: "dos-editorial",
  nombre: "Editorial blanco y negro: foto grande a sangre y otra superpuesta",
  fotos: 2,
  aspectos: V,
  tipos: "TODOS",
  fondo: C.crema,
  bloques: [
    foto(1, 0, 250, 660, 990),
    rect("bloque-negro", 620, 740, 460, 680, { fill: C.negro }),
    ...enmarcada(2, 580, 790, 400, 590, 0, { borde: 18, sombra: false }),
    ...sello(865, 470, 230, C.negro, C.oro),
    texto("nombre", NOMBRE, 20, 1262, 510, { px: 100, font: "greatVibes", color: C.vino, h: 140 }),
    rect("filete", 70, 1468, 120, 8, { fill: C.vino }),
    texto("frase", FRASE, 60, 1490, 960, { px: 74, font: "playfairDisplay", bold: true, color: C.negro, lines: 2, align: "left", lh: 1.02 }),
  ],
});

const dosTiraCine = armar({
  id: "dos-tira-cine",
  nombre: "Tira de película vertical con dos cuadros sobre azul noche",
  fotos: 2,
  aspectos: H,
  tipos: "TODOS",
  fondo: C.nocheOscuro,
  bloques: [
    fondo("#1c2f66", C.noche, C.nocheOscuro),
    halo("halo", 540, 800, 1300, "d9dee833"),
    ...tira([1, 2], 120, 170, 840, 1230, { vertical: true, rot: 4 }),
    ...sello(150, 1530, 170, C.nocheOscuro, C.plata),
    texto("nombre", NOMBRE, 260, 1440, 780, { px: 90, font: "greatVibes", color: C.plata, align: "left", h: 110 }),
    texto("frase", FRASE, 260, 1530, 780, { px: 68, font: "barlowCondensed", bold: true, upper: true, color: C.blanco, lines: 2, align: "left", lh: 0.98 }),
  ],
});

// ---------------------------------------------------------------------------
// Tres fotos
// ---------------------------------------------------------------------------

const tresPolaroids = armar({
  id: "tres-polaroids",
  nombre: "Tres polaroids desparramadas sobre violeta",
  fotos: 3,
  aspectos: VH,
  tipos: "TODOS",
  fondo: C.violetaOscuro,
  bloques: [
    fondo("#7a45d6", C.violeta, C.violetaOscuro),
    halo("halo", 800, 500, 900, "c9b3f566"),
    ...polaroid(1, 50, 300, 470, -9),
    ...polaroid(2, 520, 430, 470, 7),
    ...polaroid(3, 220, 880, 470, -3, {
      pie: texto("nombre", NOMBRE, 0, 0, 470, { px: 80, font: "greatVibes", color: C.violeta, h: 104 }),
    }),
    ...sello(900, 318, 130, C.violetaOscuro, C.lila),
    texto("frase", FRASE, 60, 1520, 960, { px: 62, font: "playfairDisplay", italic: true, bold: true, color: C.blanco, lines: 2 }),
  ],
});

const tresTiraLateral = armar({
  id: "tres-tira-lateral",
  nombre: "Tira de película vertical a la izquierda y frase de costado, rojo",
  fotos: 3,
  aspectos: H,
  tipos: "TODOS",
  fondo: C.rojoOscuro,
  bloques: [
    fondo("#d01a3c", C.rojo, C.rojoOscuro),
    ...tira([1, 2, 3], 40, 170, 680, 1290, { vertical: true, rot: -3 }),
    ...conSombra(texto("frase", FRASE, 290, 735, 1050, { px: 100, font: "barlowCondensed", bold: true, upper: true, color: C.blanco, lines: 2, lh: 0.95, rot: 90 }), "#3d040e", 6, 0.7),
    texto("nombre", NOMBRE, 50, 1490, 720, { px: 104, font: "greatVibes", color: C.blanco, align: "left", h: 140 }),
    ...sello(915, 1560, 170, C.rojoOscuro, C.blanco),
  ],
});

const tresMosaicoDorado = armar({
  id: "tres-mosaico-dorado",
  nombre: "Mosaico de tres con filetes dorados sobre negro",
  fotos: 3,
  aspectos: V,
  tipos: "TODOS",
  fondo: C.negro,
  bloques: [
    fondo("#1a1612", C.negro),
    foto(1, 60, 280, 600, 920),
    foto(2, 690, 280, 330, 445),
    foto(3, 690, 755, 330, 445),
    rect("marco1", 48, 268, 624, 944, { stroke: C.oro, sw: 3 }),
    rect("marco2", 678, 268, 354, 469, { stroke: C.oro, sw: 3 }),
    rect("marco3", 678, 743, 354, 469, { stroke: C.oro, sw: 3 }),
    texto("nombre", NOMBRE, 40, 1235, 1000, { px: 120, font: "greatVibes", color: C.oro, h: 150 }),
    texto("frase", FRASE, 60, 1390, 960, { px: 52, font: "cinzel", bold: true, color: C.champagne, lines: 2, lh: 1.15 }),
    logo(480, 1528, 120),
  ],
});

const tresNeon = armar({
  id: "tres-neon",
  nombre: "Tres fotos con marcos neón fucsia, celeste y lima",
  fotos: 3,
  aspectos: VH,
  tipos: FIESTA,
  fondo: C.violetaOscuro,
  bloques: [
    fondo("#1e0647", "#0b0224"),
    halo("halo-fucsia", 250, 500, 900, "ff2bd655"),
    halo("halo-cian", 850, 1050, 900, "22e7ff44"),
    ...girar([rect("neon1", 60, 280, 500, 500, { stroke: C.magenta, sw: 12 }), foto(1, 80, 300, 460, 460)], 310, 530, -7),
    ...girar([rect("neon2", 520, 520, 500, 500, { stroke: C.cian, sw: 12 }), foto(2, 540, 540, 460, 460)], 770, 770, 6),
    ...girar([rect("neon3", 130, 860, 480, 480, { stroke: C.lima, sw: 12 }), foto(3, 150, 880, 440, 440)], 370, 1100, -3),
    ...conSombra(texto("nombre", NOMBRE, 560, 1130, 480, { px: 100, font: "greatVibes", color: C.magenta, rot: -8, h: 140 }), "#000000", 5, 0.8),
    ...conSombra(texto("frase", FRASE, 50, 1400, 980, { px: 110, font: "barlowCondensed", bold: true, upper: true, color: C.lima, lines: 2, lh: 0.95 }), C.magenta, 5, 0.7),
    ...sello(905, 330, 140, "#0b0224", C.magenta),
  ],
});

const tresPila = armar({
  id: "tres-pila",
  nombre: "Pila de tres fotos con borde blanco sobre azul noche",
  fotos: 3,
  aspectos: H,
  tipos: "TODOS",
  fondo: C.nocheOscuro,
  bloques: [
    fondo("#22397a", C.noche, C.nocheOscuro),
    halo("halo", 540, 900, 1300, "d9dee833"),
    ...enmarcada(1, 50, 290, 640, 427, -4),
    ...enmarcada(2, 390, 690, 640, 427, 4),
    ...enmarcada(3, 60, 1080, 640, 427, -2),
    ...sello(895, 400, 200, C.nocheOscuro, C.plata),
    texto("nombre", NOMBRE, 20, 740, 360, { px: 84, font: "greatVibes", color: C.plata, lines: 2, rot: -8, h: 200 }),
    texto("frase", FRASE, 60, 1525, 960, { px: 58, font: "playfairDisplay", italic: true, bold: true, color: C.blanco, lines: 2 }),
  ],
});

const tresAbanico = armar({
  id: "tres-abanico",
  nombre: "Tres verticales en abanico sobre rosa",
  fotos: 3,
  aspectos: V,
  tipos: "TODOS",
  fondo: C.blush,
  bloques: [
    fondo("#fdeff1", C.blush, C.rosa),
    ovalo("disco", 140, 300, 800, 800, "ffffff88"),
    ...girar(enmarcada(1, 150, 400, 380, 570, 0, { borde: 14 }), 540, 1250, -13),
    ...girar(enmarcada(3, 550, 400, 380, 570, 0, { borde: 14 }), 540, 1250, 13),
    ...enmarcada(2, 350, 360, 380, 570, 0, { borde: 14 }),
    texto("nombre", NOMBRE, 40, 1080, 1000, { px: 130, font: "greatVibes", color: C.vino, h: 160 }),
    texto("frase", FRASE, 60, 1250, 960, { px: 58, font: "playfairDisplay", italic: true, color: C.bordo, lines: 2 }),
    ...sello(540, 1530, 190, C.vino, C.oro),
  ],
});

// ---------------------------------------------------------------------------
// Cuatro fotos
// ---------------------------------------------------------------------------

const cuatroMedallon = armar({
  id: "cuatro-medallon",
  nombre: "Cuatro fotos en cuadrícula con un medallón al centro, vino y oro",
  fotos: 4,
  aspectos: VH,
  tipos: "TODOS",
  fondo: C.vinoOscuro,
  bloques: [
    fondo(C.bordo, C.vino, C.vinoOscuro),
    ...enmarcada(1, 75, 300, 440, 440, -3, { borde: 14 }),
    ...enmarcada(2, 565, 300, 440, 440, 3, { borde: 14 }),
    ...enmarcada(3, 75, 790, 440, 440, 3, { borde: 14 }),
    ...enmarcada(4, 565, 790, 440, 440, -3, { borde: 14 }),
    ...sello(540, 765, 220, C.vinoOscuro, C.oro),
    texto("nombre", NOMBRE, 40, 1300, 1000, { px: 120, font: "greatVibes", color: C.oro, h: 150 }),
    texto("frase", FRASE, 60, 1455, 960, { px: 62, font: "playfairDisplay", italic: true, bold: true, color: C.champagne, lines: 2 }),
  ],
});

const cuatroContacto = armar({
  id: "cuatro-contacto",
  nombre: "Hoja de contactos: dos tiras de película con dos cuadros cada una",
  fotos: 4,
  aspectos: H,
  tipos: "TODOS",
  fondo: C.negro,
  bloques: [
    fondo(C.carbon, C.negro),
    ...tira([1, 2], -40, 270, 1160, 470, { rot: -3, id: "tira1" }),
    ...tira([3, 4], -40, 790, 1160, 470, { rot: 2, id: "tira2" }),
    ...conSombra(texto("frase", FRASE, 50, 1300, 980, { px: 100, font: "barlowCondensed", bold: true, upper: true, color: C.blanco, lines: 2, lh: 0.95 })),
    texto("nombre", NOMBRE, 50, 1505, 760, { px: 100, font: "greatVibes", color: "#e8d36a", align: "left", h: 140 }),
    logo(880, 1500, 140),
  ],
});

const cuatroCruz = armar({
  id: "cuatro-cruz",
  nombre: "Cuatro verticales cruzadas por una banda esmeralda con el nombre",
  fotos: 4,
  aspectos: V,
  tipos: "TODOS",
  fondo: C.crema,
  bloques: [
    foto(1, 60, 180, 465, 698),
    foto(2, 555, 180, 465, 698),
    foto(3, 60, 908, 465, 698),
    foto(4, 555, 908, 465, 698),
    rect("banda-oro", -200, 735, 1480, 330, { fill: C.oro, rot: -6 }),
    degradado("banda", -200, 750, 1480, 300, [C.esmeralda, C.esmeraldaOscuro], { rot: -6 }),
    texto("nombre", NOMBRE, 60, 765, 960, { px: 116, font: "greatVibes", color: C.oro, rot: -6, h: 140 }),
    texto("frase", FRASE, 60, 905, 960, { px: 60, font: "barlowCondensed", bold: true, upper: true, color: C.blanco, lines: 2, rot: -6, lh: 0.98 }),
    ...sello(935, 1520, 160, C.esmeraldaOscuro, C.oro),
  ],
});

const cuatroNeon = armar({
  id: "cuatro-neon",
  nombre: "Cuatro fotos inclinadas con bordes de colores sobre negro con halos",
  fotos: 4,
  aspectos: VH,
  tipos: FIESTA,
  fondo: "#08020f",
  bloques: [
    fondo("#150329", "#08020f"),
    halo("halo-1", 200, 400, 900, "ff2bd655"),
    halo("halo-2", 900, 1200, 900, "c8ff3a33"),
    ...enmarcada(1, 70, 290, 420, 420, -6, { borde: 12, color: C.magenta }),
    ...enmarcada(2, 580, 330, 420, 420, 5, { borde: 12, color: C.cian }),
    ...enmarcada(3, 80, 790, 420, 420, 4, { borde: 12, color: C.lima }),
    ...enmarcada(4, 590, 830, 420, 420, -5, { borde: 12, color: C.blanco }),
    ...conSombra(texto("frase", FRASE, 50, 1310, 980, { px: 112, font: "barlowCondensed", bold: true, upper: true, color: C.blanco, lines: 2, lh: 0.95 }), C.magenta, 6, 0.8),
    ...conSombra(texto("nombre", NOMBRE, 50, 1525, 760, { px: 100, font: "greatVibes", color: C.cian, align: "left", h: 140 }), "#000000", 4, 0.8),
    ...sello(935, 1580, 150, "#08020f", C.magenta),
  ],
});

const cuatroRevista = armar({
  id: "cuatro-revista",
  nombre: "Revista: foto grande arriba y tres cuadradas con filete dorado, negro",
  fotos: 4,
  aspectos: VH,
  tipos: "TODOS",
  fondo: C.negro,
  bloques: [
    foto(1, 0, 0, STORY_W, 880),
    degradado("sombra", 0, 640, STORY_W, 240, ["0c0c0c00", "0c0c0cff"]),
    rect("filete", 45, 905, 990, 4, { fill: C.oro }),
    foto(2, 45, 935, 320, 320),
    foto(3, 380, 935, 320, 320),
    foto(4, 715, 935, 320, 320),
    logo(60, 700, 150),
    texto("nombre", NOMBRE, 40, 1270, 1000, { px: 116, font: "greatVibes", color: C.oro, h: 145 }),
    texto("frase", FRASE, 60, 1420, 960, { px: 84, font: "playfairDisplay", bold: true, color: C.blanco, lines: 2, lh: 1.05 }),
  ],
});

// ---------------------------------------------------------------------------
// Cinco fotos
// ---------------------------------------------------------------------------

const cincoMosaico = armar({
  id: "cinco-mosaico",
  nombre: "Mosaico de cinco con separaciones plateadas sobre azul noche",
  fotos: 5,
  aspectos: VH,
  tipos: "TODOS",
  fondo: C.nocheOscuro,
  bloques: [
    fondo(C.noche, C.nocheOscuro),
    rect("placa", 30, 150, 1020, 1210, { fill: C.plata }),
    foto(1, 42, 162, 610, 800),
    foto(2, 664, 162, 374, 394),
    foto(3, 664, 568, 374, 394),
    foto(4, 42, 974, 492, 374),
    foto(5, 546, 974, 492, 374),
    ...sello(540, 968, 130, C.nocheOscuro, C.plata),
    texto("nombre", NOMBRE, 40, 1380, 1000, { px: 116, font: "greatVibes", color: C.plata, h: 140 }),
    texto("frase", FRASE, 60, 1525, 960, { px: 58, font: "playfairDisplay", italic: true, bold: true, color: C.blanco, lines: 2 }),
  ],
});

const cincoPila = armar({
  id: "cinco-pila",
  nombre: "Cinco polaroids apiladas sobre rosa y vino",
  fotos: 5,
  aspectos: VH,
  tipos: "TODOS",
  fondo: C.vino,
  bloques: [
    fondo(C.rosa, C.bordo, C.vinoOscuro),
    ...polaroid(1, 40, 240, 400, -10),
    ...polaroid(2, 600, 220, 400, 8),
    ...polaroid(3, 330, 520, 400, -3),
    ...polaroid(4, 30, 820, 400, 6),
    ...polaroid(5, 610, 860, 400, -7),
    ...sello(540, 1370, 170, C.vinoOscuro, C.oro),
    texto("nombre", NOMBRE, 40, 1440, 1000, { px: 104, font: "greatVibes", color: C.blanco, h: 130 }),
    texto("frase", FRASE, 60, 1570, 960, { px: 50, font: "playfairDisplay", italic: true, bold: true, color: C.champagne, lines: 2, h: 100 }),
  ],
});

const cincoDosTiras = armar({
  id: "cinco-dos-tiras",
  nombre: "Dos tiras de película cruzadas en X sobre rojo y negro",
  fotos: 5,
  aspectos: H,
  tipos: "TODOS",
  fondo: C.negro,
  bloques: [
    fondo(C.rojo, C.rojoOscuro, C.negro),
    ...tira([1, 2, 3], -280, 320, 1640, 420, { rot: -12, id: "tira1" }),
    ...tira([4, 5], -120, 820, 1320, 470, { rot: 9, id: "tira2" }),
    ...conSombra(texto("frase", FRASE, 50, 1330, 980, { px: 104, font: "barlowCondensed", bold: true, upper: true, color: C.blanco, lines: 2, lh: 0.95 })),
    texto("nombre", NOMBRE, 50, 1530, 760, { px: 100, font: "greatVibes", color: C.blanco, align: "left", h: 135 }),
    ...sello(935, 1580, 150, C.negro, C.blanco),
  ],
});

const cincoColumnas = armar({
  id: "cinco-columnas",
  nombre: "Tres verticales arriba y dos grandes abajo, crema y vino",
  fotos: 5,
  aspectos: V,
  tipos: "TODOS",
  fondo: C.crema,
  bloques: [
    foto(1, 30, 110, 326, 489),
    foto(2, 377, 110, 326, 489),
    foto(3, 724, 110, 326, 489),
    foto(4, 30, 620, 499, 748),
    foto(5, 551, 620, 499, 748),
    ...sello(540, 1368, 170, C.vino, C.oro),
    texto("nombre", NOMBRE, 40, 1440, 1000, { px: 108, font: "greatVibes", color: C.vino, h: 130 }),
    texto("frase", FRASE, 60, 1570, 960, { px: 48, font: "playfairDisplay", italic: true, bold: true, color: C.negro, lines: 2, h: 98 }),
  ],
});

const cincoConfeti = armar({
  id: "cinco-confeti",
  nombre: "Cinco fotos con bordes de colores y confeti sobre violeta",
  fotos: 5,
  aspectos: VH,
  tipos: FIESTA,
  fondo: C.violeta,
  bloques: [
    fondo("#8b3cf0", C.violeta, "#2a0a6a"),
    ...[
      [80, 280, 40, C.lima],
      [960, 260, 30, C.magenta],
      [990, 760, 46, C.cian],
      [40, 1160, 34, C.magenta],
      [500, 230, 26, C.cian],
      [1010, 1280, 28, C.lima],
    ].map(([x, y, d, c], i) => rect(`confeti${i}`, x as number, y as number, d as number, d as number, { fill: c as string, rot: 20 + i * 17 })),
    ...enmarcada(1, 90, 290, 390, 390, -8, { borde: 14, color: C.magenta }),
    ...enmarcada(2, 600, 300, 390, 390, 6, { borde: 14, color: C.lima }),
    ...enmarcada(3, 345, 640, 390, 390, -2, { borde: 14, color: C.blanco }),
    ...enmarcada(4, 80, 960, 330, 330, 7, { borde: 14, color: C.cian }),
    ...enmarcada(5, 670, 960, 330, 330, -6, { borde: 14, color: C.magenta }),
    ...conSombra(texto("frase", FRASE, 50, 1330, 980, { px: 100, font: "barlowCondensed", bold: true, upper: true, color: C.blanco, lines: 2, lh: 0.95 }), "#2a0a6a", 6, 0.9),
    ...conSombra(texto("nombre", NOMBRE, 50, 1532, 760, { px: 96, font: "greatVibes", color: C.lima, align: "left", h: 128 }), "#2a0a6a", 4, 0.9),
    ...sello(935, 1580, 150, "#2a0a6a", C.lima),
  ],
});

/**
 * Orden pensado para que dos seguidas cambien de color y de forma. No se rota por orden: la
 * elige `elegirPlantilla` según las fotos que hay y la semilla.
 */
export const PLANTILLAS: PlantillaHistoria[] = [
  revistaPortada,
  dosPolaroids,
  tresTiraLateral,
  cuatroMedallon,
  cincoMosaico,
  polaroidGigante,
  dosFranjas,
  tresPolaroids,
  cuatroContacto,
  cincoPila,
  arcoRomantico,
  dosCirculos,
  tresMosaicoDorado,
  cuatroCruz,
  cincoDosTiras,
  cineInclinado,
  dosNeonDiagonal,
  tresNeon,
  cuatroNeon,
  cincoConfeti,
  neonDobleMarco,
  dosEditorial,
  tresPila,
  cuatroRevista,
  cincoColumnas,
  bandaDiagonal,
  dosTiraCine,
  tresAbanico,
  marcoDorado,
];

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
 * Elige la plantilla de una historia.
 *
 * - Usa la mayor cantidad de fotos posible (hasta 5): con `aspectos.length` fotos disponibles
 *   prueba primero plantillas de esa cantidad y, si no hay ninguna que sirva, de una menos.
 * - Una plantilla de N fotos recibe las N primeras de `aspectos`, en orden: tiene que admitir
 *   la forma de cada una.
 * - Sólo plantillas pensadas para el tipo de evento (o para todos). Las propias del tipo pesan
 *   el doble que las generales.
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
  const libres = PLANTILLAS.filter((p) => !recientes.has(p.id));
  const sirveTipo = (p: PlantillaHistoria) => p.tipos === "TODOS" || p.tipos.includes(input.tipo);
  const r = mezclar(input.semilla);

  for (let n = Math.min(5, input.aspectos.length); n >= 1; n--) {
    const usadas = input.aspectos.slice(0, n);
    const aptas = libres.filter((p) => p.fotos === n && sirveTipo(p) && usadas.every((a) => p.aspectos.includes(a)));
    if (aptas.length === 0) continue;
    const bolsa = aptas.flatMap((p) => (p.tipos === "TODOS" ? [p] : [p, p]));
    return bolsa[r % bolsa.length]!;
  }

  // Sin una que encaje (no debería pasar con al menos una foto): cualquiera libre que no pida
  // más fotos de las que hay.
  const n = Math.max(1, input.aspectos.length);
  const resto = libres.filter((p) => p.fotos <= n);
  const lista = resto.length > 0 ? resto : libres;
  return lista[r % lista.length]!;
}
