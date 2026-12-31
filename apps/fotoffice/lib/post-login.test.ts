import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  userFindUniqueMock,
  workspaceMembershipFindManyMock,
  membershipFindFirstMock,
  membershipUpsertMock,
  workspaceCreateMock,
  brandingFindUniqueMock,
  brandingCreateMock,
  membershipCountMock,
  legacyCountMock,
  memberFindFirstMock,
  tieneCursosMock,
  estudianteFindFirstMock,
  solicitudFindFirstMock,
} = vi.hoisted(() => ({
  userFindUniqueMock: vi.fn(),
  workspaceMembershipFindManyMock: vi.fn(),
  membershipFindFirstMock: vi.fn(),
  membershipUpsertMock: vi.fn(),
  workspaceCreateMock: vi.fn(),
  brandingFindUniqueMock: vi.fn(),
  brandingCreateMock: vi.fn(),
  membershipCountMock: vi.fn(async () => 0),
  legacyCountMock: vi.fn(async () => 0),
  memberFindFirstMock: vi.fn(async () => null),
  tieneCursosMock: vi.fn(async () => false),
  estudianteFindFirstMock: vi.fn(async (): Promise<{ id: string } | null> => null),
  solicitudFindFirstMock: vi.fn(async (): Promise<{ id: string } | null> => null),
}));

vi.mock("@/lib/course-classroom/alumno", () => ({ tieneCursos: tieneCursosMock }));

vi.mock("@/lib/commission/team-membership", () => ({
  syncPendingTeamMemberships: vi.fn().mockResolvedValue(0),
}));
vi.mock("@/lib/portal/profile-choice", () => ({
  readProfileChoice: vi.fn(async () => null),
}));

vi.mock("@/lib/portal/profiles", async () => {
  const actual = await vi.importActual<typeof import("./portal/profiles")>("./portal/profiles");
  return { ...actual, listUserProfiles: vi.fn(async () => []) };
});

vi.mock("@/lib/portal/claim", () => ({ findClaimableMembership: async () => null }));
vi.mock("@/lib/members/invitation-continuity-resolve", () => ({
  resolveInvitationContinuityPath: vi.fn(async () => null),
}));
vi.mock("@/lib/team/continuity", () => ({
  resolveTeamInvitationContinuityPath: vi.fn(async () => null),
}));
const { leerContinuidadEstudianteMock, borrarContinuidadEstudianteMock } = vi.hoisted(() => ({
  leerContinuidadEstudianteMock: vi.fn(async (): Promise<string | null> => null),
  borrarContinuidadEstudianteMock: vi.fn(async () => {}),
}));
vi.mock("@/lib/registro-docente/continuidad", async () => ({
  ...(await vi.importActual<typeof import("./registro-docente/continuidad")>("./registro-docente/continuidad")),
  leerContinuidadEstudiante: leerContinuidadEstudianteMock,
  borrarContinuidadEstudiante: borrarContinuidadEstudianteMock,
}));

vi.mock("@repo/db", () => ({
  prisma: {
    user: { findUnique: userFindUniqueMock },
    // `resolveFotofficeUserKind` consulta estas tres para decidir si la persona es equipo,
    // socio o alguien nuevo. Acá siempre da "nuevo/equipo" según las membresías del caso.
    workspaceMembership: { findMany: workspaceMembershipFindManyMock, count: membershipCountMock },
    membership: {
      findFirst: membershipFindFirstMock,
      upsert: membershipUpsertMock,
      count: legacyCountMock,
    },
    member: { findFirst: memberFindFirstMock },
    docenteEstudiante: { findFirst: estudianteFindFirstMock },
    docenteSolicitudAlta: { findFirst: solicitudFindFirstMock },
    workspace: { create: workspaceCreateMock },
    fotofficeWorkspaceBranding: {
      findUnique: brandingFindUniqueMock,
      create: brandingCreateMock,
    },
  },
}));

const { resolveFotofficePostLoginDestination } = await import("./post-login");
const memberContinuity = await import("@/lib/members/invitation-continuity-resolve");
const teamContinuity = await import("@/lib/team/continuity");

function resetMocks() {
  userFindUniqueMock.mockReset();
  workspaceMembershipFindManyMock.mockReset();
  membershipFindFirstMock.mockReset();
  membershipUpsertMock.mockReset();
  workspaceCreateMock.mockReset();
  brandingFindUniqueMock.mockReset();
  brandingCreateMock.mockReset();
  tieneCursosMock.mockReset().mockResolvedValue(false);
  estudianteFindFirstMock.mockReset().mockResolvedValue(null);
  solicitudFindFirstMock.mockReset().mockResolvedValue(null);
  leerContinuidadEstudianteMock.mockReset().mockResolvedValue(null);
  borrarContinuidadEstudianteMock.mockReset();
}

