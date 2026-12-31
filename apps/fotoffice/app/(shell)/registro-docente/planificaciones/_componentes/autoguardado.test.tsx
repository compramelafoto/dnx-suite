import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EstadoGuardado } from "./autoguardado";

const VIEJO = /\bfo-(btn|input|label|helper|alert)|--fo-/;

describe("EstadoGuardado", () => {
  it("con error muestra el motivo en el tono peligro y «Reintentar» como botón del kit con ícono", () => {
    const h = renderToStaticMarkup(<EstadoGuardado estado="error" error="sin conexión" onReintentar={() => {}} />);
    expect(h).toContain("Sin guardar: sin conexión");
    expect(h).toContain("text-[var(--doc-peligro)]");
    expect(h).toMatch(/<button type="button"[^>]*>.*<svg[^>]*lucide-refresh-cw[^>]*>.*Reintentar<\/button>/s);
    expect(h).not.toMatch(VIEJO);
  });

  it("al día usa el verde del kit y lo demás el gris del kit", () => {
    expect(renderToStaticMarkup(<EstadoGuardado estado="al-dia" error={null} onReintentar={() => {}} />)).toContain("text-[var(--doc-primario)]");
    expect(renderToStaticMarkup(<EstadoGuardado estado="guardando" error={null} onReintentar={() => {}} />)).toContain("text-[var(--doc-texto-2)]");
  });

  it("el archivo no usa clases ni colores viejos", () => {
    expect(readFileSync(new URL("./autoguardado.tsx", import.meta.url), "utf8")).not.toMatch(VIEJO);
  });
});
