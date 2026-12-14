import { beforeEach, describe, expect, it, vi } from "vitest";

const { membershipCountMock, legacyCountMock, memberFindFirstMock, estudianteFindFirstMock, solicitudFindFirstMock } =
  vi.hoisted(() => ({
    membershipCountMock: vi.fn(),
    legacyCountMock: vi.fn(),
    memberFindFirstMock: vi.fn(),
    estudianteFindFirstMock: vi.fn(),
    solicitudFindFirstMock: vi.fn(),
  }));

vi.mock("@repo/db", () => ({
  prisma: {
    workspaceMembership: { count: membershipCountMock },
    membership: { count: legacyCountMock },
    member: { findFirst: memberFindFirstMock },
    docenteEstudiante: { findFirst: estudianteFindFirstMock },
    docenteSolicitudAlta: { findFirst: solicitudFindFirstMock },
  },
}));

const { tieneCursosMock } = vi.hoisted(() => ({ tieneCursosMock: vi.fn() }));
vi.mock("@/lib/course-classroom/alumno", () => ({ tieneCursos: tieneCursosMock }));

const { resolveFotofficeUserKind } = await import("./user-kind");

beforeEach(() => {
  membershipCountMock.mockReset().mockResolvedValue(0);
  legacyCountMock.mockReset().mockResolvedValue(0);
  memberFindFirstMock.mockReset().mockResolvedValue(null);
  tieneCursosMock.mockReset().mockResolvedValue(false);
  estudianteFindFirstMock.mockReset().mockResolvedValue(null);
  solicitudFindFirstMock.mockReset().mockResolvedValue(null);
});

describe("clasificación de usuario", () => {
  it("con membresía de workspace es equipo administrador", async () => {
    membershipCountMock.mockResolvedValue(1);
    expect(await resolveFotofficeUserKind(7)).toBe("TEAM");
  });

  it("la membresía legacy también cuenta como equipo", async () => {
    legacyCountMock.mockResolvedValue(1);
    expect(await resolveFotofficeUserKind(7)).toBe("TEAM");
  });

  it("sin membresía pero con ficha de socio es socio", async () => {
    memberFindFirstMock.mockResolvedValue({ id: "mem-1" });
    expect(await resolveFotofficeUserKind(7)).toBe("MEMBER");
  });

  it("sin equipo ni ficha pero con cursos es alumno", async () => {
    tieneCursosMock.mockResolvedValue(true);
    expect(await resolveFotofficeUserKind(7)).toBe("STUDENT");
  });

  it("el socio con cursos sigue siendo socio", async () => {
    memberFindFirstMock.mockResolvedValue({ id: "mem-1" });
    tieneCursosMock.mockResolvedValue(true);
    expect(await resolveFotofficeUserKind(7)).toBe("MEMBER");
  });

  it("el equipo con cursos sigue siendo equipo", async () => {
    membershipCountMock.mockResolvedValue(1);
    tieneCursosMock.mockResolvedValue(true);
    expect(await resolveFotofficeUserKind(7)).toBe("TEAM");
  });

  it("sin nada es un usuario nuevo", async () => {
    expect(await resolveFotofficeUserKind(7)).toBe("NEW");
  });

  /**
   * Alguien puede ser fotógrafo con su propio workspace Y socio de una institución. En ese
   * caso manda el equipo: tiene panel propio y no hay que quitárselo.
   */
  it("quien es equipo y socio a la vez sigue siendo equipo", async () => {
    membershipCountMock.mockResolvedValue(1);
    memberFindFirstMock.mockResolvedValue({ id: "mem-1" });
    expect(await resolveFotofficeUserKind(7)).toBe("TEAM");
  });

  it("no consulta socios si ya sabe que es equipo", async () => {
    membershipCountMock.mockResolvedValue(1);
    await resolveFotofficeUserKind(7);
    expect(memberFindFirstMock).not.toHaveBeenCalled();
  });

  /** Un socio dado de baja no es "socio activo": no debe entrar al portal por esta vía. */
  it("solo cuenta la ficha de socio ACTIVE", async () => {
    memberFindFirstMock.mockResolvedValue(null);
    await resolveFotofficeUserKind(7);
    expect(memberFindFirstMock.mock.calls[0]?.[0]?.where?.status).toBe("ACTIVE");
    expect(memberFindFirstMock.mock.calls[0]?.[0]?.where?.userId).toBe(7);
  });
});

