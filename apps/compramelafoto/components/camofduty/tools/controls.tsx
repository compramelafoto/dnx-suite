"use client";

import type { ReactNode } from "react";

/** Control deslizante sobre una lista de valores (índice), con el valor a la vista. */
export function ToolSlider({
  id,
  label,
  valueText,
  index,
  count,
  onChange,
  hint,
}: {
  id: string;
  label: string;
  valueText: string;
  index: number;
  count: number;
  onChange: (index: number) => void;
  hint?: ReactNode;
}) {
  return (
    <div className="cod-tool-slider">
      <label htmlFor={id} className="cod-tool-slider__head">
        <span>{label}</span>
        <output htmlFor={id}>{valueText}</output>
      </label>
      <input
        id={id}
        type="range"
        min={0}
        max={count - 1}
        step={1}
        value={index}
        onChange={(e) => onChange(Number(e.target.value))}
        aria-valuetext={valueText}
      />
      {hint ? <p className="cod-tool-slider__hint">{hint}</p> : null}
    </div>
  );
}

/** Botones de opción única (sensor, sujeto, formato…). */
export function ToolChips<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly { id: T; label: string; title?: string }[];
  value: T;
  onChange: (id: T) => void;
}) {
  return (
    <fieldset className="cod-tool-chips">
      <legend>{label}</legend>
      <div>
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            title={o.title}
            className={o.id === value ? "is-active" : undefined}
            aria-pressed={o.id === value}
            onClick={() => onChange(o.id)}
          >
            {o.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

/** Dato destacado del resultado. */
export function ToolStat({ label, value, tone, wide }: { label: string; value: string; tone?: "accent" | "warn"; wide?: boolean }) {
  return (
    <div className={`cod-tool-stat${tone ? ` cod-tool-stat--${tone}` : ""}`} style={wide ? { gridColumn: "1 / -1" } : undefined}>
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

/** Escala logarítmica de distancias, para sliders de metros. */
export function logSteps(min: number, max: number, count: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    const v = min * (max / min) ** (i / (count - 1));
    out.push(v < 1 ? Math.round(v * 100) / 100 : v < 10 ? Math.round(v * 10) / 10 : Math.round(v));
  }
  return [...new Set(out)];
}

export function nearestIndex(values: readonly number[], target: number): number {
  let best = 0;
  for (let i = 1; i < values.length; i++) {
    if (Math.abs(Math.log(values[i] / target)) < Math.abs(Math.log(values[best] / target))) best = i;
  }
  return best;
}

export function formatNumber(v: number, decimals = 1): string {
  return v.toFixed(decimals).replace(".", ",");
}
