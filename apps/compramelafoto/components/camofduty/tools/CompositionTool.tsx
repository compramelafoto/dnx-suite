"use client";

import { useEffect, useId, useState } from "react";
import {
  ASPECT_RATIOS,
  GUIDES,
  centerLines,
  diagonalLines,
  goldenLines,
  goldenSpiral,
  thirdsLines,
  type AspectRatioId,
  type GuideId,
  type Line,
} from "@/lib/camofduty/tools/composition";
import { ToolChips } from "./controls";

function linesFor(guide: GuideId, w: number, h: number): Line[] {
  if (guide === "tercios") return thirdsLines(w, h);
  if (guide === "aurea") return goldenLines(w, h);
  if (guide === "diagonales") return diagonalLines(w, h);
  if (guide === "centro") return centerLines(w, h);
  return [];
}

/** Escena de ejemplo: horizonte en el tercio inferior y un árbol en un cruce. */
function SampleScene({ w, h }: { w: number; h: number }) {
  const horizon = h * (2 / 3);
  const treeX = w * (2 / 3);
  const s = Math.min(w, h) / 600;
  return (
    <g>
      <defs>
        <linearGradient id="cod-compose-sky" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#f2a65a" />
          <stop offset="0.7" stopColor="#f7d39a" />
          <stop offset="1" stopColor="#f9e6c4" />
        </linearGradient>
      </defs>
      <rect width={w} height={horizon} fill="url(#cod-compose-sky)" />
      <circle cx={w * 0.25} cy={horizon - 40 * s} r={46 * s} fill="#fff1d6" opacity={0.9} />
      <path d={`M0 ${horizon} Q ${w * 0.3} ${horizon - 30 * s} ${w * 0.55} ${horizon - 8 * s} T ${w} ${horizon - 20 * s} V ${h} H 0 Z`} fill="#55613d" />
      <rect y={horizon} width={w} height={h - horizon} fill="#3f4a2d" opacity={0.7} />
      <g transform={`translate(${treeX} ${horizon}) scale(${s * 2.2})`} fill="#1f2416">
        <path d="M-4 0 L-3 -40 L-12 -52 L-9 -54 L-2 -46 L-2 -58 L2 -58 L2 -46 L10 -55 L12 -52 L3 -40 L4 0 Z" />
        <circle cx={0} cy={-72} r={22} />
        <circle cx={-18} cy={-60} r={15} />
        <circle cx={18} cy={-60} r={15} />
        <circle cx={0} cy={-88} r={14} />
      </g>
    </g>
  );
}

export default function CompositionTool() {
  const uid = useId();
  const [guide, setGuide] = useState<GuideId>("tercios");
  const [ratioId, setRatioId] = useState<AspectRatioId>("3:2");
  const [rotation, setRotation] = useState<0 | 1 | 2 | 3>(0);
  const [photo, setPhoto] = useState<{ url: string; w: number; h: number } | null>(null);
  const [useOwnRatio, setUseOwnRatio] = useState(false);

  useEffect(() => () => {
    if (photo) URL.revokeObjectURL(photo.url);
  }, [photo]);

  const ratio = ASPECT_RATIOS.find((r) => r.id === ratioId)!;
  const W = 900;
  const H = photo && useOwnRatio ? (W * photo.h) / photo.w : (W * ratio.h) / ratio.w;
  const info = GUIDES.find((g) => g.id === guide)!;
  const spiral = guide === "espiral" ? goldenSpiral(W, H, rotation) : null;
  const lines = linesFor(guide, W, H);
  const crossings = guide === "tercios" || guide === "aurea" ? lines.filter((_, i) => i % 2 === 0).flatMap((v) => lines.filter((_, i) => i % 2 === 1).map((hz) => ({ x: v.x1, y: hz.y1 }))) : [];

  const onFile = (file: File | undefined) => {
    if (!file || !file.type.startsWith("image/")) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      setPhoto({ url, w: img.naturalWidth, h: img.naturalHeight });
      setUseOwnRatio(true);
    };
    img.src = url;
  };

  return (
    <div className="cod-tool">
      <div className="cod-compose">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Guía: ${info.label}`} style={{ aspectRatio: `${W} / ${H}` }}>
          <defs>
            <clipPath id={`${uid}-clip`}>
              <rect width={W} height={H} />
            </clipPath>
          </defs>
          <g clipPath={`url(#${uid}-clip)`}>
            {photo ? <image href={photo.url} width={W} height={H} preserveAspectRatio="xMidYMid slice" /> : <SampleScene w={W} h={H} />}
            <g stroke="#fff" strokeWidth={2} fill="none" style={{ filter: "drop-shadow(0 0 2px rgba(0,0,0,.8))" }}>
              {lines.map((l, i) => (
                <line key={i} x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} strokeOpacity={guide === "diagonales" && i > 1 ? 0.7 : 0.95} />
              ))}
              {spiral ? <path d={spiral.d} strokeWidth={2.5} /> : null}
            </g>
            {crossings.map((c, i) => (
              <circle key={i} cx={c.x} cy={c.y} r={9} fill="none" stroke="#e11d2e" strokeWidth={3} />
            ))}
            {spiral ? <circle cx={spiral.eye.x} cy={spiral.eye.y} r={10} fill="none" stroke="#e11d2e" strokeWidth={3} /> : null}
          </g>
        </svg>
      </div>

      <div className="cod-tool__panel">
        <div className="cod-tool__controls">
          <ToolChips label="Guía" options={GUIDES} value={guide} onChange={setGuide} />
          {guide === "espiral" ? (
            <button type="button" className="cod-btn cod-btn--secondary cod-btn--sm" onClick={() => setRotation(((rotation + 1) % 4) as 0 | 1 | 2 | 3)}>
              Girar la espiral
            </button>
          ) : null}
          <ToolChips
            label="Formato"
            options={[...(photo ? [{ id: "propio" as const, label: "El de mi foto" }] : []), ...ASPECT_RATIOS]}
            value={photo && useOwnRatio ? "propio" : ratioId}
            onChange={(id) => {
              if (id === "propio") setUseOwnRatio(true);
              else {
                setUseOwnRatio(false);
                setRatioId(id);
              }
            }}
          />
          <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem" }}>
            <label className="cod-btn cod-btn--primary cod-btn--sm cod-compose__file">
              Cargar una foto mía
              <input type="file" accept="image/*" onChange={(e) => onFile(e.target.files?.[0])} />
            </label>
            {photo ? (
              <button type="button" className="cod-btn cod-btn--ghost cod-btn--sm" onClick={() => { setPhoto(null); setUseOwnRatio(false); }}>
                Volver a la escena de ejemplo
              </button>
            ) : null}
          </div>
          <p className="cod-tool-slider__hint">Tu foto no se sube a ningún lado: se ve sólo en este navegador.</p>
        </div>
        <div className="cod-tool__controls">
          <p className="cod-tool__note" style={{ borderTop: 0, paddingTop: 0 }}>
            <strong>{info.label}.</strong> {info.text}
          </p>
          {crossings.length ? <p className="cod-tool-slider__hint">Los círculos rojos marcan los puntos fuertes del cuadro.</p> : null}
        </div>
      </div>
    </div>
  );
}
