import { readFileSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// Sin base de datos: las acciones se simulan y los datos son ficticios.
vi.mock("../../../actions", () => ({
  corregirAction: vi.fn(),
  volverACorregirAction: vi.fn(),
  habilitarReentregaAction: vi.fn(),
  cancelarReentregaAction: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

import { Correccion } from "./correccion";
import { FichaFotoDocente } from "./ficha-foto-docente";

const html = (el: React.ReactElement) => renderToStaticMarkup(el);
const leer = (archivo: string) => readFileSync(path.join(__dirname, archivo), "utf8");
const SIN_ESTILO_VIEJO = /fo-btn|fo-input|fo-label|fo-helper|fo-alert|fo-card|--fo-/;

const correccion = (extra: Partial<Parameters<typeof Correccion>[0]> = {}) =>
  html(
    <Correccion
      cursoId="c1"
      tpId="tp1"
      entregaId="en1"
      version="v1"
      siguienteId="en2"
      estado="ENTREGADA"
      puedeEditar
      consignas={[{ id: "k1", orden: 1, texto: "Consigna ficticia", peso: 100 }]}
      correccion={null}
      ia={null}
      reglas={{ notaMinima: 1, notaMaxima: 10, decimales: false, redondeo: "mitad-arriba" }}
      {...extra}
    />,
  );

describe("Archivos de la corrección sin el aspecto viejo", () => {
  for (const archivo of ["page.tsx", "correccion.tsx", "ficha-foto-docente.tsx"]) {
    it(`${archivo} no usa fo-* ni --fo-*`, () => {
      expect(leer(archivo)).not.toMatch(SIN_ESTILO_VIEJO);
    });
  }

  it("la página conserva «Volver a corregir», «Habilitar reentrega» y «Cancelar reentrega» con ícono", () => {
    const fuente = leer("page.tsx");
    expect(fuente).toMatch(/icono=\{RefreshCw\}>\s*Volver a corregir/);
    expect(fuente).toMatch(/icono=\{RotateCcw\}>\s*Habilitar reentrega/);
    expect(fuente).toMatch(/icono=\{Undo2\}>\s*Cancelar reentrega/);
  });
});

describe("Correccion", () => {
  it("conserva los campos y los botones Guardar, Aprobar y Aprobar y siguiente con ícono", () => {
    const h = correccion();
    for (const nombre of ["cursoId", "tpId", "entregaId", "version", "siguienteId", "puntaje:k1", "comentario:k1", "notaFinal", "devolucion"]) {
      expect(h).toContain(`name="${nombre}"`);
    }
    expect(h).toMatch(/value="guardar"[^>]*>\s*<svg[^>]*>.*?Guardar<\/button>/s);
    expect(h).toMatch(/value="aprobar"[^>]*>\s*<svg[^>]*>.*?Aprobar<\/button>/s);
    expect(h).toMatch(/value="siguiente"[^>]*>\s*<svg[^>]*>.*?Aprobar y siguiente<\/button>/s);
    expect(h).not.toMatch(SIN_ESTILO_VIEJO);
  });

  it("sin permiso para editar no dibuja los botones", () => {
    const h = correccion({ puedeEditar: false });
    expect(h).not.toContain('value="aprobar"');
  });

  it("aprobada muestra el aviso verde del kit", () => {
    const h = correccion({ estado: "APROBADA" });
    expect(h).toContain("Aprobada. Si cambiás algo");
    expect(h).toContain("bg-[var(--doc-primario-suave)]");
  });
});

describe("FichaFotoDocente", () => {
  it("lo escrito por el alumno va con una etiqueta del kit y el epígrafe se ve", () => {
    const h = html(<FichaFotoDocente foto={{ epigrafe: "Epígrafe ficticio", datosToma: null, datosTomaAlumno: { tiempo: "1/125" } }} />);
    expect(h).toContain("escrito por el alumno");
    expect(h).toContain("rounded-[var(--doc-radio-etiqueta)]");
    expect(h).toContain("Epígrafe ficticio");
    expect(h).not.toMatch(SIN_ESTILO_VIEJO);
  });
});
