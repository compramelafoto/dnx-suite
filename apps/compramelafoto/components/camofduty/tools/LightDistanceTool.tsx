"use client";

import { useId, useState } from "react";
import { formatDistance } from "@/lib/camofduty/tools/depth-of-field-tool";
import { relativeIntensity, stopsLostByDistance } from "@/lib/camofduty/tools/optics";
import { ToolSlider, ToolStat, formatNumber, logSteps, nearestIndex } from "./controls";
import { Figure } from "./figures";
import { SPRITES } from "@/lib/camofduty/tools/photo-assets";
import { Cutout } from "./photo";

const LIGHT = logSteps(0.5, 8, 30);
const BEHIND = logSteps(0.3, 10, 30);

export default function LightDistanceTool() {
  const uid = useId();
  const [lightI, setLightI] = useState(nearestIndex(LIGHT, 1));
  const [behindI, setBehindI] = useState(nearestIndex(BEHIND, 2));
  const light = LIGHT[lightI];
  const behind = BEHIND[behindI];
  const bgStops = stopsLostByDistance(light, light + behind);
  const subjectPct = relativeIntensity(light) * 100;

  /* Diagrama de costado: luz a la izquierda, sujeto, pared de fondo. */
  const W = 1000;
  const H = 360;
  const GROUND = 320;
  const total = light + behind;
  const sx = (W - 160) / Math.max(4, total * 1.05);
  const lightX = 80;
  const subjectX = lightX + light * sx;
  const wallX = Math.min(W - 30, subjectX + behind * sx);
  const sy = Math.min(sx, 140);
  const wallGray = Math.round(235 * Math.max(0.06, 2 ** -bgStops));

  return (
    <div className="cod-tool">
      <div className="cod-tool__stage">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`El fondo queda ${formatNumber(bgStops, 1)} pasos más oscuro que el sujeto`}>
          <defs>
            <radialGradient id={`${uid}-beam`} cx={lightX} cy={GROUND - 1.6 * sy} r={W} gradientUnits="userSpaceOnUse">
              <stop offset="0" stopColor="#fff6d0" stopOpacity="0.9" />
              <stop offset={Math.min(0.95, (light * sx) / W)} stopColor="#fff6d0" stopOpacity="0.35" />
              <stop offset="1" stopColor="#fff6d0" stopOpacity="0.05" />
            </radialGradient>
          </defs>
          <rect width={W} height={H} fill="#2a2a33" />
          <rect x={wallX} y={0} width={W - wallX} height={GROUND} fill={`rgb(${wallGray},${wallGray},${wallGray})`} />
          <polygon points={`${lightX},${GROUND - 1.6 * sy} ${W},${GROUND - 1.6 * sy - 260} ${W},${GROUND}`} fill={`url(#${uid}-beam)`} />
          <line x1={0} x2={W} y1={GROUND} y2={GROUND} stroke="#9a9aa6" strokeWidth={2} />
          {/* Luz en su pie */}
          <line x1={lightX} x2={lightX} y1={GROUND} y2={GROUND - 1.6 * sy} stroke="#cfcfd8" strokeWidth={3} />
          <rect x={lightX - 14} y={GROUND - 1.6 * sy - 12} width={24} height={24} rx={4} fill="#ffe27a" />
          <Figure kind="persona" x={subjectX} ground={GROUND} pxPerM={sy} heightM={1.75} className="cod-light-subject" />
          <text x={(lightX + subjectX) / 2} y={GROUND + 28} textAnchor="middle" className="cod-diagram-text" style={{ fill: "#d6d6de" }}>
            {formatDistance(light)}
          </text>
          <text x={(subjectX + wallX) / 2} y={GROUND + 28} textAnchor="middle" className="cod-diagram-text" style={{ fill: "#d6d6de" }}>
            {formatDistance(behind)}
          </text>
          <text x={W - 16} y={36} textAnchor="end" className="cod-diagram-text" style={{ fill: wallGray > 120 ? "#15151b" : "#f4f4f5", fontWeight: 600 }}>
            Fondo: −{formatNumber(bgStops, 1)} pasos
          </text>
        </svg>
        <figure className="cod-dof-preview" style={{ margin: 0 }}>
          <svg viewBox="0 0 480 640" role="img" aria-label={`Foto: el fondo queda ${formatNumber(bgStops, 1)} pasos más oscuro`}>
            <defs>
              <radialGradient id={`${uid}-wall`} cx="0.42" cy="0.4" r="0.85">
                <stop offset="0" stopColor="#b9b6b0" />
                <stop offset="1" stopColor="#6f6c68" />
              </radialGradient>
              <linearGradient id={`${uid}-key`} x1="0" x2="1" y1="0" y2="0">
                <stop offset="0" stopColor="#fff" stopOpacity="0.18" />
                <stop offset="0.55" stopColor="#fff" stopOpacity="0" />
                <stop offset="1" stopColor="#000" stopOpacity="0.22" />
              </linearGradient>
            </defs>
            {/* Fondo de estudio: se oscurece según los pasos que pierde la luz al llegar hasta él. */}
            <g style={{ filter: `brightness(${Math.max(0.04, 2 ** -bgStops)})` }}>
              <rect width={480} height={640} fill={`url(#${uid}-wall)`} />
            </g>
            <Cutout sprite={SPRITES.hombre} x={240} footY={620} heightPx={590} shadow={false} />
            <rect width={480} height={640} fill={`url(#${uid}-key)`} style={{ mixBlendMode: "soft-light" }} />
          </svg>
          <figcaption>Así queda la foto con la exposición medida sobre el sujeto: el fondo gris pierde {formatNumber(bgStops, 1)} pasos.</figcaption>
        </figure>
      </div>

      <div className="cod-tool__panel">
        <div className="cod-tool__controls">
          <ToolSlider id={`${uid}-l`} label="Distancia de la luz al sujeto" valueText={formatDistance(light)} index={lightI} count={LIGHT.length} onChange={setLightI} />
          <ToolSlider id={`${uid}-b`} label="Distancia del sujeto al fondo" valueText={formatDistance(behind)} index={behindI} count={BEHIND.length} onChange={setBehindI} />
        </div>
        <div className="cod-tool__results" aria-live="polite">
          <ToolStat label="El fondo queda" value={`${formatNumber(bgStops, 1)} pasos más oscuro`} tone="accent" />
          <ToolStat label="Luz que llega al fondo" value={`${Math.round(100 * 2 ** -bgStops)} % de la del sujeto`} />
          <ToolStat label="Luz sobre el sujeto (vs. a 1 m)" value={`${subjectPct >= 10 ? Math.round(subjectPct) : formatNumber(subjectPct, 1)} %`} />
          <ToolStat label="Si la alejás al doble" value="−2 pasos (¼ de la luz)" />
          <p className="cod-tool__note">
            Regla rápida: al duplicar la distancia, la luz cae a la cuarta parte. Para oscurecer el fondo, acercá la luz al sujeto y alejá al sujeto del fondo. Para iluminar parejo, alejá la luz.
          </p>
        </div>
      </div>
    </div>
  );
}
