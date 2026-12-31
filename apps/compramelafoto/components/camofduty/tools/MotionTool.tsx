"use client";

import { useId, useState } from "react";
import { SHUTTER_PRESETS } from "@/lib/simulator/camera-types";
import { formatDistance } from "@/lib/camofduty/tools/depth-of-field-tool";
import { shutterLabel, shutterSeconds } from "@/lib/camofduty/tools/exposure-triangle";
import { MOVING_SUBJECTS, equivalentFocal, handheldMinSeconds, motionBlur } from "@/lib/camofduty/tools/optics";
import { ToolChips, ToolSlider, ToolStat, formatNumber, logSteps, nearestIndex } from "./controls";
import { BACKGROUNDS as PHOTOS, SPRITES, backgroundZoom } from "@/lib/camofduty/tools/photo-assets";
import { Cutout, PhotoBackground } from "./photo";

const FOCALS = [16, 24, 35, 50, 85, 135, 200, 300, 400];
const DISTANCES = logSteps(1, 100, 36);
const STABILIZER = [
  { id: "0", label: "Sin estabilizador" },
  { id: "3", label: "3 pasos" },
  { id: "5", label: "5 pasos" },
] as const;

/** Nombre del tiempo de la escala más parecido (por debajo) a `seconds`. */
function nearestShutterLabel(seconds: number): string {
  if (!Number.isFinite(seconds)) return "cualquiera";
  let best = 0;
  for (let i = 0; i < SHUTTER_PRESETS.length; i++) if (shutterSeconds(i) <= seconds * 1.12) best = i;
  return shutterLabel(best);
}

