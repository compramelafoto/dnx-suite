import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { claseBoton } from "@/components/docente/boton";
import { ESTILOS_EXPORTAR, INFO_ESTILO, INFO_SECCION, SECCIONES_EXPORTAR, opcionesPorDefecto, seccionesSoloTitulos } from "@/lib/registro-docente/exportar-opciones";
import { ExportarPdf, Miniatura, PanelExportar } from "./exportar-pdf";

const VIEJO = /\bfo-(btn|input|label|helper|alert)|--fo-/;
const noop = () => {};

describe("ExportarPdf", () => {
  it("cerrado es un botón secundario del kit «Exportar a PDF»", () => {
    const h = renderToStaticMarkup(<ExportarPdf href="/x/cuadernillo" />);
    expect(h).toContain(`class="${claseBoton("secundario")}"`);
    expect(h).toContain("Exportar a PDF");
    expect(h).not.toContain("<dialog");
  });

  it("usa sólo el kit docente y recuerda la última elección", () => {
    const fuente = readFileSync(new URL("./exportar-pdf.tsx", import.meta.url), "utf8");
    expect(fuente).not.toMatch(VIEJO);
    expect(fuente).toContain("localStorage.setItem(CLAVE_GUARDADO_EXPORTAR");
    expect(fuente).toContain("opcionesAParametros(opciones)");
  });
});

describe("PanelExportar", () => {
  const panel = (o = opcionesPorDefecto(), conContenido = {}) =>
    renderToStaticMarkup(<PanelExportar opciones={o} conContenido={conContenido} onEstilo={noop} onMarcar={noop} onAtajo={noop} />);

  it("ofrece los cuatro estilos con su miniatura y marca el elegido", () => {
    const h = panel({ ...opcionesPorDefecto(), estilo: "minimalista" });
    for (const e of ESTILOS_EXPORTAR) {
      expect(h).toContain(INFO_ESTILO[e].nombre);
      expect(h).toContain(`data-estilo="${e}"`);
    }
    expect(h).toMatch(/<input type="radio"[^>]*checked=""[^>]*value="minimalista"/);
    expect(h.match(/<input type="radio"[^>]*checked=""/g)).toHaveLength(1);
  });

  it("tiene una casilla por sección, marcada según las opciones", () => {
    const h = panel({ ...opcionesPorDefecto(), secciones: { ...seccionesSoloTitulos(), tarea: true } });
    for (const s of SECCIONES_EXPORTAR) {
      expect(h).toContain(INFO_SECCION[s].nombre);
      expect(h).toContain(`name="incluir-${s}"`);
    }
    expect(h.match(/<input type="checkbox"[^>]*checked=""/g)).toHaveLength(1);
    expect(h).toMatch(/<input type="checkbox"[^>]*name="incluir-tarea"[^>]*checked=""/);
  });

  it("avisa qué secciones no tienen nada en esta planificación", () => {
    const h = panel(opcionesPorDefecto(), { tpModelo: false, temas: true });
    expect(h.match(/Esta planificación todavía no tiene\./g)).toHaveLength(1);
  });

  it("los atajos marcan cuál coincide con la elección", () => {
    const h = panel({ ...opcionesPorDefecto(), secciones: seccionesSoloTitulos() });
    expect(h).toMatch(/aria-pressed="true"[^>]*>Sólo títulos de unidades y clases</);
    expect(h.match(/aria-pressed="true"/g)).toHaveLength(1);
  });
});

describe("Miniatura", () => {
  it("cada estilo se dibuja distinto y cambia con las casillas", () => {
    const todas = ESTILOS_EXPORTAR.map((e) => renderToStaticMarkup(<Miniatura estilo={e} secciones={opcionesPorDefecto().secciones} />));
    expect(new Set(todas).size).toBe(4);
    for (const e of ESTILOS_EXPORTAR) {
      const con = renderToStaticMarkup(<Miniatura estilo={e} secciones={opcionesPorDefecto().secciones} />);
      const sin = renderToStaticMarkup(<Miniatura estilo={e} secciones={seccionesSoloTitulos()} />);
      expect(con).not.toBe(sin);
    }
  });
});