describe("resolveFotofficePostLoginDestination — A: post-login apunta al shell correcto", () => {
  beforeEach(resetMocks);

  it("SUPER_ADMIN → /admin (sin resolver workspace)", async () => {
    userFindUniqueMock.mockResolvedValueOnce({
      id: 1,
      email: "admin@dnx.local",
      name: "Admin",
      role: "USER",
      globalRole: "SUPER_ADMIN",
    });
    const dest = await resolveFotofficePostLoginDestination({ userId: 1 });
    expect(dest).toEqual({ path: "/admin", workspaceId: null });
    expect(workspaceMembershipFindManyMock).not.toHaveBeenCalled();
  });

  it("usuario normal, workspace existente sin onboarding completo → /onboarding", async () => {
    userFindUniqueMock.mockResolvedValueOnce({
      id: 2,
      email: "foto@dnx.local",
      name: "Foto",
      role: "USER",
      globalRole: "USER",
    });
    workspaceMembershipFindManyMock.mockResolvedValueOnce([
      {
        workspaceId: "ws-1",
        role: "WORKSPACE_OWNER",
        workspace: { id: "ws-1", fotofficeBranding: { onboardingCompletedAt: null } },
      },
    ]);
    const dest = await resolveFotofficePostLoginDestination({ userId: 2 });
    expect(dest).toEqual({ path: "/onboarding", workspaceId: "ws-1" });
  });

  it("usuario normal, onboarding completo, sin `next` → /workspace (shell principal canónico)", async () => {
    userFindUniqueMock.mockResolvedValueOnce({
      id: 3,
      email: "foto2@dnx.local",
      name: "Foto2",
      role: "USER",
      globalRole: "USER",
    });
    workspaceMembershipFindManyMock.mockResolvedValueOnce([
      {
        workspaceId: "ws-2",
        role: "WORKSPACE_OWNER",
        workspace: { id: "ws-2", fotofficeBranding: { onboardingCompletedAt: new Date("2026-01-01") } },
      },
    ]);
    const dest = await resolveFotofficePostLoginDestination({ userId: 3 });
    expect(dest).toEqual({ path: "/workspace", workspaceId: "ws-2" });
  });

  it("usuario normal con `next` seguro dentro de la app → respeta ese destino", async () => {
    userFindUniqueMock.mockResolvedValueOnce({
      id: 4,
      email: "foto3@dnx.local",
      name: "Foto3",
      role: "USER",
      globalRole: "USER",
    });
    workspaceMembershipFindManyMock.mockResolvedValueOnce([
      {
        workspaceId: "ws-3",
        role: "WORKSPACE_OWNER",
        workspace: { id: "ws-3", fotofficeBranding: { onboardingCompletedAt: new Date("2026-01-01") } },
      },
    ]);
    const dest = await resolveFotofficePostLoginDestination({
      userId: 4,
      next: "/dashboard/courses",
    });
    expect(dest).toEqual({ path: "/dashboard/courses", workspaceId: "ws-3" });
  });
});

describe("resolveFotofficePostLoginDestination — B: resolución de workspace activo", () => {
  beforeEach(resetMocks);

  it("usuario con membership existente: reutiliza ese workspace, no crea uno nuevo", async () => {
    userFindUniqueMock.mockResolvedValueOnce({
      id: 5,
      email: "existente@dnx.local",
      name: "Existente",
      role: "USER",
      globalRole: "USER",
    });
    workspaceMembershipFindManyMock.mockResolvedValueOnce([
      {
        workspaceId: "ws-existente",
        role: "WORKSPACE_OWNER",
        workspace: { id: "ws-existente", fotofficeBranding: { onboardingCompletedAt: new Date() } },
      },
    ]);
    const dest = await resolveFotofficePostLoginDestination({ userId: 5 });
    expect(dest.workspaceId).toBe("ws-existente");
    expect(workspaceCreateMock).not.toHaveBeenCalled();
  });

  it("usuario sin ninguna membership: se le pregunta a qué vino, no se le crea nada", async () => {
    /*
      Este caso afirmaba lo contrario —"se crea un workspace nuevo (bootstrap)"— y por eso el
      defecto vivió meses sin que ningún test se quejara: el comportamiento estaba escrito
      como si fuera lo deseado. Iniciar sesión no puede fabricar una institución; crearla es
      un acto explícito que vive en `createOwnBusinessAction`.
    */
    userFindUniqueMock.mockResolvedValueOnce({
      id: 6,
      email: "nuevo@dnx.local",
      name: "Nuevo Usuario",
      role: "USER",
      globalRole: "USER",
    });
    workspaceMembershipFindManyMock.mockResolvedValueOnce([]);
    membershipFindFirstMock.mockResolvedValueOnce(null);

    const dest = await resolveFotofficePostLoginDestination({ userId: 6 });

    expect(workspaceCreateMock).not.toHaveBeenCalled();
    expect(dest).toEqual({ path: "/bienvenida", workspaceId: null });
  });
});