describe("clasificación: estudiante del registro docente", () => {
  it("sin equipo ni socio y vinculado a un estudiante del padrón es ESTUDIANTE_DOCENTE", async () => {
    estudianteFindFirstMock.mockResolvedValue({ id: "e1" });
    expect(await resolveFotofficeUserKind(7)).toBe("ESTUDIANTE_DOCENTE");
  });

  it("sólo cuenta el estudiante que no está dado de baja", async () => {
    estudianteFindFirstMock.mockResolvedValue({ id: "e1" });
    await resolveFotofficeUserKind(7);
    expect(estudianteFindFirstMock).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 7, bajaAt: null } }),
    );
  });

  it("con sólo una solicitud pendiente es SOLICITUD_PENDIENTE", async () => {
    solicitudFindFirstMock.mockResolvedValue({ id: "s1" });
    expect(await resolveFotofficeUserKind(7)).toBe("SOLICITUD_PENDIENTE");
    expect(solicitudFindFirstMock).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 7, estado: "PENDIENTE" } }),
    );
  });

  it("con equipo sigue siendo TEAM", async () => {
    membershipCountMock.mockResolvedValue(1);
    estudianteFindFirstMock.mockResolvedValue({ id: "e1" });
    expect(await resolveFotofficeUserKind(7)).toBe("TEAM");
  });

  it("con ficha de socio sigue siendo MEMBER", async () => {
    memberFindFirstMock.mockResolvedValue({ id: "mem-1" });
    estudianteFindFirstMock.mockResolvedValue({ id: "e1" });
    expect(await resolveFotofficeUserKind(7)).toBe("MEMBER");
  });

  it("con cursos comprados gana STUDENT sobre el estudiante docente", async () => {
    tieneCursosMock.mockResolvedValue(true);
    estudianteFindFirstMock.mockResolvedValue({ id: "e1" });
    expect(await resolveFotofficeUserKind(7)).toBe("STUDENT");
  });

  it("vinculado y con una solicitud pendiente en otro curso es ESTUDIANTE_DOCENTE", async () => {
    estudianteFindFirstMock.mockResolvedValue({ id: "e1" });
    solicitudFindFirstMock.mockResolvedValue({ id: "s1" });
    expect(await resolveFotofficeUserKind(7)).toBe("ESTUDIANTE_DOCENTE");
  });
});

describe("clasificación: estudiante del registro docente sin curso activo", () => {
  type Args = { where: Record<string, unknown> };
  /** Responde sólo a la consulta que NO filtra por baja / estado: hay rastro, pero nada activo. */
  const soloRastro = (fila: { id: string }) => async (a: Args) =>
    "bajaAt" in a.where || "estado" in a.where ? null : fila;

  it("dado de baja (sin otro vínculo) es ESTUDIANTE_SIN_CURSO, nunca NEW", async () => {
    estudianteFindFirstMock.mockImplementation(soloRastro({ id: "e1" }));
    expect(await resolveFotofficeUserKind(7)).toBe("ESTUDIANTE_SIN_CURSO");
    expect(estudianteFindFirstMock).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: 7 } }));
  });

  it("con sólo una solicitud RECHAZADA es ESTUDIANTE_SIN_CURSO", async () => {
    solicitudFindFirstMock.mockImplementation(soloRastro({ id: "s1" }));
    expect(await resolveFotofficeUserKind(7)).toBe("ESTUDIANTE_SIN_CURSO");
    expect(solicitudFindFirstMock).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: 7 } }));
  });

  it("la baja no le gana al equipo ni al socio", async () => {
    estudianteFindFirstMock.mockImplementation(soloRastro({ id: "e1" }));
    membershipCountMock.mockResolvedValue(1);
    expect(await resolveFotofficeUserKind(7)).toBe("TEAM");
    membershipCountMock.mockResolvedValue(0);
    memberFindFirstMock.mockResolvedValue({ id: "mem-1" });
    expect(await resolveFotofficeUserKind(7)).toBe("MEMBER");
  });
});
