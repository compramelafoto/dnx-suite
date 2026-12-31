import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Sin base de datos: contexto, consultas y acciones simuladas, con escuelas y cursos ficticios.
const contexto = vi.hoisted(() => ({ puedeEditar: true }));
const datos = vi.hoisted(() => ({ escuelas: [] as unknown[] }));
vi.mock("@/lib/registro-docente/contexto", () => ({
  requireRegistro: vi.fn(async () => ({ workspace: { id: "w-prueba" }, puedeEditar: contexto.puedeEditar })),
}));
vi.mock("@/lib/registro-docente/servidor", () => ({ listarEscuelas: vi.fn(async () => datos.escuelas) }));
vi.mock("./actions", () => ({ crearCursoAction: vi.fn(), crearEscuelaAction: vi.fn(), guardarReglaAction: vi.fn() }));

import RegistroDocentePage from "./page";
import { ReglasEditor } from "./_componentes/reglas-editor";

const pagina = async () => renderToStaticMarkup(await RegistroDocentePage({ searchParams: Promise.resolve({}) }));

const escuela = (cursos: unknown[]) => ({ id: "esc1", nombre: "Escuela Ficticia", numero: "999", modelo: "santa-fe", cursos });

describe("Inicio del registro docente", () => {
  beforeEach(() => {
    contexto.puedeEditar = true;
    datos.escuelas = [];
  });

  it("sin escuelas muestra el Vacío y el formulario de nueva escuela", async () => {
    const h = await pagina();
    expect(h).toContain("border-dashed");
    expect(h).toContain("Todavía no cargaste ninguna escuela.");
    expect(h).toContain("Nueva escuela");
    expect(h).toContain('name="modelo"');
  });

  it("cada curso es una fila con el ciclo y la cantidad de estudiantes en etiquetas", async () => {
    datos.escuelas = [escuela([{ id: "c1", nombre: "3° B · Historia", cicloLectivo: 2027, estudiantes: 28 }])];
    const h = await pagina();
    expect(h).toContain("Escuela Ficticia N.° 999");
    expect(h).toContain('href="/registro-docente/cursos/c1"');
    expect(h).toMatch(/rounded-\[var\(--doc-radio-etiqueta\)\][^>]*>2027<\/span>/);
    expect(h).toMatch(/28 <span[^>]*>estudiantes<\/span>/);
    expect(h).toContain('href="/registro-docente/escuelas/esc1"');
    expect(h).toContain("Agregar un curso");
  });

  it("una escuela sin cursos muestra Vacío", async () => {
    datos.escuelas = [escuela([])];
    const h = await pagina();
    expect(h).toContain("Sin cursos todavía.");
  });

  it("conserva los accesos y no usa fo-btn", async () => {
    const h = await pagina();
    for (const ruta of ["/registro-docente/planificaciones", "/registro-docente/biblioteca", "/registro-docente/asistencia"]) {
      expect(h).toContain(`href="${ruta}"`);
    }
    expect(h).not.toContain("fo-btn");
  });

  it("quien sólo ve no recibe planificaciones, biblioteca ni formularios", async () => {
    contexto.puedeEditar = false;
    datos.escuelas = [escuela([])];
    const h = await pagina();
    expect(h).not.toContain('href="/registro-docente/planificaciones"');
    expect(h).not.toContain("Nueva escuela");
    expect(h).not.toContain("Agregar un curso");
    expect(h).toContain('href="/registro-docente/asistencia"');
  });
});

describe("ReglasEditor", () => {
  it("una regla propia del curso ofrece Cambiar y «Volver a la regla de la escuela»", () => {
    const h = renderToStaticMarkup(
      <ReglasEditor nivel="curso" id="c1" cadena={{ modelo: null, curso: { decimales: true } }} volver="/x" puedeEditar />,
    );
    expect(h).toContain("Cambiar</summary>");
    expect(h).toContain("Volver a la regla de la escuela");
    expect(h).toContain('name="quitar"');
    expect(h).not.toContain("fo-btn");
    expect(h).not.toContain("fo-input");
  });

  it("sin permiso para editar no dibuja formularios", () => {
    const h = renderToStaticMarkup(<ReglasEditor nivel="curso" id="c1" cadena={{ modelo: null }} volver="/x" puedeEditar={false} />);
    expect(h).not.toContain("<form");
  });
});
