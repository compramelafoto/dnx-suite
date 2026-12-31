/**
 * Siluetas simples para los diagramas de las herramientas. Cada una se dibuja
 * con los pies en (x, ground) y la altura en metros × píxeles por metro.
 * Están dibujadas en una caja de alto 100 (y hacia arriba negativa).
 */

export type FigureKind = "persona" | "nino" | "perro" | "flor" | "arbol";

const SHAPES: Record<FigureKind, { width: number; body: React.ReactNode }> = {
  persona: {
    width: 30,
    body: (
      <>
        <circle cx={0} cy={-92} r={7.5} />
        <path d="M-9 -82 Q0 -85 9 -82 L12 -52 Q12 -48 9 -48 L8 -44 L6 -2 L10 0 L1 0 L1 -40 L-1 -40 L-1 0 L-10 0 L-6 -2 L-8 -44 L-9 -48 Q-12 -48 -12 -52 Z" />
        <path d="M-9 -80 L-14 -56 L-12 -46 L-10 -47 L-10 -56 L-7 -70 Z M9 -80 L14 -56 L12 -46 L10 -47 L10 -56 L7 -70 Z" />
      </>
    ),
  },
  nino: {
    width: 34,
    body: (
      <>
        <circle cx={0} cy={-88} r={11} />
        <path d="M-11 -75 Q0 -78 11 -75 L14 -42 L10 -42 L9 -2 L13 0 L2 0 L2 -36 L-2 -36 L-2 0 L-13 0 L-9 -2 L-10 -42 L-14 -42 Z" />
        <path d="M-11 -73 L-18 -48 L-15 -46 L-9 -62 Z M11 -73 L18 -48 L15 -46 L9 -62 Z" />
      </>
    ),
  },
  perro: {
    width: 150,
    body: (
      <path d="M-60 -62 Q-70 -60 -74 -70 L-82 -74 L-80 -80 L-70 -84 L-64 -98 L-58 -84 Q-50 -80 -46 -66 Q-20 -58 30 -60 Q50 -62 58 -78 Q66 -82 62 -66 Q58 -50 50 -46 L52 -2 L58 0 L44 0 L42 -34 L30 -36 L28 -2 L34 0 L20 0 L18 -36 L-20 -36 L-24 -2 L-18 0 L-32 0 L-34 -38 L-40 -40 L-42 -2 L-36 0 L-50 0 L-52 -44 Q-58 -50 -60 -62 Z" />
    ),
  },
  flor: {
    width: 50,
    body: (
      <>
        <path d="M-1.5 0 L-1.5 -70 L1.5 -70 L1.5 0 Z" />
        <path d="M0 -40 Q14 -52 24 -46 Q12 -36 0 -38 Z M0 -26 Q-14 -38 -22 -30 Q-12 -22 0 -24 Z" />
        {[0, 60, 120, 180, 240, 300].map((a) => (
          <ellipse key={a} cx={0} cy={-88} rx={6} ry={13} transform={`rotate(${a} 0 -84)`} />
        ))}
        <circle cx={0} cy={-84} r={6} />
      </>
    ),
  },
  arbol: {
    width: 70,
    body: (
      <>
        <path d="M-4 0 L-3 -40 L-12 -52 L-9 -54 L-2 -46 L-2 -58 L2 -58 L2 -46 L10 -55 L12 -52 L3 -40 L4 0 Z" />
        <circle cx={0} cy={-72} r={22} />
        <circle cx={-18} cy={-60} r={15} />
        <circle cx={18} cy={-60} r={15} />
        <circle cx={0} cy={-88} r={14} />
      </>
    ),
  },
};

export function Figure({
  kind,
  x,
  ground,
  pxPerM,
  heightM,
  className,
}: {
  kind: FigureKind;
  x: number;
  ground: number;
  pxPerM: number;
  heightM: number;
  className?: string;
}) {
  const scale = (heightM * pxPerM) / 100;
  if (!Number.isFinite(scale) || scale <= 0) return null;
  return (
    <g transform={`translate(${x} ${ground}) scale(${scale})`} className={className}>
      {SHAPES[kind].body}
    </g>
  );
}

/** Fotógrafo de pie, mirando a la derecha, con la cámara a la altura del ojo. */
export function Photographer({ x, ground, pxPerM }: { x: number; ground: number; pxPerM: number }) {
  const scale = (1.75 * pxPerM) / 100;
  return (
    <g transform={`translate(${x} ${ground}) scale(${scale})`} className="cod-figure-photographer">
      <circle cx={-2} cy={-92} r={7.5} />
      <path d="M-11 -82 Q-2 -86 8 -82 L10 -50 L7 -46 L8 -2 L14 0 L3 0 L1 -40 L-3 -40 L-6 -2 L-2 0 L-14 0 L-10 -4 L-12 -46 L-13 -50 Z" />
      {/* Brazos hacia la cámara */}
      <path d="M-6 -80 L8 -72 L12 -84 L16 -84 L12 -66 L-4 -70 Z" />
      {/* Cámara */}
      <rect x={6} y={-93} width={11} height={8} rx={1.5} className="cod-figure-photographer__camera" />
      <rect x={16} y={-91.5} width={6} height={5} className="cod-figure-photographer__camera" />
    </g>
  );
}