describe("resolveFotofficePostLoginDestination — continuidad de invitación al equipo", () => {
  beforeEach(() => {
    resetMocks();
    userFindUniqueMock.mockResolvedValue({
      id: 7,
      email: "ana@example.com",
      name: "Ana",
      role: "PHOTOGRAPHER",
      globalRole: "USER",
    });
    vi.mocked(memberContinuity.resolveInvitationContinuityPath).mockReset().mockResolvedValue(null);
    vi.mocked(teamContinuity.resolveTeamInvitationContinuityPath).mockReset().mockResolvedValue(null);
  });

  it("con cookie de equipo válida y sin `next`, vuelve a la invitación del equipo", async () => {
    vi.mocked(teamContinuity.resolveTeamInvitationContinuityPath).mockResolvedValue(
      "/invitacion/equipo/tok",
    );
    const dest = await resolveFotofficePostLoginDestination({ userId: 7 });
    expect(dest).toEqual({ path: "/invitacion/equipo/tok", workspaceId: null });
    expect(teamContinuity.resolveTeamInvitationContinuityPath).toHaveBeenCalledWith("ana@example.com");
    expect(workspaceCreateMock).not.toHaveBeenCalled();
  });

  it("si existen las dos continuidades, la de socios tiene prioridad", async () => {
    vi.mocked(memberContinuity.resolveInvitationContinuityPath).mockResolvedValue("/invitacion/socio-tok");
    vi.mocked(teamContinuity.resolveTeamInvitationContinuityPath).mockResolvedValue(
      "/invitacion/equipo/tok",
    );
    const dest = await resolveFotofficePostLoginDestination({ userId: 7 });
    expect(dest.path).toBe("/invitacion/socio-tok");
    expect(teamContinuity.resolveTeamInvitationContinuityPath).not.toHaveBeenCalled();
  });

  it("un `next` de invitación de equipo explícito se respeta", async () => {
    const dest = await resolveFotofficePostLoginDestination({
      userId: 7,
      next: "/invitacion/equipo/tok",
    });
    expect(dest.path).toBe("/invitacion/equipo/tok");
  });
});

describe("resolveFotofficePostLoginDestination — alumno", () => {
  beforeEach(resetMocks);

  it("quien sólo tiene cursos va a Mis cursos, no a la bienvenida", async () => {
    userFindUniqueMock.mockResolvedValueOnce({ id: 3, email: "ana@example.com", name: "Ana", role: "CUSTOMER", globalRole: "USER" });
    workspaceMembershipFindManyMock.mockResolvedValue([]);
    tieneCursosMock.mockResolvedValue(true);
    const dest = await resolveFotofficePostLoginDestination({ userId: 3 });
    expect(dest).toEqual({ path: "/portal/cursos", workspaceId: null });
  });
});

