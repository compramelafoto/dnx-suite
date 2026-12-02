"use client";

import { useId, useMemo, useState } from "react";
import { APERTURE_PRESETS } from "@/lib/simulator/camera-types";
import { computeDepthOfField, formatDistance } from "@/lib/camofduty/tools/depth-of-field-tool";
import { TOOL_SENSORS, type ToolSensorId } from "@/lib/camofduty/tools/sensors";
import { focalFamily } from "@/lib/camofduty/tools/optics";
import { ToolChips, ToolSlider, ToolStat, formatNumber, logSteps, nearestIndex } from "./controls";
import { Figure, Photographer, type FigureKind } from "./figures";
import { BACKGROUNDS as PHOTOS, SPRITES, backgroundZoom, type SpriteId } from "@/lib/camofduty/tools/photo-assets";
import { Cutout, PhotoBackground } from "./photo";

const FOCALS = [14, 16, 18, 20, 24, 28, 35, 40, 50, 60, 70, 85, 100, 105, 135, 150, 200, 300, 400, 600];
const APERTURES = [1, 1.2, ...APERTURE_PRESETS];
const DISTANCES = logSteps(0.3, 50, 48);
const BACKGROUNDS = logSteps(0.5, 200, 48);

const SUBJECTS: readonly { id: SpriteId; label: string; figure: FigureKind; heightM: number }[] = [
  { id: "hombre", label: "Hombre", figure: "persona", heightM: SPRITES.hombre.heightM },
  { id: "mujer", label: "Mujer", figure: "persona", heightM: SPRITES.mujer.heightM },
  { id: "planta", label: "Planta", figure: "flor", heightM: SPRITES.planta.heightM },
];

/* Lienzo del diagrama (unidades del SVG). */
const W = 1000;
const H = 380;
const GROUND = 330;
const CAM_X = 70;
const LENS_H_M = 1.5;

function niceRange(m: number): number {
  const steps = [2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 40, 50, 60, 80, 100, 150, 200, 250];
  return steps.find((s) => s >= m) ?? 250;
}

function tickStep(range: number): number {
  const steps = [0.25, 0.5, 1, 2, 5, 10, 20, 25, 50];
  return steps.find((s) => range / s <= 10) ?? 50;
}

