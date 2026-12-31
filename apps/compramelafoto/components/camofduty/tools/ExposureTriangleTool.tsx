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
import { BACKGROUNDS as PHOTOS, SPRITES } from "@/lib/camofduty/tools/photo-assets";
import { Cutout, PhotoBackground } from "./photo";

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
  const bgBlur = Math.min(10, 18 / n);
  // Bici a 20 km/h; en la vista previa el ciclista mide ~170 px para 1,75 m.
  const streak = Math.min(260, (20 / 3.6) * t * (170 / 1.75));
  const grain = Math.min(0.55, Math.max(0, Math.log2(iso / 200) * 0.07));
  const place = sceneEv >= 11 ? "avenida" : sceneEv >= 7 ? "living" : "noche";
  const photo = PHOTOS[place];

  return (
    <div className="cod-tool">
      <div className="cod-tool__stage">
        <figure className="cod-dof-preview" style={{ margin: 0 }}>
          <svg viewBox="0 0 720 480" role="img" aria-label={`Vista previa: ${offsetText(offset)}`}>
            <defs>
              <clipPath id={`${uid}-clip`}>
                <rect width={720} height={480} />
              </clipPath>
              <filter id={`${uid}-motion`} x="-60%" y="-5%" width="220%" height="110%">
                <feGaussianBlur stdDeviation={`${streak / 6} 0`} />
              </filter>
              <filter id={`${uid}-grain`}>
                <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="3" />
                <feColorMatrix type="saturate" values="0" />
              </filter>
            </defs>
            <g clipPath={`url(#${uid}-clip)`}>
              <g style={{ filter: `brightness(${brightness})` }}>
                <PhotoBackground photo={photo} frameW={720} frameH={480} horizonY={photo.horizon * 480} blurPx={bgBlur} id={`${uid}-bg`} />
                {/* Las personas toman el color de la luz del lugar. */}
                <g style={{ filter: place === "noche" ? "brightness(0.78) sepia(0.35) saturate(1.1)" : place === "living" ? "brightness(0.85) sepia(0.15)" : undefined }}>
                {place === "living" ? (
                  <Cutout sprite={SPRITES.mujer} x={360} footY={455} heightPx={330} />
                ) : (
                  <>
                    <Cutout sprite={SPRITES.ciclista} x={230} footY={430} heightPx={170} filter={streak > 1.5 ? `url(#${uid}-motion)` : undefined} shadow={streak <= 1.5} />
                    <Cutout sprite={SPRITES.hombre} x={560} footY={460} heightPx={270} />
                  </>
                )}
                </g>
              </g>
              <rect x={0} y={0} width={720} height={480} filter={`url(#${uid}-grain)`} opacity={grain} style={{ mixBlendMode: "overlay" }} />
            </g>
          </svg>
          <figcaption>
            Vista previa: el brillo sigue a la exposición, el fondo al diafragma, lo que se mueve al tiempo y el grano al ISO.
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
