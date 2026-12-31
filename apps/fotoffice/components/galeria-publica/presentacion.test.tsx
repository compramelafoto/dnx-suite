import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { FotoPublica } from "@/lib/galerias/publico-tipos";
import { Presentacion } from "./presentacion";

const foto = (id: string, tipo: "FOTO" | "VIDEO" = "FOTO") => ({ id, tipo, thumbUrl: null }) as unknown as FotoPublica;
const html = (musicaUrl: string | null = null, fotos = [foto("a"), foto("b")]) =>
  renderToStaticMarkup(<Presentacion fotos={fotos} slug="s" token="t" musicaUrl={musicaUrl} onCerrar={() => {}} />);

describe("Presentacion", () => {
  it("es un diálogo modal sobre negro con cerrar", () => {
    const h = html();
    expect(h).toContain('role="dialog"');
    expect(h).toContain('aria-modal="true"');
    expect(h).toContain('aria-label="Presentación de diapositivas"');
    expect(h).toContain("bg-black");
    expect(h).toContain('aria-label="Cerrar la presentación"');
    expect(h).toContain("1 / 2");
  });

  it("el botón de música aparece sólo si hay música", () => {
    expect(html()).not.toContain("música");
    expect(html("https://r2.test/m.mp3")).toContain("música");
  });

  it("sin fotos (sólo videos) avisa que no hay nada para mostrar", () => {
    expect(html(null, [foto("v", "VIDEO")])).toContain("No hay fotos para mostrar.");
  });
});
