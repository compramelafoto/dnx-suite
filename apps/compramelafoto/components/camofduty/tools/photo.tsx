"use client";

import type { BackgroundPhoto, CutoutSprite } from "@/lib/camofduty/tools/photo-assets";

/**
 * Foto real de fondo dentro de un SVG de `frameW × frameH`, alineando su
 * horizonte con `horizonY` y agrandada `zoom` veces (focal más larga). Siempre
 * cubre todo el cuadro. `blurPx` la desenfoca (en unidades del SVG).
 */
export function PhotoBackground({
  photo,
  frameW,
  frameH,
  horizonY,
  zoom = 1,
  blurPx = 0,
  id,
  sharpGround,
}: {
  photo: BackgroundPhoto;
  frameW: number;
  frameH: number;
  horizonY: number;
  zoom?: number;
  blurPx?: number;
  id: string;
  /**
   * Piso nítido alrededor del plano de enfoque: de `from` (horizonte, todo
   * desenfocado) a `peak` (los pies del sujeto, nítido) y de nuevo a `to`.
   */
  sharpGround?: { from: number; peak: number; to: number };
}) {
  // Se agranda un poco más si hace falta para que el desenfoque no deje bordes vacíos.
  const margin = Math.min(blurPx * 3, frameW * 0.2);
  let w = Math.max(frameW * zoom, frameW + margin * 2);
  let h = (w * photo.height) / photo.width;
  if (h < frameH + margin * 2) {
    h = frameH + margin * 2;
    w = (h * photo.width) / photo.height;
  }
  const x = (frameW - w) / 2;
  const y = Math.min(-margin, Math.max(frameH + margin - h, horizonY - photo.horizon * h));
  return (
    <>
      {blurPx > 0.15 ? (
        <filter id={id} x="-5%" y="-5%" width="110%" height="110%" colorInterpolationFilters="sRGB">
          <feGaussianBlur stdDeviation={blurPx} edgeMode="duplicate" />
        </filter>
      ) : null}
      <image
        href={photo.src}
        x={x}
        y={y}
        width={w}
        height={h}
        preserveAspectRatio="none"
        filter={blurPx > 0.15 ? `url(#${id})` : undefined}
      />
      {blurPx > 0.15 && sharpGround ? (
        <>
          <linearGradient id={`${id}-g`} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1={sharpGround.from} y2={sharpGround.to}>
            <stop offset="0" stopColor="#fff" stopOpacity="0" />
            <stop offset={Math.max(0, Math.min(1, (sharpGround.peak - sharpGround.from) / Math.max(1, sharpGround.to - sharpGround.from)))} stopColor="#fff" stopOpacity="1" />
            <stop offset="1" stopColor="#fff" stopOpacity="0" />
          </linearGradient>
          <mask id={`${id}-m`}>
            <rect x={0} y={0} width={frameW} height={frameH} fill={`url(#${id}-g)`} />
          </mask>
          <image href={photo.src} x={x} y={y} width={w} height={h} preserveAspectRatio="none" mask={`url(#${id}-m)`} />
        </>
      ) : null}
    </>
  );
}

/**
 * Recorte (persona, bici, auto) con los pies en (x, footY) y `heightPx` de alto,
 * con una sombra suave de apoyo en el piso.
 */
export function Cutout({
  sprite,
  x,
  footY,
  heightPx,
  flip = false,
  shadow = true,
  filter,
  opacity,
}: {
  sprite: CutoutSprite;
  x: number;
  footY: number;
  heightPx: number;
  flip?: boolean;
  shadow?: boolean;
  filter?: string;
  opacity?: number;
}) {
  if (!Number.isFinite(heightPx) || heightPx <= 0) return null;
  const w = (heightPx * sprite.width) / sprite.height;
  return (
    <g opacity={opacity}>
      {shadow ? <ellipse cx={x} cy={footY - heightPx * 0.004} rx={w * 0.5} ry={Math.max(1, heightPx * 0.025)} fill="rgba(0,0,0,0.35)" style={{ filter: "blur(3px)" }} /> : null}
      <image
        href={sprite.src}
        x={-w / 2}
        y={-heightPx}
        width={w}
        height={heightPx}
        transform={`translate(${x} ${footY})${flip ? " scale(-1 1)" : ""}`}
        filter={filter}
      />
    </g>
  );
}