export default function MotionTool() {
  const uid = useId();
  const [subjectId, setSubjectId] = useState<(typeof MOVING_SUBJECTS)[number]["id"]>("bici");
  const [focalI, setFocalI] = useState(FOCALS.indexOf(50));
  const [distI, setDistI] = useState(nearestIndex(DISTANCES, 8));
  const [shutterI, setShutterI] = useState(18); // 1/125
  const [stab, setStab] = useState<(typeof STABILIZER)[number]["id"]>("0");

  const subject = MOVING_SUBJECTS.find((s) => s.id === subjectId)!;
  const focal = FOCALS[focalI];
  const dist = DISTANCES[distI];
  const t = shutterSeconds(shutterI);
  const m = motionBlur({ subjectKmh: subject.kmh, distanceM: dist, realFocalMm: focal, sensorId: "FULL_FRAME", shutterSeconds: t });
  const handheld = handheldMinSeconds(equivalentFocal(focal, "FULL_FRAME"), Number(stab));
  const frozen = t <= m.freezeSeconds;
  const shakes = t > handheld;

  /* Vista previa: la foto completa (avenida) y un detalle al 100 %. */
  const W = 720;
  const H = 480;
  const frameWidthM = (36 * dist) / focal;
  const pxPerM = W / frameWidthM;
  const sprite = SPRITES[subject.sprite];
  const heightPx = sprite.heightM * pxPerM;
  const cameraHeightM = 1.2;
  const footY = H / 2 + cameraHeightM * pxPerM;
  const streak = (subject.kmh / 3.6) * t * pxPerM;
  const hfov = 2 * Math.atan(36 / (2 * focal)) * (180 / Math.PI);
  // Detalle al 100 %: el recorte a la escala real de una foto de 6000 px de ancho.
  const photoPxPerM = 6000 / frameWidthM;
  const detailH = sprite.heightM * photoPxPerM;
  const detailW = (detailH * sprite.width) / sprite.height;

  return (
    <div className="cod-tool">
      <div className="cod-tool__stage">
        <figure className="cod-dof-preview" style={{ margin: 0 }}>
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={frozen ? "El sujeto sale congelado" : "El sujeto sale barrido"}>
            <defs>
              <clipPath id={`${uid}-clip`}>
                <rect width={W} height={H} />
              </clipPath>
              <filter id={`${uid}-motion`} x="-80%" y="-5%" width="260%" height="110%">
                <feGaussianBlur stdDeviation={`${Math.min(300, streak) / 3} 0`} />
              </filter>
            </defs>
            <g clipPath={`url(#${uid}-clip)`}>
              <PhotoBackground photo={PHOTOS.avenida} frameW={W} frameH={H} horizonY={H / 2} zoom={backgroundZoom(PHOTOS.avenida, hfov)} id={`${uid}-bg`} />
              <Cutout sprite={sprite} x={W / 2} footY={footY} heightPx={heightPx} filter={streak > 0.8 ? `url(#${uid}-motion)` : undefined} shadow={streak <= 0.8} />
            </g>
          </svg>
          <svg viewBox="0 0 600 150" role="img" aria-label={`Detalle al 100 %: se corre ${Math.round(m.blurPx)} píxeles`} style={{ marginTop: 8 }}>
            <defs>
              <clipPath id={`${uid}-dclip`}>
                <rect width={600} height={150} />
              </clipPath>
              <filter id={`${uid}-dmotion`} x="-50%" y="-5%" width="200%" height="110%">
                <feGaussianBlur stdDeviation={`${Math.min(400, m.blurPx) / 3} 0`} />
              </filter>
            </defs>
            <g clipPath={`url(#${uid}-dclip)`}>
              <rect width={600} height={150} fill="#cfd6db" />
              <image href={sprite.src} x={300 - detailW / 2} y={-detailH * 0.02} width={detailW} height={detailH} filter={m.blurPx > 0.8 ? `url(#${uid}-dmotion)` : undefined} />
              <rect x={6} y={6} width={250} height={24} rx={4} fill="#dfe6ea" opacity={0.92} />
              <text x={12} y={23} className="cod-diagram-text cod-diagram-text--strong">Detalle al 100 %</text>
            </g>
          </svg>
          <figcaption>
            Ilustración: en {shutterLabel(shutterI)} el sujeto avanza {formatDistance((subject.kmh / 3.6) * t)} y en la foto se corre {Math.round(m.blurPx)} px (de 6000).
          </figcaption>
        </figure>

        <div className="cod-tool__results" aria-live="polite">
          <ToolStat label="Movimiento del sujeto" value={frozen ? "Congelado" : "Barrido"} tone={frozen ? "accent" : "warn"} />
          <ToolStat label="Corrimiento en la foto" value={`${Math.round(m.blurPx)} px`} />
          <ToolStat label="Tiempo para congelarlo" value={nearestShutterLabel(m.freezeSeconds)} />
          <ToolStat label="Tiempo más largo a pulso" value={nearestShutterLabel(handheld)} tone={shakes ? "warn" : undefined} />
          <p className="cod-tool__note">
            {shakes
              ? `Con ${shutterLabel(shutterI)} y ${focal} mm la foto puede salir movida por el pulso: apoyá la cámara, usá trípode o acortá el tiempo.`
              : "A pulso, este tiempo es seguro para esta focal."}{" "}
            {frozen
              ? "El sujeto queda nítido."
              : "Si querés congelarlo, acortá el tiempo, alejate o usá una focal más corta; si querés transmitir sensación de movimiento, probá un barrido siguiendo al sujeto con la cámara."}
          </p>
        </div>
      </div>

      <div className="cod-tool__panel">
        <div className="cod-tool__controls">
          <ToolChips label="Qué se mueve" options={MOVING_SUBJECTS.map((s) => ({ id: s.id, label: s.label, title: `${s.kmh} km/h` }))} value={subjectId} onChange={setSubjectId} />
          <ToolSlider id={`${uid}-t`} label="Tiempo de exposición" valueText={shutterLabel(shutterI)} index={shutterI} count={SHUTTER_PRESETS.length} onChange={setShutterI} />
          <ToolSlider id={`${uid}-d`} label="Distancia al sujeto" valueText={formatDistance(dist)} index={distI} count={DISTANCES.length} onChange={setDistI} hint={`Cruza el encuadre a ${subject.kmh} km/h (${formatNumber(subject.kmh / 3.6, 1)} m por segundo)`} />
          <ToolSlider id={`${uid}-f`} label="Focal (full frame)" valueText={`${focal} mm`} index={focalI} count={FOCALS.length} onChange={setFocalI} />
          <ToolChips label="Estabilizador" options={STABILIZER} value={stab} onChange={setStab} />
        </div>
        <div className="cod-tool__controls">
          <p className="cod-tool__note" style={{ borderTop: 0, paddingTop: 0 }}>
            <strong>Regla a pulso:</strong> el tiempo no debería ser más largo que 1 / focal equivalente. Con {focal} mm, 1/{focal} s. Cada paso de estabilizador duplica ese tiempo, pero sólo frena el temblor de tus manos: no congela lo que se mueve delante de la cámara.
          </p>
        </div>
      </div>
    </div>
  );
}
