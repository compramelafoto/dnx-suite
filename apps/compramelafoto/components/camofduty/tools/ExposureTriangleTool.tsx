"use client";

import { useId, useState } from "react";
import { APERTURE_PRESETS, ISO_PRESETS } from "@/lib/simulator/camera-types";
import {
  SCALE_LENGTH,
  SCENE_LIGHTS,
  apertureEffect,
  apertureLabel,
  changeKeepingExposure,
  exposureOffsetStops,
  isoEffect,
  isoLabel,
  settingsEv100,
  shutterEffect,
  shutterLabel,
  shutterSeconds,
  type ExposureParam,
  type ExposureSettings,
  type SceneLightId,
} from "@/lib/camofduty/tools/exposure-triangle";
import { ToolChips, ToolSlider, ToolStat, formatNumber } from "./controls";
import { Figure } from "./figures";

const COMPENSATE: readonly { id: ExposureParam | "nada"; label: string }[] = [
  { id: "shutter", label: "El tiempo" },
  { id: "aperture", label: "El diafragma" },
  { id: "iso", label: "El ISO" },
  { id: "nada", label: "Nada (veo el cambio)" },
];

/** Ajustes que dan una foto bien expuesta para la luz elegida (f/8, ISO 100 y el tiempo que corresponda). */
function startFor(ev: number): ExposureSettings {
  const apertureIndex = 15; // f/8
  const isoIndex = ev < 8 ? 9 : 0; // ISO 800 adentro y de noche
  // EV = (1 + a/3) − (−13 + s/3) − i/3  →  s = 3·(14 + a/3 − i/3 − EV)
  const s = Math.round(3 * (14 + apertureIndex / 3 - isoIndex / 3 - ev));
  return { apertureIndex, isoIndex, shutterIndex: Math.max(0, Math.min(SCALE_LENGTH.shutter - 1, s)) };
}

function offsetText(stops: number): string {
  if (Math.abs(stops) < 0.17) return "Exposición correcta";
  const n = formatNumber(Math.abs(stops), Math.abs(stops) % 1 < 0.05 ? 0 : 1);
  return stops > 0 ? `Sobreexpuesta ${n} ${Math.abs(stops) >= 1.5 ? "pasos" : "paso"}` : `Subexpuesta ${n} ${Math.abs(stops) >= 1.5 ? "pasos" : "paso"}`;
}

