"use client";

import { useId, useState } from "react";
import { LIGHT_SOURCES, colorCast, describeCast, kelvinToRgb } from "@/lib/camofduty/tools/optics";
import { ToolChips, ToolSlider, ToolStat } from "./controls";
import { Figure } from "./figures";

const KELVINS = Array.from({ length: 49 }, (_, i) => 2000 + i * 200); // 2000–11600 K
const WB_PRESETS = [
  { id: "3200", label: "Tungsteno 3200 K" },
  { id: "4000", label: "Fluorescente 4000 K" },
  { id: "5600", label: "Luz día 5600 K" },
  { id: "6500", label: "Nublado 6500 K" },
  { id: "7500", label: "Sombra 7500 K" },
] as const;

const rgb = (c: readonly number[]) => `rgb(${c.map((v) => Math.round(v)).join(",")})`;

export default function ColorTemperatureTool() {
  const uid = useId();
  const [sourceId, setSourceId] = useState<(typeof LIGHT_SOURCES)[number]["id"]>("tungsteno");
  const [wbI, setWbI] = useState(KELVINS.indexOf(5600));
  const scene = LIGHT_SOURCES.find((s) => s.id === sourceId)!.kelvin;
  const wb = KELVINS[wbI];
  const cast = colorCast(scene, wb);
  // Matriz que multiplica cada canal por la dominante (la foto "vista" por la cámara).
  const m = cast.map((c) => (c / 255).toFixed(3));

  return (
    <div className="cod-tool">
      <div className="cod-tool__stage">
        <figure className="cod-dof-preview" style={{ margin: 0 }}>
          <svg viewBox="0 0 480 320" role="img" aria-label={describeCast(scene, wb)}>
            <defs>
              <filter id={`${uid}-wb`} colorInterpolationFilters="sRGB">
                <feColorMatrix type="matrix" values={`${m[0]} 0 0 0 0  0 ${m[1]} 0 0 0  0 0 ${m[2]} 0 0  0 0 0 1 0`} />
              </filter>
            </defs>
            <g filter={`url(#${uid}-wb)`}>
              <rect width={480} height={320} fill="#ece6dc" />
              <rect y={230} width={480} height={90} fill="#b48a62" />
              <rect x={40} y={60} width={120} height={150} fill="#3f6fa8" />
              <rect x={52} y={72} width={96} height={126} fill="#9cc2e6" />
              <circle cx={400} cy={90} r={36} fill="#d84f3f" />
              <Figure kind="persona" x={260} ground={300} pxPerM={140} heightM={1.75} className="cod-wb-subject" />
              {/* Tarjeta gris y blanca de referencia */}
              <rect x={360} y={190} width={80} height={60} fill="#808080" stroke="#fff" strokeWidth={6} />
            </g>
          </svg>
          <figcaption>Así sale la foto con el balance elegido. La tarjeta gris tiene que verse neutra cuando el balance coincide con la luz.</figcaption>
        </figure>

        <div className="cod-tool__results" aria-live="polite">
          <ToolStat label="Luz de la escena" value={`${scene} K`} />
          <ToolStat label="Balance de la cámara" value={`${wb} K`} />
          <div style={{ gridColumn: "1 / -1" }}>
            <div
              aria-hidden="true"
              style={{
                height: 18,
                borderRadius: 999,
                background: `linear-gradient(90deg, ${[2000, 3000, 4000, 5000, 6000, 7500, 9000, 11600].map((k) => rgb(kelvinToRgb(k))).join(",")})`,
                position: "relative",
              }}
            >
              <span style={{ position: "absolute", left: `${((scene - 2000) / 9600) * 100}%`, top: -6, width: 4, height: 30, marginLeft: -2, background: "#fff", borderRadius: 2 }} title="Luz" />
              <span style={{ position: "absolute", left: `${((wb - 2000) / 9600) * 100}%`, top: -6, width: 4, height: 30, marginLeft: -2, background: "#e11d2e", borderRadius: 2 }} title="Balance" />
            </div>
            <p className="cod-tool-slider__hint" style={{ marginTop: 8 }}>
              Blanco: la luz real · Rojo: el balance de la cámara
            </p>
          </div>
          <p className="cod-tool__note">
            <strong>{describeCast(scene, wb)}</strong> Para corregir, llevá el balance al mismo número que la luz, o usá el balance personalizado midiendo una tarjeta gris.
          </p>
        </div>
      </div>

      <div className="cod-tool__panel">
        <div className="cod-tool__controls">
          <ToolChips label="Luz de la escena" options={LIGHT_SOURCES.map((s) => ({ id: s.id, label: s.label, title: `${s.kelvin} K` }))} value={sourceId} onChange={setSourceId} />
        </div>
        <div className="cod-tool__controls">
          <ToolSlider id={`${uid}-wb`} label="Balance de blancos de la cámara" valueText={`${wb} K`} index={wbI} count={KELVINS.length} onChange={setWbI} />
          <ToolChips
            label="Preajustes"
            options={WB_PRESETS}
            value={(WB_PRESETS.find((p) => Number(p.id) === wb)?.id ?? "") as (typeof WB_PRESETS)[number]["id"]}
            onChange={(id) => setWbI(KELVINS.indexOf(Number(id)))}
          />
          <button type="button" className="cod-btn cod-btn--secondary cod-btn--sm" onClick={() => setWbI(KELVINS.reduce((b, k, i) => (Math.abs(k - scene) < Math.abs(KELVINS[b] - scene) ? i : b), 0))}>
            Corregir el balance
          </button>
        </div>
      </div>
    </div>
  );
}
