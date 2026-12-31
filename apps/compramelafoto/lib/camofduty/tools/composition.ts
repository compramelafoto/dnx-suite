/**
 * Guías de composición sobre un cuadro de ancho × alto (en unidades del SVG).
 */

export type GuideId = "tercios" | "aurea" | "diagonales" | "espiral" | "centro";

export const GUIDES: readonly { id: GuideId; label: string; text: string }[] = [
  {
    id: "tercios",
    label: "Regla de tercios",
    text: "Dividí el cuadro en tres partes iguales. Poné el horizonte sobre una línea y el sujeto en un cruce: la foto respira y gana tensión.",
  },
  {
    id: "aurea",
    label: "Proporción áurea",
    text: "Como los tercios, pero con las líneas más cerca del centro (0,382 y 0,618). Es la proporción que aparece en la pintura clásica.",
  },
  {
    id: "diagonales",
    label: "Diagonales",
    text: "Las diagonales llevan la mirada y dan movimiento. Las líneas perpendiculares marcan dónde ubicar los puntos de interés.",
  },
  {
    id: "espiral",
    label: "Espiral áurea",
    text: "La mirada entra por el lado ancho de la espiral y termina en el ojo: poné ahí lo más importante. Girala para probar las cuatro posiciones.",
  },
  {
    id: "centro",
    label: "Centro y simetría",
    text: "El centro funciona con simetría: reflejos, arquitectura, retratos frontales. Es una composición estable y quieta.",
  },
];

export const ASPECT_RATIOS = [
  { id: "3:2", label: "3:2 (réflex)", w: 3, h: 2 },
  { id: "4:3", label: "4:3 (celular)", w: 4, h: 3 },
  { id: "4:5", label: "4:5 (Instagram)", w: 4, h: 5 },
  { id: "1:1", label: "1:1 (cuadrado)", w: 1, h: 1 },
  { id: "16:9", label: "16:9 (video)", w: 16, h: 9 },
  { id: "9:16", label: "9:16 (historias)", w: 9, h: 16 },
] as const;

export type AspectRatioId = (typeof ASPECT_RATIOS)[number]["id"];

export interface Line {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export const PHI = (1 + Math.sqrt(5)) / 2;

/** Líneas verticales y horizontales en las fracciones dadas. */
export function gridLines(w: number, h: number, fractions: readonly number[]): Line[] {
  return fractions.flatMap((f) => [
    { x1: w * f, y1: 0, x2: w * f, y2: h },
    { x1: 0, y1: h * f, x2: w, y2: h * f },
  ]);
}

export function thirdsLines(w: number, h: number): Line[] {
  return gridLines(w, h, [1 / 3, 2 / 3]);
}

export function goldenLines(w: number, h: number): Line[] {
  const a = 1 - 1 / PHI;
  return gridLines(w, h, [a, 1 / PHI]);
}

/** Diagonales y sus perpendiculares desde las esquinas opuestas ("diagonal de Baroque"). */
export function diagonalLines(w: number, h: number): Line[] {
  const lines: Line[] = [
    { x1: 0, y1: 0, x2: w, y2: h },
    { x1: w, y1: 0, x2: 0, y2: h },
  ];
  // Pie de la perpendicular desde una esquina a la diagonal que no la toca.
  const foot = (px: number, py: number, ax: number, ay: number, bx: number, by: number) => {
    const dx = bx - ax;
    const dy = by - ay;
    const t = ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy);
    return { x: ax + t * dx, y: ay + t * dy };
  };
  const corners = [
    { p: [w, 0], d: [0, 0, w, h] },
    { p: [0, h], d: [0, 0, w, h] },
    { p: [0, 0], d: [w, 0, 0, h] },
    { p: [w, h], d: [w, 0, 0, h] },
  ] as const;
  for (const c of corners) {
    const f = foot(c.p[0], c.p[1], c.d[0], c.d[1], c.d[2], c.d[3]);
    lines.push({ x1: c.p[0], y1: c.p[1], x2: f.x, y2: f.y });
  }
  return lines;
}

export function centerLines(w: number, h: number): Line[] {
  return gridLines(w, h, [0.5]);
}

/**
 * Espiral áurea aproximada con cuartos de círculo sobre rectángulos áureos,
 * ajustada al cuadro. Devuelve un `d` de SVG (polilínea muestreada, para que
 * el escalado no uniforme al cuadro no rompa los arcos) y el punto donde
 * termina (el "ojo"). `rotation` 0–3 la refleja para las cuatro esquinas.
 */
export function goldenSpiral(w: number, h: number, rotation: 0 | 1 | 2 | 3 = 0): { d: string; eye: { x: number; y: number } } {
  // Se construye en un rectángulo horizontal PHI × 1 y después se escala al cuadro.
  const W = PHI;
  const H = 1;
  let x = 0;
  let y = 0;
  let rw = W;
  let rh = H;
  const pts: { x: number; y: number }[] = [];
  const quarter = (cx: number, cy: number, r: number, startAngle: number) => {
    for (let k = pts.length === 0 ? 0 : 1; k <= 16; k++) {
      const a = startAngle + (k / 16) * (Math.PI / 2);
      pts.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) });
    }
  };
  for (let i = 0; i < 12; i++) {
    const side = i % 4;
    if (side === 0) {
      const s = rh; // cuadrado a la izquierda
      quarter(x + s, y + s, s, Math.PI);
      x += s;
      rw -= s;
    } else if (side === 1) {
      const s = rw; // cuadrado arriba
      quarter(x, y + s, s, -Math.PI / 2);
      y += s;
      rh -= s;
    } else if (side === 2) {
      const s = rh; // cuadrado a la derecha
      quarter(x + rw - s, y, s, 0);
      rw -= s;
    } else {
      const s = rw; // cuadrado abajo
      quarter(x + rw, y + rh - s, s, Math.PI / 2);
      rh -= s;
    }
  }
  const eye = { x: x + rw / 2, y: y + rh / 2 };
  const flipX = rotation === 1 || rotation === 2;
  const flipY = rotation === 2 || rotation === 3;
  const map = (p: { x: number; y: number }) => ({
    x: ((flipX ? W - p.x : p.x) / W) * w,
    y: ((flipY ? H - p.y : p.y) / H) * h,
  });
  const d = pts
    .map(map)
    .map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(2)} ${p.y.toFixed(2)}`)
    .join(" ");
  return { d, eye: map(eye) };
}
