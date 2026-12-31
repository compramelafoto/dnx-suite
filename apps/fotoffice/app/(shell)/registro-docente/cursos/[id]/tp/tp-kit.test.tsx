import { readFileSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// Sin base de datos ni almacén: contexto, consultas y acciones simuladas, con datos ficticios.
vi.mock("@/lib/registro-docente/contexto", () => ({
  requireRegistro: vi.fn(async () => ({ workspace: { id: "w-prueba" }, puedeEditar: true, user: { id: 1 } })),
}));
const datos = vi.hoisted(() => ({ bandeja: null as unknown }));
vi.mock("@/lib/registro-docente/tp-servidor", () => ({ bandejaTp: vi.fn(async () => datos.bandeja), ultimoTipoTp: vi.fn() }));
vi.mock("@/lib/app-url", () => ({ appUrl: () => "https://ejemplo.test" }));
vi.mock("qrcode", () => ({ default: { toDataURL: vi.fn(async () => "data:image/png;base64,AAAA") } }));
vi.mock("./actions", () => ({
  guardarTpAction: vi.fn(),
  sugerirCriteriosAction: vi.fn(),
  publicarTpAction: vi.fn(),
  cerrarTpAction: vi.fn(),
  reabrirTpAction: vi.fn(),
  borrarMaterialAction: vi.fn(),
  confirmarMaterialAction: vi.fn(),
  pedirSubidaMaterialAction: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), notFound: vi.fn() }));

import { FormularioTp, type IaInicial } from "./formulario-tp";
import BandejaTpPage from "./[tpId]/page";
import { EnlaceTp } from "./[tpId]/enlace-tp";
import { Materiales } from "./[tpId]/editar/materiales";

const html = (el: React.ReactElement) => renderToStaticMarkup(el);
const leer = (archivo: string) => readFileSync(path.join(__dirname, archivo), "utf8");
const SIN_ESTILO_VIEJO = /fo-btn|fo-input|fo-label|fo-helper|fo-alert|fo-card|--fo-/;
// Lo dibujado incluye el PageHeader compartido de FOTOFFICE (usa --fo-*): ahí sólo se buscan las clases viejas.
const SIN_CLASES_VIEJAS = /fo-btn|fo-input|fo-label|fo-helper|fo-alert|fo-card/;

const ia: IaInicial = {
  disponible: true,
  conClave: true,
  corregirConIa: true,
  expectativas: "",
  criterios: { ESCRITO: {}, FOTOGRAFIA: {} },
};

const formulario = (extra: Partial<Parameters<typeof FormularioTp>[0]> = {}) =>
  html(
    <FormularioTp
      cursoId="c1"
      periodos={[{ clave: "p1", nombre: "Primer trimestre" }]}
      valores={{ titulo: "", periodo: "p1", entregaHasta: null, consignaGeneral: null, consignas: [] }}
      ia={ia}
      {...extra}
    />,
  );

describe("Archivos del TP sin el aspecto viejo", () => {
  for (const archivo of [
    "formulario-tp.tsx",
    "nuevo/page.tsx",
    "[tpId]/page.tsx",
    "[tpId]/enlace-tp.tsx",
    "[tpId]/editar/page.tsx",
    "[tpId]/editar/materiales.tsx",
  ]) {
    it(`${archivo} no usa fo-* ni --fo-*`, () => {
      expect(leer(archivo)).not.toMatch(SIN_ESTILO_VIEJO);
    });
  }

  it("Materiales ya no usa window.confirm: borra con ConfirmarBorrado y el mismo texto", () => {
    const fuente = leer("[tpId]/editar/materiales.tsx");
    expect(fuente).not.toContain("window.confirm");
    expect(fuente).toContain("ConfirmarBorrado");
    expect(fuente).toContain("`¿Borrar «${aBorrar.titulo}»?`");
  });
});

