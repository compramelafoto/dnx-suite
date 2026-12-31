import { describe, expect, it, vi } from "vitest";

// `viewer.ts` importa `server-only` y `@repo/db`; los dos se simulan: acá sólo se prueba la
// decisión, con las dependencias inyectadas.
vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: {} }));
vi.mock("./access", () => ({ loadPortalContext: vi.fn() }));

const { resolvePortalViewer } = await import("./viewer");
type ViewerDeps = import("./viewer").ViewerDeps;

const socio = {
  member: { id: "m1", firstName: "Ana", lastName: "Paz", memberNumber: "12", joinedAt: new Date(0), categoryName: null },
  workspace: { id: "ws-1", name: "SFPR" },
};
const alumno = { fullName: "Ana Paz", workspace: { id: "ws-1", name: "SFPR" } };

const estudianteDocente = { fullName: "Lola Gómez", workspace: { id: "ws-doc", name: "Prof. Ana" } };

function deps(s: unknown, a: unknown, e: unknown = null): ViewerDeps {
  return {
    cargarSocio: vi.fn().mockResolvedValue(s),
    cargarAlumno: vi.fn().mockResolvedValue(a),
    cargarEstudianteDocente: vi.fn().mockResolvedValue(e),
  };
}

describe("quién mira el portal", () => {
  it("el socio activo es socio, tenga o no cursos", async () => {
    const d = deps(socio, alumno);
    expect(await resolvePortalViewer(7, d)).toEqual({ kind: "MEMBER", context: socio });
    expect(d.cargarAlumno).not.toHaveBeenCalled();
  });

  it("sin ficha de socio pero con cursos es alumno", async () => {
    expect(await resolvePortalViewer(7, deps(null, alumno))).toEqual({
      kind: "STUDENT",
      userId: 7,
      fullName: "Ana Paz",
      workspace: { id: "ws-1", name: "SFPR" },
    });
  });

  it("sin nada, no entra", async () => {
    expect(await resolvePortalViewer(7, deps(null, null))).toBeNull();
  });

  it("con socio y estudiante docente gana el socio", async () => {
    const d = deps(socio, null, estudianteDocente);
    expect(await resolvePortalViewer(7, d)).toEqual({ kind: "MEMBER", context: socio });
    expect(d.cargarEstudianteDocente).not.toHaveBeenCalled();
  });

  it("con cursos y estudiante docente gana el alumno de cursos", async () => {
    const d = deps(null, alumno, estudianteDocente);
    expect((await resolvePortalViewer(7, d))?.kind).toBe("STUDENT");
    expect(d.cargarEstudianteDocente).not.toHaveBeenCalled();
  });

  it("sólo estudiante docente es ESTUDIANTE_DOCENTE, con el espacio de su docente", async () => {
    expect(await resolvePortalViewer(7, deps(null, null, estudianteDocente))).toEqual({
      kind: "ESTUDIANTE_DOCENTE",
      userId: 7,
      fullName: "Lola Gómez",
      workspace: { id: "ws-doc", name: "Prof. Ana" },
    });
  });
});