describe("resolveFotofficePostLoginDestination — estudiante del registro docente", () => {
  beforeEach(resetMocks);
  const usuario = { id: 4, email: "lola@example.com", name: "Lola", role: "CUSTOMER", globalRole: "USER" };

  it("vinculado va a Mis cursos y nunca a la bienvenida ni al onboarding", async () => {
    userFindUniqueMock.mockResolvedValueOnce(usuario);
    workspaceMembershipFindManyMock.mockResolvedValue([]);
    estudianteFindFirstMock.mockResolvedValue({ id: "e1" });
    const dest = await resolveFotofficePostLoginDestination({ userId: 4 });
    expect(dest).toEqual({ path: "/portal/mis-cursos", workspaceId: null });
    expect(workspaceCreateMock).not.toHaveBeenCalled();
  });

  it("con sólo una solicitud pendiente va a la pantalla de espera", async () => {
    userFindUniqueMock.mockResolvedValueOnce(usuario);
    workspaceMembershipFindManyMock.mockResolvedValue([]);
    solicitudFindFirstMock.mockResolvedValue({ id: "s1" });
    const dest = await resolveFotofficePostLoginDestination({ userId: 4 });
    expect(dest).toEqual({ path: "/estudiantes/espera", workspaceId: null });
    expect(workspaceCreateMock).not.toHaveBeenCalled();
  });

  it("un `next` hacia el panel no lo saca de Mis cursos", async () => {
    userFindUniqueMock.mockResolvedValueOnce(usuario);
    workspaceMembershipFindManyMock.mockResolvedValue([]);
    estudianteFindFirstMock.mockResolvedValue({ id: "e1" });
    const dest = await resolveFotofficePostLoginDestination({ userId: 4, next: "/workspace" });
    expect(dest.path).toBe("/portal/mis-cursos");
  });
});

describe("resolveFotofficePostLoginDestination — estudiante que vuelve a su enlace", () => {
  beforeEach(resetMocks);
  const nueva = { id: 6, email: "nueva@example.com", name: null, role: "CUSTOMER", globalRole: "USER" };

  it("una cuenta nueva con `next` de invitación de estudiante vuelve ahí y nunca a la bienvenida", async () => {
    userFindUniqueMock.mockResolvedValueOnce(nueva);
    workspaceMembershipFindManyMock.mockResolvedValue([]);
    const dest = await resolveFotofficePostLoginDestination({ userId: 6, next: "/estudiantes/invitacion/tok-1" });
    expect(dest).toEqual({ path: "/estudiantes/invitacion/tok-1", workspaceId: null });
    expect(workspaceCreateMock).not.toHaveBeenCalled();
  });

  it("lo mismo con el `next` del código del curso", async () => {
    userFindUniqueMock.mockResolvedValueOnce(nueva);
    workspaceMembershipFindManyMock.mockResolvedValue([]);
    const dest = await resolveFotofficePostLoginDestination({ userId: 6, next: "/estudiantes/unirme/ABC234" });
    expect(dest.path).toBe("/estudiantes/unirme/ABC234");
  });

  it("sin `next`, la cookie de continuidad (crear contraseña) la devuelve a su enlace y se consume", async () => {
    userFindUniqueMock.mockResolvedValueOnce(nueva);
    workspaceMembershipFindManyMock.mockResolvedValue([]);
    leerContinuidadEstudianteMock.mockResolvedValue("/estudiantes/invitacion/tok-2");
    const dest = await resolveFotofficePostLoginDestination({ userId: 6 });
    expect(dest).toEqual({ path: "/estudiantes/invitacion/tok-2", workspaceId: null });
    expect(borrarContinuidadEstudianteMock).toHaveBeenCalled();
  });

  it("el enlace de un TP (`next` o cookie) también lo devuelve ahí, aunque ya esté vinculado", async () => {
    userFindUniqueMock.mockResolvedValueOnce(nueva);
    workspaceMembershipFindManyMock.mockResolvedValue([]);
    estudianteFindFirstMock.mockResolvedValue({ id: "e1" });
    const conNext = await resolveFotofficePostLoginDestination({ userId: 6, next: "/estudiantes/tp/ABCD2345" });
    expect(conNext).toEqual({ path: "/estudiantes/tp/ABCD2345", workspaceId: null });

    userFindUniqueMock.mockResolvedValueOnce(nueva);
    leerContinuidadEstudianteMock.mockResolvedValue("/estudiantes/tp/ABCD2345");
    const conCookie = await resolveFotofficePostLoginDestination({ userId: 6 });
    expect(conCookie).toEqual({ path: "/estudiantes/tp/ABCD2345", workspaceId: null });
    expect(borrarContinuidadEstudianteMock).toHaveBeenCalled();
  });

  it("un `next` inseguro se ignora y sigue el camino de siempre", async () => {
    for (const next of ["//evil.com", "/estudiantes/../workspace", "https://evil.com/estudiantes/x", "/estudiantes/%2e%2e/workspace"]) {
      userFindUniqueMock.mockResolvedValueOnce(nueva);
      workspaceMembershipFindManyMock.mockResolvedValue([]);
      const dest = await resolveFotofficePostLoginDestination({ userId: 6, next });
      expect(dest.path, next).toBe("/bienvenida");
    }
  });
});