describe("FormularioTp", () => {
  it("conserva los campos y «Guardar» es un botón primario con ícono", () => {
    const h = formulario();
    for (const nombre of ["cursoId", "consignas_n", "tipo", "titulo", "periodo", "entregaHasta", "consignaGeneral", "consigna_0_texto", "consigna_0_peso"]) {
      expect(h).toContain(`name="${nombre}"`);
    }
    expect(h).toMatch(/<button[^>]*type="submit"[^>]*>\s*<svg[^>]*>.*Guardar<\/button>/s);
    expect(h).toContain("Agregar consigna");
    expect(h).not.toMatch(SIN_ESTILO_VIEJO);
  });

  it("con pesos bloqueados no ofrece agregar consignas y muestra el aviso", () => {
    const h = formulario({ bloquearPesos: true });
    expect(h).not.toContain("Agregar consigna");
    expect(h).toContain("Ya hay correcciones aprobadas");
  });

  it("al editar muestra el material y «Sugerir respuestas» con ícono", () => {
    const h = formulario({ tpId: "tp1", material: <p>material ficticio</p>, hayMaterial: true });
    expect(h).toContain("material ficticio");
    expect(h).toMatch(/<svg[^>]*>.*Sugerir respuestas desde el material<\/button>/s);
  });
});

describe("Bandeja del TP", () => {
  const bandeja = (publicado: boolean, filas: unknown[]) => ({
    tp: { id: "tp1", cursoId: "c1", titulo: "TP ficticio", publicadoAt: publicado ? "2026-12-01T12:00:00Z" : null, cerradoAt: null, entregaHasta: null, codigo: "ABC123", consignaGeneral: null },
    consignas: [{ id: "k1", orden: 1, texto: "Consigna ficticia", peso: 100 }],
    filas,
    iaTp: null,
  });
  const pagina = async () =>
    html(await BandejaTpPage({ params: Promise.resolve({ id: "c1", tpId: "tp1" }), searchParams: Promise.resolve({}) }));

  it("sin publicar ofrece «Publicar» con ícono y «Editar consignas»", async () => {
    datos.bandeja = bandeja(false, []);
    const h = await pagina();
    expect(h).toMatch(/<svg[^>]*>.*Publicar<\/button>/s);
    expect(h).toContain('href="/registro-docente/cursos/c1/tp/tp1/editar"');
    expect(h).toContain("border-dashed");
    expect(h).toContain("El curso todavía no tiene estudiantes.");
    expect(h).not.toMatch(SIN_CLASES_VIEJAS);
  });

  it("publicado muestra el enlace y, en el celular, esconde las columnas secundarias", async () => {
    datos.bandeja = bandeja(true, [
      { estudiante: { id: "e1", nombre: "Estudiante Ficticio" }, entrega: { id: "en1", estado: "ENTREGADA", entregadaAt: "2026-12-02T12:00:00Z", tarde: true }, nota: null, ia: null },
    ]);
    const h = await pagina();
    expect(h).toContain("https://ejemplo.test/estudiantes/tp/ABC123");
    expect(h).toContain('<th class="hidden p-2 sm:table-cell">Entregó</th>');
    expect(h).toContain('href="/registro-docente/cursos/c1/tp/tp1/entregas/en1"');
    expect(h).toContain("Por corregir");
  });
});

describe("EnlaceTp y Materiales", () => {
  it("EnlaceTp tiene «Copiar» con ícono", () => {
    const h = html(<EnlaceTp url="https://ejemplo.test/estudiantes/tp/X" qr="data:image/png;base64,AAAA" titulo="TP ficticio" />);
    expect(h).toMatch(/<button[^>]*>\s*<svg[^>]*>.*Copiar<\/button>/s);
    expect(h).not.toMatch(SIN_ESTILO_VIEJO);
  });

  it("Materiales: vacío con guía, subir con ícono y borrar con el cesto rojo", () => {
    expect(html(<Materiales tpId="tp1" materiales={[]} />)).toContain("Todavía no subiste material.");
    const h = html(
      <Materiales tpId="tp1" materiales={[{ id: "m1", titulo: "Cuadernillo ficticio", tipo: "application/pdf", tamano: 2048, paginas: 3, url: "https://ejemplo.test/m1" }]} />,
    );
    expect(h).toMatch(/<svg[^>]*>.*Subir PDF o fotos<\/label>/s);
    expect(h).toContain('aria-label="Borrar"');
    expect(h).toContain("bg-[var(--doc-peligro-suave)]");
    expect(h).toContain('accept="application/pdf,image/*"');
    expect(h).not.toMatch(SIN_ESTILO_VIEJO);
  });
});