export default function DepthOfFieldTool() {
  const uid = useId();
  const [sensorId, setSensorId] = useState<ToolSensorId>("FULL_FRAME");
  const [focalI, setFocalI] = useState(FOCALS.indexOf(35));
  const [apertureI, setApertureI] = useState(APERTURES.indexOf(2));
  const [distI, setDistI] = useState(nearestIndex(DISTANCES, 3));
  const [bgI, setBgI] = useState(nearestIndex(BACKGROUNDS, 8));
  const [subjectId, setSubjectId] = useState<SpriteId>("mujer");

  const subject = SUBJECTS.find((s) => s.id === subjectId)!;
  const focusM = DISTANCES[distI];
  const bgM = Math.max(BACKGROUNDS[bgI], focusM + 0.2);
  const aperture = APERTURES[apertureI];
  const r = useMemo(
    () => computeDepthOfField({ sensorId, equivalentFocalMm: FOCALS[focalI], aperture, focusDistanceM: focusM, backgroundDistanceM: bgM }),
    [sensorId, focalI, aperture, focusM, bgM],
  );

  // Escalas del diagrama: horizontal según la escena, vertical acotada para que el sujeto entre.
  const rangeM = niceRange(Math.max(focusM * 2.2, Math.min(bgM * 1.08, 250), 2));
  const sx = (W - CAM_X - 30) / rangeM;
  const sy = Math.min(sx, 150);
  const X = (m: number) => CAM_X + m * sx;
  const Y = (m: number) => GROUND - m * sy;
  const vHalf = Math.atan(r.frameHeightAtFocusM / 2 / focusM);
  // Hacia dónde apunta la cámara: al centro del sujeto si entra entero; si no,
  // a la parte de arriba (la cara), como en un retrato.
  const aimHeightM =
    r.frameHeightAtFocusM >= subject.heightM * 1.05 ? subject.heightM / 2 : subject.heightM - r.frameHeightAtFocusM * 0.42;
  const coneEnd = rangeM;
  const aim = Math.atan((LENS_H_M - aimHeightM) / focusM);
  const coneTop = LENS_H_M - Math.tan(aim - vHalf) * coneEnd;
  const coneBottom = LENS_H_M - Math.tan(aim + vHalf) * coneEnd;
  const nearX = X(r.nearLimitM);
  const farX = Number.isFinite(r.farLimitM) ? Math.min(X(r.farLimitM), W) : W;
  const farOff = !Number.isFinite(r.farLimitM) || r.farLimitM > rangeM;
  const bgVisible = bgM <= rangeM;
  // Desenfoque del fondo en el diagrama (sólo orientativo) y en la vista previa (proporcional al disco real).
  const diagramBlur = r.backgroundSharp ? 0 : Math.min(10, r.backgroundBlurFraction * 900);
  const step = tickStep(rangeM);

  /* Vista previa 3:2: la cámara apunta al centro del sujeto desde la altura del ojo. */
  const PW = 720;
  const PH = 480;
  const tanHalf = Math.tan(vHalf);
  const axis = aim;
  const projY = (d: number, h: number) => PH / 2 + (Math.tan(Math.atan((LENS_H_M - h) / d) - axis) / tanHalf) * (PH / 2);
  const subjectBase = projY(focusM, 0);
  const subjectPx = subjectBase - projY(focusM, subject.heightM);
  const horizonY = projY(1e6, LENS_H_M);
  const toolHfov = 2 * Math.atan(36 / (2 * FOCALS[focalI])) * (180 / Math.PI);
  const zoom = backgroundZoom(PHOTOS.parque, toolHfov);
  // El disco de desenfoque (diámetro) pasado a la desviación de un desenfoque gaussiano.
  const previewBlur = r.backgroundSharp ? 0 : Math.min(60, (r.backgroundBlurFraction * PH) / 2.4);

  return (
    <div className="cod-tool">
      <div className="cod-tool__stage">
        <svg viewBox={`0 0 ${W} ${H}`} className="cod-dof-diagram" role="img" aria-label={`Diagrama: zona nítida de ${formatDistance(r.nearLimitM)} a ${formatDistance(r.farLimitM)}`}>
          <defs>
            <filter id={`${uid}-bg`} x="-20%" y="-20%" width="140%" height="140%">
              <feGaussianBlur stdDeviation={diagramBlur} />
            </filter>
            <clipPath id={`${uid}-clip`}>
              <rect x={0} y={0} width={W} height={GROUND} />
            </clipPath>
          </defs>

          {/* Cono de visión */}
          <polygon
            clipPath={`url(#${uid}-clip)`}
            className="cod-dof-diagram__cone"
            points={`${X(0.15)},${Y(LENS_H_M)} ${X(coneEnd)},${Y(coneTop)} ${X(coneEnd)},${Y(coneBottom)}`}
          />

          {/* Zona nítida */}
          <rect className="cod-dof-diagram__zone" x={nearX} y={20} width={Math.max(2, farX - nearX)} height={GROUND - 20} />
          <line className="cod-dof-diagram__focus" x1={X(focusM)} x2={X(focusM)} y1={20} y2={GROUND} />
          {farOff ? (
            <text className="cod-dof-diagram__inf" x={W - 12} y={44} textAnchor="end">
              hasta ∞ →
            </text>
          ) : null}

          {/* Fondo */}
          {bgVisible ? (
            <g filter={`url(#${uid}-bg)`} className="cod-dof-diagram__bg">
              <Figure kind="arbol" x={X(bgM)} ground={GROUND} pxPerM={sy} heightM={Math.min(6, (GROUND - 30) / sy)} />
            </g>
          ) : null}

          <Figure kind={subject.figure} x={X(focusM)} ground={GROUND} pxPerM={sy} heightM={subject.heightM} className="cod-dof-diagram__subject" />
          <Photographer x={CAM_X} ground={GROUND} pxPerM={Math.min(sy, 120)} />

          {/* Piso y regla */}
          <line className="cod-dof-diagram__ground" x1={0} x2={W} y1={GROUND} y2={GROUND} />
          {Array.from({ length: Math.floor(rangeM / step) + 1 }, (_, i) => i * step).map((m) => (
            <g key={m} className="cod-dof-diagram__tick">
              <line x1={X(m)} x2={X(m)} y1={GROUND} y2={GROUND + 8} />
              <text x={X(m)} y={GROUND + 24} textAnchor="middle">
                {formatNumber(m, m % 1 === 0 ? 0 : 2)} m
              </text>
            </g>
          ))}

          {/* Rótulos de los límites */}
          <g className="cod-dof-diagram__labels">
            <text x={nearX - 6} y={36} textAnchor="end">
              {formatDistance(r.nearLimitM)}
            </text>
            {!farOff ? (
              <text x={farX + 6} y={36}>
                {formatDistance(r.farLimitM)}
              </text>
            ) : null}
          </g>
          <text className="cod-dof-diagram__setup" x={16} y={30}>
            {FOCALS[focalI]} mm · f/{aperture}
          </text>
        </svg>

        <figure className="cod-dof-preview">
          <svg viewBox={`0 0 ${PW} ${PH}`} role="img" aria-label="Vista previa aproximada de la foto">
            <defs>
              <clipPath id={`${uid}-pvclip`}>
                <rect width={PW} height={PH} />
              </clipPath>
            </defs>
            <g clipPath={`url(#${uid}-pvclip)`}>
              <PhotoBackground photo={PHOTOS.parque} frameW={PW} frameH={PH} horizonY={horizonY} zoom={zoom} blurPx={previewBlur} id={`${uid}-pv`} sharpGround={{ from: horizonY + (subjectBase - horizonY) * 0.55, peak: subjectBase, to: subjectBase + (PH - subjectBase) * 0.9 + 40 }} />
              <Cutout sprite={SPRITES[subject.id]} x={PW / 2} footY={subjectBase} heightPx={subjectPx} />
            </g>
          </svg>
          <figcaption>
            Vista previa aproximada · el fondo a {formatDistance(bgM)} {r.backgroundSharp ? "sale nítido" : "sale desenfocado"}
          </figcaption>
        </figure>
      </div>

      <div className="cod-tool__panel">
        <div className="cod-tool__controls">
          <ToolChips
            label="Sensor"
            options={TOOL_SENSORS.map((s) => ({ id: s.id, label: s.label, title: s.hint }))}
            value={sensorId}
            onChange={setSensorId}
          />
          <ToolChips label="Sujeto" options={SUBJECTS} value={subjectId} onChange={setSubjectId} />
          <ToolSlider
            id={`${uid}-focal`}
            label="Distancia focal (equivalente full frame)"
            valueText={`${FOCALS[focalI]} mm`}
            index={focalI}
            count={FOCALS.length}
            onChange={setFocalI}
            hint={`${focalFamily(FOCALS[focalI])}${sensorId === "FULL_FRAME" ? "" : ` · focal real del objetivo ≈ ${formatNumber(r.realFocalMm, r.realFocalMm < 10 ? 1 : 0)} mm`}`}
          />
          <ToolSlider id={`${uid}-ap`} label="Diafragma" valueText={`f/${aperture}`} index={apertureI} count={APERTURES.length} onChange={setApertureI} />
          <ToolSlider
            id={`${uid}-dist`}
            label="Distancia al sujeto (enfoque)"
            valueText={formatDistance(focusM)}
            index={distI}
            count={DISTANCES.length}
            onChange={setDistI}
          />
          <ToolSlider
            id={`${uid}-bg`}
            label="Distancia al fondo"
            valueText={formatDistance(bgM)}
            index={bgI}
            count={BACKGROUNDS.length}
            onChange={setBgI}
          />
        </div>

        <div className="cod-tool__results" aria-live="polite">
          <ToolStat label="Zona nítida total" value={formatDistance(r.totalDepthM)} tone="accent" />
          <ToolStat label="Delante del sujeto" value={formatDistance(r.frontDepthM)} />
          <ToolStat label="Detrás del sujeto" value={formatDistance(r.rearDepthM)} />
          <ToolStat label="Desde · hasta" value={`${formatDistance(r.nearLimitM)} · ${formatDistance(r.farLimitM)}`} />
          <ToolStat label="Distancia hiperfocal" value={formatDistance(r.hyperfocalM)} />
          {sensorId !== "FULL_FRAME" ? (
            <ToolStat label="Diafragma equivalente en full frame" value={`f/${formatNumber(r.equivalentAperture, r.equivalentAperture < 10 ? 1 : 0)}`} />
          ) : null}
          <p className="cod-tool__note">
            {Number.isFinite(r.farLimitM)
              ? `De la zona nítida, ${Math.round((r.frontDepthM / r.totalDepthM) * 100)} % está delante del sujeto y ${Math.round((r.rearDepthM / r.totalDepthM) * 100)} % detrás.`
              : "Estás enfocando en la hiperfocal o más lejos: todo, desde el límite cercano hasta el infinito, sale nítido."}{" "}
            Si enfocás a {formatDistance(r.hyperfocalM)}, la zona nítida va desde {formatDistance(r.hyperfocalM / 2)} hasta el infinito.
          </p>
        </div>
      </div>
    </div>
  );
}
