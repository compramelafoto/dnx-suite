"use client";

import { useId, useState } from "react";
import { SHUTTER_PRESETS } from "@/lib/simulator/camera-types";
import { formatDistance } from "@/lib/camofduty/tools/depth-of-field-tool";
import { shutterLabel, shutterSeconds } from "@/lib/camofduty/tools/exposure-triangle";
import { MOVING_SUBJECTS, equivalentFocal, handheldMinSeconds, motionBlur } from "@/lib/camofduty/tools/optics";
import { ToolChips, ToolSlider, ToolStat, formatNumber, logSteps, nearestIndex } from "./controls";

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

  /* Tira de la foto: el sujeto se dibuja repetido a lo largo de su recorrido. */
  const W = 600;
  const H = 220;
  // En el dibujo el ciclista mide ~110 px para ~1,75 m: el recorrido se dibuja a esa escala.
  const travelM = (subject.kmh / 3.6) * t;
  const travel = Math.min(W * 0.9, travelM * (110 / 1.75));
  const copies = Math.max(1, Math.min(24, Math.round(travel / 3)));
  const startX = W / 2 - travel / 2;
  // Detalle al 100 %: una rueda de 66 cm dibujada a la escala real de la foto (6000 px de ancho).
  const photoPxPerM = 6000 / ((36 * dist) / focal);
  const wheelR = (0.66 / 2) * photoPxPerM;
  const detailCopies = Math.max(1, Math.min(30, Math.round(m.blurPx / 3)));

  return (
    <div className="cod-tool">
      <div className="cod-tool__stage">
        <figure className="cod-dof-preview" style={{ margin: 0 }}>
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={frozen ? "El sujeto sale congelado" : "El sujeto sale barrido"}>
            <rect width={W} height={H} fill="#dfe6ea" />
            <rect y={H * 0.72} width={W} height={H * 0.28} fill="#9a9a9a" />
            {Array.from({ length: copies }, (_, k) => {
              const x = copies === 1 ? W / 2 : startX + (travel * k) / (copies - 1);
              return (
                <g key={k} transform={`translate(${x} ${H * 0.72})`} opacity={copies === 1 ? 1 : 1.6 / copies + 0.04}>
                  <circle cx={-26} cy={-18} r={17} fill="none" stroke="#15151b" strokeWidth={4} />
                  <circle cx={30} cy={-18} r={17} fill="none" stroke="#15151b" strokeWidth={4} />
                  <path d="M-26 -18 L0 -48 L30 -18 M0 -48 L-6 -18 L-26 -18 M-6 -18 L22 -50" stroke="#15151b" strokeWidth={4} fill="none" />
                  <circle cx={6} cy={-92} r={9} fill="#15151b" />
                  <path d="M0 -82 L16 -58 L22 -50 L18 -48 L4 -62 L-6 -48 L-10 -50 L-4 -66 Z" fill="#15151b" />
                </g>
              );
            })}
          </svg>
          <svg viewBox="0 0 600 150" role="img" aria-label={`Detalle al 100 %: la rueda se corre ${Math.round(m.blurPx)} píxeles`} style={{ marginTop: 8 }}>
            <rect width={600} height={150} fill="#dfe6ea" />
            {Array.from({ length: detailCopies }, (_, k) => (
              <circle
                key={k}
                cx={300 - wheelR * 0.3 - Math.min(m.blurPx, 400) / 2 + (detailCopies === 1 ? Math.min(m.blurPx, 400) / 2 : (Math.min(m.blurPx, 400) * k) / (detailCopies - 1))}
                cy={75 + wheelR - 60}
                r={wheelR}
                fill="none"
                stroke="#15151b"
                strokeWidth={Math.max(3, wheelR * 0.06)}
                opacity={detailCopies === 1 ? 1 : 1.6 / detailCopies + 0.03}
              />
            ))}
            <rect x={6} y={6} width={330} height={24} rx={4} fill="#dfe6ea" opacity={0.92} />
            <text x={12} y={23} className="cod-diagram-text cod-diagram-text--strong">Detalle al 100 % (borde de la rueda)</text>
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
