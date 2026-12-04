"use client";

import { useId, useState } from "react";
import { formatDistance } from "@/lib/camofduty/tools/depth-of-field-tool";
import { equivalentFocal, fieldOfView, focalFamily } from "@/lib/camofduty/tools/optics";
import { TOOL_SENSORS, cropFactor, getToolSensor, type ToolSensorId } from "@/lib/camofduty/tools/sensors";
import { ToolChips, ToolSlider, ToolStat, formatNumber, logSteps, nearestIndex } from "./controls";
import { BACKGROUNDS as PHOTOS, SPRITES, backgroundZoom } from "@/lib/camofduty/tools/photo-assets";
import { Cutout, PhotoBackground } from "./photo";

/** Focales reales del objetivo (mm). */
const FOCALS = [4, 5, 6, 7, 8, 10, 12, 14, 16, 18, 20, 24, 28, 35, 40, 50, 60, 70, 85, 100, 135, 150, 200, 300, 400, 600];
const DISTANCES = logSteps(0.5, 50, 40);

export default function FieldOfViewTool() {
  const uid = useId();
  const [sensorId, setSensorId] = useState<ToolSensorId>("FULL_FRAME");
  const [focalI, setFocalI] = useState(FOCALS.indexOf(50));
  const [distI, setDistI] = useState(nearestIndex(DISTANCES, 3));
  const focal = FOCALS[focalI];
  const dist = DISTANCES[distI];
  const fov = fieldOfView(focal, sensorId, dist);
  const eq = equivalentFocal(focal, sensorId);
  const sensor = getToolSensor(sensorId);

  /* Vista desde arriba: cámara abajo al centro, el abanico hacia arriba. */
  const W = 600;
  const H = 360;
  const camX = W / 2;
  const camY = H - 30;
  const reach = 280;
  const fan = (deg: number, r: number) => {
    const a = (deg / 2) * (Math.PI / 180);
    const dx = Math.sin(a) * r;
    const dy = Math.cos(a) * r;
    return `M ${camX} ${camY} L ${camX - dx} ${camY - dy} A ${r} ${r} 0 0 1 ${camX + dx} ${camY - dy} Z`;
  };

  /* Encuadre: qué entra a esa distancia, con una persona de 1,75 m como referencia. */
  const FW = 720;
  const FH = (FW * sensor.heightMm) / sensor.widthMm;
  const pxPerM = FW / fov.widthAtDistanceM;
  const personPx = 1.75 * pxPerM;
  // Si la persona no entra entera, la cámara apunta a la cara (como en un retrato).
  const topY = personPx <= FH * 0.95 ? FH / 2 - personPx / 2 : FH * 0.06;
  const shot =
    personPx > FH * 3 ? "Primerísimo primer plano (detalle de la cara)" :
    personPx > FH * 1.8 ? "Primer plano" :
    personPx > FH * 1.25 ? "Plano medio" :
    personPx > FH * 0.95 ? "Plano americano / tres cuartos" :
    personPx > FH * 0.6 ? "Plano entero (cuerpo completo)" :
    "Plano general: la persona es parte del lugar";

  return (
    <div className="cod-tool">
      <div className="cod-tool__stage">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Ángulo de visión horizontal de ${Math.round(fov.horizontalDeg)} grados`}>
          <path d={fan(180, reach)} fill="none" className="cod-diagram-line" strokeDasharray="3 5" />
          <path d={fan(fov.horizontalDeg, reach)} fill="rgba(225,29,46,0.16)" stroke="#e11d2e" strokeWidth={1.5} />
          <line x1={camX} y1={camY} x2={camX} y2={camY - reach - 10} className="cod-diagram-line" strokeDasharray="4 4" />
          <rect x={camX - 14} y={camY - 4} width={28} height={18} rx={3} className="cod-diagram-ink" />
          <rect x={camX - 7} y={camY - 12} width={14} height={9} className="cod-diagram-ink" />
          <text x={camX} y={camY - reach / 2.2} textAnchor="middle" className="cod-diagram-text cod-diagram-text--accent" style={{ fontSize: 28 }}>
            {Math.round(fov.horizontalDeg)}°
          </text>
          <text x={16} y={28} className="cod-diagram-text cod-diagram-text--strong">
            Vista desde arriba · ángulo horizontal
          </text>
          <text x={16} y={50} className="cod-diagram-text">
            {focal} mm en {sensor.label} = {Math.round(eq)} mm equivalentes
          </text>
        </svg>

        <figure className="cod-dof-preview" style={{ margin: 0 }}>
          <svg viewBox={`0 0 ${FW} ${FH}`} role="img" aria-label={`Encuadre a ${formatDistance(dist)}: ${shot}`}>
            <defs>
              <clipPath id={`${uid}-clip`}>
                <rect width={FW} height={FH} />
              </clipPath>
            </defs>
            <g clipPath={`url(#${uid}-clip)`}>
              {/* Cámara a 1,5 m de altura: el horizonte queda a la altura del ojo. */}
              <PhotoBackground
                photo={PHOTOS.parque}
                frameW={FW}
                frameH={FH}
                horizonY={topY + (1.75 - 1.5) * pxPerM}
                zoom={backgroundZoom(PHOTOS.parque, fov.horizontalDeg)}
                blurPx={Math.min(6, 1.2 * (eq / 50))}
                id={`${uid}-bg`}
              />
              <Cutout sprite={SPRITES.hombre} x={FW / 2} footY={topY + personPx} heightPx={personPx} />
            </g>
          </svg>
          <figcaption>
            A {formatDistance(dist)} entra una franja de {formatDistance(fov.widthAtDistanceM)} × {formatDistance(fov.heightAtDistanceM)} · {shot}
          </figcaption>
        </figure>
      </div>

      <div className="cod-tool__panel">
        <div className="cod-tool__controls">
          <ToolChips label="Sensor" options={TOOL_SENSORS.map((s) => ({ id: s.id, label: s.label, title: s.hint }))} value={sensorId} onChange={setSensorId} />
          <ToolSlider id={`${uid}-f`} label="Focal real del objetivo" valueText={`${focal} mm`} index={focalI} count={FOCALS.length} onChange={setFocalI} hint={focalFamily(eq)} />
          <ToolSlider id={`${uid}-d`} label="Distancia a la persona" valueText={formatDistance(dist)} index={distI} count={DISTANCES.length} onChange={setDistI} />
        </div>
        <div className="cod-tool__results" aria-live="polite">
          <ToolStat label="Focal equivalente full frame" value={`${Math.round(eq)} mm`} tone="accent" />
          <ToolStat label="Factor de recorte" value={`× ${formatNumber(cropFactor(sensor), 2)}`} />
          <ToolStat label="Ángulo horizontal" value={`${formatNumber(fov.horizontalDeg, 1)}°`} />
          <ToolStat label="Ángulo vertical" value={`${formatNumber(fov.verticalDeg, 1)}°`} />
          <ToolStat label="Ángulo diagonal" value={`${formatNumber(fov.diagonalDeg, 1)}°`} />
          <ToolStat label="Sensor" value={`${formatNumber(sensor.widthMm, 1)} × ${formatNumber(sensor.heightMm, 1)} mm`} />
          <p className="cod-tool__note">
            La focal no cambia la perspectiva: la perspectiva la da la distancia. Con una focal larga desde lejos, el fondo parece más cerca del sujeto; con un gran angular de cerca, lo cercano se agranda.
          </p>
        </div>
      </div>
    </div>
  );
}
