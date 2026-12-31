import { readFileSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Sin base de datos: contexto, consultas y acciones simuladas, con reglas ficticias.
const estado = vi.hoisted(() => ({ materias: [] as string[], reglas: [] as { id: string; texto: string }[], falla: false }));
vi.mock("@/lib/registro-docente/contexto", () => ({
  requireRegistro: vi.fn(async () => ({ workspace: { id: "w-prueba" }, user: { id: 1 }, puedeEditar: true })),
}));
vi.mock("@/lib/registro-docente/servidor", () => ({ materiasDelEspacio: vi.fn(async () => estado.materias) }));
vi.mock("@/lib/registro-docente/tp-ia-aprendizaje", () => ({
  preferenciasDe: vi.fn(async () => {
    if (estado.falla) throw Object.assign(new Error("sin tabla"), { code: "P2021" });
    return { criterios: {}, criteriosGenerales: "" };
  }),
  reglasDe: vi.fn(async () => estado.reglas),
}));
vi.mock("./actions", () => ({
  agregarReglaAction: vi.fn(),
  borrarReglaAction: vi.fn(),
  editarReglaAction: vi.fn(),
  guardarPreferenciasAction: vi.fn(),
}));

import CorreccionAutomaticaPage from "./page";

const SIN_CLASES_VIEJAS = /fo-btn|fo-input|fo-label|fo-helper|fo-alert|fo-card/;
const pagina = async () => renderToStaticMarkup(await CorreccionAutomaticaPage({ searchParams: Promise.resolve({}) }));

describe("Corrección automática", () => {
  beforeEach(() => {
    estado.materias = [];
    estado.reglas = [];
    estado.falla = false;
  });

  it("page.tsx no usa fo-* ni --fo-*", () => {
    expect(readFileSync(path.join(__dirname, "page.tsx"), "utf8")).not.toMatch(/fo-btn|fo-input|fo-label|fo-helper|fo-alert|fo-card|--fo-/);
  });

  it("sin cursos muestra el Vacío y «Guardar» con ícono", async () => {
    const h = await pagina();
    expect(h).toContain("Todavía no tenés cursos.");
    expect(h).toContain("border-dashed");
    expect(h).toMatch(/type="submit"[^>]*>\s*<svg[^>]*>.*?Guardar<\/button>/s);
    expect(h).toContain('name="criteriosGenerales"');
    expect(h).not.toMatch(SIN_CLASES_VIEJAS);
  });

  it("cada regla se guarda con ícono y se borra con el cesto rojo; se agregan con «Agregar»", async () => {
    estado.materias = ["Materia ficticia"];
    estado.reglas = [{ id: "r1", texto: "Regla ficticia" }];
    const h = await pagina();
    expect(h).toContain('name="id" value="r1"');
    expect(h).toContain('aria-label="Borrar"');
    expect(h).toContain('title="Borrar"');
    expect(h).toContain("bg-[var(--doc-peligro-suave)]");
    expect(h).toContain('name="materia" value="Materia ficticia"');
    expect(h).toMatch(/<svg[^>]*>.*?Agregar<\/button>/s);
  });

  it("sin las tablas muestra el aviso ámbar", async () => {
    estado.falla = true;
    const h = await pagina();
    expect(h).toContain("La corrección automática no está disponible por ahora.");
    expect(h).toContain("bg-[var(--doc-aviso-suave)]");
  });
});