export default function ExposureTriangleTool() {
  const uid = useId();
  const [sceneId, setSceneId] = useState<SceneLightId>("sol");
  const sceneEv = SCENE_LIGHTS.find((s) => s.id === sceneId)!.ev;
  const [settings, setSettings] = useState<ExposureSettings>(() => startFor(15));
  const [compensate, setCompensate] = useState<ExposureParam | "nada">("shutter");
  const [warning, setWarning] = useState<string | null>(null);

  const change = (param: ExposureParam, index: number) => {
    const comp = compensate === "nada" || compensate === param ? null : compensate;
    const r = changeKeepingExposure(settings, param, index, comp);
    setSettings(r.settings);
    setWarning(
      comp && r.uncompensatedThirds !== 0
        ? `${COMPENSATE.find((c) => c.id === comp)!.label} llegó al final de su escala: no puede compensar más y la foto cambia de brillo.`
        : null,
    );
  };

  const offset = exposureOffsetStops(settings, sceneEv);
  const t = shutterSeconds(settings.shutterIndex);
  const n = APERTURE_PRESETS[settings.apertureIndex];
  const iso = ISO_PRESETS[settings.isoIndex];

  // Vista previa: brillo por la exposición, fondo por el diafragma, barrido por el tiempo y grano por el ISO.
  const brightness = Math.max(0.05, Math.min(3.2, 2 ** offset));
  const bgBlur = Math.min(7, 14 / n);
  const streak = Math.min(220, (20 / 3.6) * t * 110); // bici a 20 km/h, ~110 px por metro en el dibujo
  const grain = Math.min(0.55, Math.max(0, Math.log2(iso / 200) * 0.07));
  const night = sceneEv < 9;

  return (
    <div className="cod-tool">
      <div className="cod-tool__stage">
        <figure className="cod-dof-preview" style={{ margin: 0 }}>
          <svg viewBox="0 0 480 320" role="img" aria-label={`Vista previa: ${offsetText(offset)}`}>
            <defs>
              <filter id={`${uid}-bg`} x="-10%" y="-10%" width="120%" height="120%">
                <feGaussianBlur stdDeviation={bgBlur} />
              </filter>
              <filter id={`${uid}-motion`} x="-60%" y="-10%" width="220%" height="120%">
                <feGaussianBlur stdDeviation={`${streak / 5} 0`} />
              </filter>
              <filter id={`${uid}-grain`}>
                <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="3" />
                <feColorMatrix type="saturate" values="0" />
              </filter>
              <linearGradient id={`${uid}-sky`} x1="0" x2="0" y1="0" y2="1">
                <stop offset="0" stopColor={night ? "#0d1730" : "#7fb2e5"} />
                <stop offset="1" stopColor={night ? "#2a2a45" : "#e2ecf2"} />
              </linearGradient>
            </defs>
            <g style={{ filter: `brightness(${brightness})` }}>
              <g filter={`url(#${uid}-bg)`}>
                <rect x={-20} y={-20} width={520} height={360} fill={`url(#${uid}-sky)`} />
                {[20, 110, 200, 300, 390].map((x, i) => (
                  <g key={x}>
                    <rect x={x} y={70 + (i % 3) * 25} width={80} height={200} fill={night ? "#3b3b52" : "#c9b8a0"} />
                    {Array.from({ length: 12 }, (_, k) => (
                      <rect
                        key={k}
                        x={x + 10 + (k % 3) * 22}
                        y={85 + (i % 3) * 25 + Math.floor(k / 3) * 34}
                        width={14}
                        height={20}
                        fill={night ? (k % 4 === 1 ? "#3a3a50" : "#f6c76b") : "#7c93a8"}
                      />
                    ))}
                  </g>
                ))}
                <rect x={-20} y={262} width={520} height={80} fill={night ? "#222230" : "#8f8f8f"} />
              </g>
              {/* Ciclista en movimiento */}
              <g filter={streak > 1 ? `url(#${uid}-motion)` : undefined}>
                <g transform="translate(140 262)" className="cod-diagram-ink">
                  <circle cx={-26} cy={-18} r={17} fill="none" stroke="#15151b" strokeWidth={4} />
                  <circle cx={30} cy={-18} r={17} fill="none" stroke="#15151b" strokeWidth={4} />
                  <path d="M-26 -18 L0 -48 L30 -18 M0 -48 L-6 -18 L-26 -18 M-6 -18 L22 -50" stroke="#15151b" strokeWidth={4} fill="none" />
                  <circle cx={6} cy={-92} r={9} />
                  <path d="M0 -82 L16 -58 L22 -50 L18 -48 L4 -62 L-6 -48 L-10 -50 L-4 -66 Z" />
                </g>
              </g>
              {/* Persona quieta, en foco */}
              <Figure kind="persona" x={330} ground={290} pxPerM={110} heightM={1.75} className="cod-dof-preview__subject" />
            </g>
            <rect x={0} y={0} width={480} height={320} filter={`url(#${uid}-grain)`} opacity={grain} style={{ mixBlendMode: "overlay" }} />
          </svg>
          <figcaption>
            Vista previa ilustrativa: el brillo sigue a la exposición, el fondo al diafragma, el ciclista al tiempo y el grano al ISO.
          </figcaption>
        </figure>

        <div className="cod-tool__results" aria-live="polite">
          <ToolStat label="Resultado" value={offsetText(offset)} tone={Math.abs(offset) < 0.17 ? "accent" : "warn"} wide />
          <ToolStat label="Valor de exposición (EV a ISO 100)" value={`${formatNumber(settingsEv100(settings), 1)} (la escena: ${sceneEv})`} />
          <div className="cod-meter" aria-hidden="true">
            <div className="cod-meter__scale">
              <span className="cod-meter__needle" style={{ left: `${50 + Math.max(-3, Math.min(3, offset)) * (50 / 3)}%` }} />
              <span>−3</span>
              <span>−2</span>
              <span>−1</span>
              <span>0</span>
              <span>+1</span>
              <span>+2</span>
              <span>+3</span>
            </div>
          </div>
          <p className="cod-tool__note">
            <strong>{apertureLabel(settings.apertureIndex)}:</strong> {apertureEffect(settings.apertureIndex)}
            <br />
            <strong>{shutterLabel(settings.shutterIndex)}:</strong> {shutterEffect(settings.shutterIndex)}
            <br />
            <strong>{isoLabel(settings.isoIndex)}:</strong> {isoEffect(settings.isoIndex)}
          </p>
          {warning ? <p className="cod-tool__warn">{warning}</p> : null}
        </div>
      </div>

      <div className="cod-tool__panel">
        <div className="cod-tool__controls">
          <ToolSlider id={`${uid}-ap`} label="Diafragma" valueText={apertureLabel(settings.apertureIndex)} index={settings.apertureIndex} count={SCALE_LENGTH.aperture} onChange={(i) => change("aperture", i)} />
          <ToolSlider id={`${uid}-t`} label="Tiempo de exposición" valueText={shutterLabel(settings.shutterIndex)} index={settings.shutterIndex} count={SCALE_LENGTH.shutter} onChange={(i) => change("shutter", i)} />
          <ToolSlider id={`${uid}-iso`} label="ISO" valueText={isoLabel(settings.isoIndex)} index={settings.isoIndex} count={SCALE_LENGTH.iso} onChange={(i) => change("iso", i)} />
          <p className="cod-tool-slider__hint">Cada lugar de las escalas es un tercio de paso, como en la cámara.</p>
        </div>
        <div className="cod-tool__controls">
          <ToolChips
            label="Luz de la escena"
            options={SCENE_LIGHTS.map((s) => ({ id: s.id, label: s.label, title: `EV ${s.ev}` }))}
            value={sceneId}
            onChange={(id) => {
              setSceneId(id);
              setSettings(startFor(SCENE_LIGHTS.find((s) => s.id === id)!.ev));
              setWarning(null);
            }}
          />
          <ToolChips label="Cuando muevo un ajuste, compensa…" options={COMPENSATE} value={compensate} onChange={(id) => { setCompensate(id); setWarning(null); }} />
        </div>
      </div>
    </div>
  );
}
