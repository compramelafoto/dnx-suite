import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// Nada de base de datos: el contexto, las consultas y las acciones se simulan con datos ficticios.
vi.mock("@/lib/registro-docente/contexto", () => ({
  requireRegistro: vi.fn(async () => ({ workspace: { id: "w-prueba" }, puedeEditar: true, user: { globalRole: "USER" } })),
}));
vi.mock("@/lib/registro-docente/biblioteca-servidor", () => ({
  buscarEnBiblioteca: vi.fn(async () => ({ total: 0, fichas: [] })),
  versionesDeMiEspacio: vi.fn(async () => []),
}));
vi.mock("./biblioteca-actions", () => ({ copiarVersionAction: vi.fn(), retirarVersionAction: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

import BibliotecaPage from "./page";
import { CopiarVersion, EnlaceParaCopiar, RetirarVersion } from "./_componentes/botones-version";

const html = (el: React.ReactElement) => renderToStaticMarkup(el);
const pagina = async (sp: Record<string, string> = {}) => html(await BibliotecaPage({ searchParams: Promise.resolve(sp) }));

describe("BibliotecaPage", () => {
  it("sin versiones publicadas muestra el Vacío con su guía", async () => {
    const h = await pagina();
    expect(h).toContain("border-dashed");
    expect(h).toContain("Todavía nadie publicó una planificación");
  });

  it("con filtros y sin resultados, el Vacío ofrece limpiar los filtros", async () => {
    const h = await pagina({ materia: "Materia ficticia" });
    expect(h).toContain("border-dashed");
    expect(h).toContain("No hay planificaciones con esos filtros.");
    expect(h).toContain("Limpiar filtros");
  });

  it("no usa fo-btn y conserva el enlace a «Mis planificaciones»", async () => {
    const h = await pagina();
    expect(h).not.toContain("fo-btn");
    expect(h).toContain('href="/registro-docente/planificaciones"');
    expect(h).toContain("Mis planificaciones");
  });
});

describe("Botones de una versión", () => {
  it("EnlaceParaCopiar es un botón «Copiar enlace» con ícono", () => {
    const h = html(<EnlaceParaCopiar token="token-ficticio" />);
    expect(h).toMatch(/<button[^>]*>.*<svg[^>]*>.*Copiar enlace<\/button>/s);
    expect(h).not.toContain("fo-btn");
  });

  it("CopiarVersion es un botón «Copiar a mi cuenta» con ícono", () => {
    const h = html(<CopiarVersion cual={{ id: "v1" }} />);
    expect(h).toMatch(/<button[^>]*>.*<svg[^>]*>.*Copiar a mi cuenta<\/button>/s);
    expect(h).not.toContain("fo-btn");
  });

  it("RetirarVersion conserva el botón «Retirar» y no usa fo-btn", () => {
    const h = html(<RetirarVersion versionId="v1" />);
    expect(h).toContain("Retirar</button>");
    expect(h).not.toContain("fo-btn");
  });
});
