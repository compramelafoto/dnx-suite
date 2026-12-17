import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// La acción del servidor y el router no se usan al dibujar: se simulan para no cargar la base.
vi.mock("../../actions", () => ({ borrarEstudianteAction: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

import { CursoNav } from "../../_componentes/curso-nav";
import { FilaPadron, type DatosFilaPadron } from "./fila-padron";

const html = (el: React.ReactElement) => renderToStaticMarkup(el);

const periodos = [
  { clave: "T1", nombre: "1.er trimestre" },
  { clave: "T2", nombre: "2.º trimestre" },
  { clave: "T3", nombre: "3.er trimestre" },
];

/** Enlace con ese texto (el <a> completo). */
const enlace = (h: string, texto: string) => h.match(new RegExp(`<a[^>]*>${texto}</a>`))?.[0] ?? "";

describe("CursoNav", () => {
  it("tiene las 7 pestañas (con «Cuentas») y ya no muestra «Pasar lista ↗»", () => {
    const h = html(<CursoNav cursoId="c1" activa="padron" periodos={periodos} />);
    expect(h.match(/<a /g)).toHaveLength(7);
    for (const t of ["Padrón", "Notas", "Trimestres", "Nota final", "Reglas", "Cuentas", "Datos"]) expect(enlace(h, t)).not.toBe("");
    expect(h).not.toContain("Pasar lista");
    expect(enlace(h, "Cuentas")).toContain('href="/registro-docente/cursos/c1/cuentas"');
  });

  it("«Trimestres» lleva al primer período", () => {
    const h = html(<CursoNav cursoId="c1" activa="padron" periodos={periodos} />);
    expect(enlace(h, "Trimestres")).toContain('href="/registro-docente/cursos/c1/periodo/T1"');
  });

  it("con un trimestre abierto, «Trimestres» queda activa y «Nota final» no", () => {
    const h = html(<CursoNav cursoId="c1" activa="periodo" periodos={periodos} periodoActivo="T2" />);
    expect(enlace(h, "Trimestres")).toContain('aria-current="page"');
    expect(enlace(h, "Nota final")).not.toContain("aria-current");
  });

  it("en la nota final, la activa es «Nota final»", () => {
    const h = html(<CursoNav cursoId="c1" activa="periodo" periodos={periodos} periodoActivo="FINAL" />);
    expect(enlace(h, "Nota final")).toContain('aria-current="page"');
    expect(enlace(h, "Trimestres")).not.toContain("aria-current");
  });
});

const fila = (extra: Partial<DatosFilaPadron> = {}): DatosFilaPadron => ({
  id: "e1",
  orden: 3,
  nombre: "PRUEBA FICTICIA, Ana",
  dni: "40111222",
  condicion: "R",
  ppi: false,
  baja: false,
  bajaMotivo: null,
  faltas: 2,
  limiteFaltas: 15,
  porcentaje: 90,
  ultimas: ["P", "T", "A", null, "P", "P"],
  ...extra,
});

const dibujarFila = (datos: DatosFilaPadron, puedeEditar = true) =>
  html(
    <table>
      <tbody>
        <FilaPadron cursoId="c1" datos={datos} columnas={{ dni: true, asistencia: true }} puedeEditar={puedeEditar} />
      </tbody>
    </table>,
  );

describe("FilaPadron", () => {
  it("con 13 de 15 faltas las muestra en coral y negrita", () => {
    const h = dibujarFila(fila({ faltas: 13 }));
    expect(h).toMatch(/<td[^>]*text-\[var\(--doc-tp\)\][^>]*>13 \/ 15<\/td>/);
  });

  it("con 2 de 15 faltas no las pinta de coral", () => {
    expect(dibujarFila(fila())).not.toContain("--doc-tp");
  });

  it("esconde en el celular DNI, condición, asistencia y últimas (hidden sm:)", () => {
    const h = dibujarFila(fila());
    const celdas = h.match(/<td[^>]*>/g) ?? [];
    const escondidas = celdas.filter((c) => c.includes("hidden sm:table-cell"));
    // #, DNI, condición, asistencia y últimas.
    expect(escondidas).toHaveLength(5);
    expect(h).toMatch(/<td[^>]*hidden sm:table-cell[^>]*>40111222<\/td>/);
  });

  it("el nombre lleva a la ficha y la condición va en etiqueta", () => {
    const h = dibujarFila(fila());
    expect(h).toContain('href="/registro-docente/cursos/c1/estudiantes/e1"');
    expect(h).toContain("Regular");
    expect(h).toContain("bg-[var(--doc-info-suave)]");
  });

  it("con permiso de gestión muestra el ⋯", () => {
    expect(dibujarFila(fila())).toContain('aria-label="Más acciones"');
  });

  it("sin permiso de gestión no muestra el ⋯", () => {
    const h = dibujarFila(fila(), false);
    expect(h).not.toContain("Más acciones");
    expect(h).not.toContain("Borrar del padrón");
  });

  it("no usa fo-btn", () => {
    expect(dibujarFila(fila())).not.toContain("fo-btn");
  });
});
