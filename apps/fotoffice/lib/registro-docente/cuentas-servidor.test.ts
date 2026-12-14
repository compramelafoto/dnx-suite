import { beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";

type Fila = Record<string, unknown>;

const B = vi.hoisted(() => {
  const datos: Record<string, Fila[]> = {};
  let n = 0;
  const cumple = (f: Fila, w: Record<string, unknown> = {}) =>
    Object.entries(w).every(([k, v]) => {
      if (v && typeof v === "object" && !(v instanceof Date) && "in" in v) return (v as { in: unknown[] }).in.includes(f[k]);
      return (f[k] ?? null) === (v ?? null);
    });
  const tabla = (nombre: string) => {
    datos[nombre] ??= [];
    return {
      findFirst: async (a: { where: Record<string, unknown> }) => datos[nombre]!.find((f) => cumple(f, a.where)) ?? null,
      findUnique: async (a: { where: Record<string, unknown> }) => datos[nombre]!.find((f) => cumple(f, a.where)) ?? null,
      findMany: async (a: { where: Record<string, unknown>; include?: { invitaciones?: unknown } }) =>
        datos[nombre]!
          .filter((f) => cumple(f, a.where))
          // `include` de la última invitación: la más nueva es la de mayor posición en el arreglo.
          .map((f) => (a.include?.invitaciones ? { ...f, invitaciones: (datos.docenteInvitacion ?? []).filter((i) => i.estudianteId === f.id).slice(-1) } : f)),
      create: async (a: { data: Fila }) => {
        const f = { id: `${nombre}-${++n}`, acceptedAt: null, revokedAt: null, sentAt: null, sendFailedAt: null, ...a.data };
        datos[nombre]!.push(f);
        return f;
      },
      updateMany: vi.fn(async (a: { where: Record<string, unknown>; data: Fila }) => {
        const hits = datos[nombre]!.filter((f) => cumple(f, a.where));
        for (const h of hits) Object.assign(h, a.data);
        return { count: hits.length };
      }),
      update: async (a: { where: { id: string }; data: Fila }) => {
        const h = datos[nombre]!.find((f) => f.id === a.where.id)!;
        Object.assign(h, a.data);
        return h;
      },
    };
  };
  const prisma = {
    docenteEstudiante: tabla("docenteEstudiante"),
    docenteInvitacion: tabla("docenteInvitacion"),
    docenteCurso: tabla("docenteCurso"),
    docenteEscuela: tabla("docenteEscuela"),
    workspace: tabla("workspace"),
    fotofficeWorkspaceBranding: tabla("fotofficeWorkspaceBranding"),
  };
  return { datos, prisma, vaciar: () => { for (const k of Object.keys(datos)) datos[k] = []; } };
});

vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: B.prisma, Prisma: {} }));
vi.mock("@/lib/communications/send-email", () => ({ sendTransactionalEmail: vi.fn() }));
vi.mock("@/lib/communications/load-workspace-sender", () => ({ loadWorkspaceSender: vi.fn(async () => ({ name: "Prof", replyTo: null })) }));
vi.mock("@/lib/app-url", () => ({ appUrl: () => "https://app.test" }));

const { sendTransactionalEmail } = await import("@/lib/communications/send-email");
const enviar = vi.mocked(sendTransactionalEmail);
const K = await import("./cuentas-servidor");

const estudiantes = () => B.datos.docenteEstudiante!;
const invitaciones = () => B.datos.docenteInvitacion!;

beforeEach(() => {
  B.vaciar();
  enviar.mockReset();
  enviar.mockResolvedValue({ status: "SENT", providerId: "x" });
  B.datos.workspace!.push({ id: "ws-1", name: "Taller Ana" });
  B.datos.fotofficeWorkspaceBranding!.push({ id: "b1", workspaceId: "ws-1", commercialName: "Prof. Ana" });
  B.datos.docenteEscuela!.push({ id: "esc-1", workspaceId: "ws-1", nombre: "Escuela Normal", numero: "12" });
  B.datos.docenteCurso!.push({ id: "cur-1", workspaceId: "ws-1", escuelaId: "esc-1", anio: "3°", division: "B", materia: "Fotografía", turno: null });
  const est = (id: string, extra: Fila = {}) =>
    estudiantes().push({ id, workspaceId: "ws-1", cursoId: "cur-1", apellido: "Pérez", nombre: `N${id}`, orden: 1, email: null, userId: null, bajaAt: null, ...extra });
  est("e1", { email: "a@x.com" });
  est("e2");
  est("e3", { email: "v@x.com", userId: 5 });
  estudiantes().push({ id: "ajeno", workspaceId: "ws-2", cursoId: "cur-9", apellido: "Z", nombre: "Z", orden: 1, email: null, userId: null, bajaAt: null });
});

describe("guardarCorreos", () => {
  it("normaliza, devuelve inválidos sin guardarlos y no toca a otro workspace ni a vinculados", async () => {
    const r = await K.guardarCorreos("ws-1", "cur-1", [
      { estudianteId: "e1", email: "  NUEVO@X.com " },
      { estudianteId: "e2", email: "no-es-correo" },
      { estudianteId: "ajeno", email: "a@b.com" },
      { estudianteId: "e3", email: "otro@x.com" },
    ]);
    expect(r.invalidos).toEqual(["e2"]);
    expect(r.guardados).toBe(1);
    expect(estudiantes().find((e) => e.id === "e1")!.email).toBe("nuevo@x.com");
    expect(estudiantes().find((e) => e.id === "e2")!.email).toBeNull();
    expect(estudiantes().find((e) => e.id === "ajeno")!.email).toBeNull();
    expect(estudiantes().find((e) => e.id === "e3")!.email).toBe("v@x.com");
  });

  it("el where del update incluye workspaceId y cursoId", async () => {
    await K.guardarCorreos("ws-1", "cur-1", [{ estudianteId: "e1", email: "a@x.com" }]);
    expect(B.prisma.docenteEstudiante.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ id: "e1", workspaceId: "ws-1", cursoId: "cur-1" }) }),
    );
  });

  it("un correo vacío lo borra", async () => {
    await K.guardarCorreos("ws-1", "cur-1", [{ estudianteId: "e1", email: null }]);
    expect(estudiantes().find((e) => e.id === "e1")!.email).toBeNull();
  });
});

describe("invitarEstudiantes", () => {
  it("guarda sólo el SHA-256 y marca sentAt; la URL lleva el token crudo", async () => {
    const r = await K.invitarEstudiantes("ws-1", "cur-1", ["e1"], 7);
    expect(r).toEqual({ enviadas: 1, fallidas: 0, omitidas: 0 });
    const msg = enviar.mock.calls[0]![0];
    const token = /\/estudiantes\/invitacion\/(\S+)/.exec(msg.text)![1]!;
    const inv = invitaciones()[0]!;
    expect(inv.tokenHash).toBe(createHash("sha256").update(token).digest("hex"));
    expect(JSON.stringify(inv)).not.toContain(token);
    expect(inv.sentAt).toBeInstanceOf(Date);
    expect(inv.sendFailedAt).toBeNull();
    expect(inv).toMatchObject({ workspaceId: "ws-1", estudianteId: "e1", email: "a@x.com", invitedByUserId: 7 });
    expect(msg.to).toBe("a@x.com");
    expect(msg.subject).toContain("Prof. Ana");
    expect(msg.text).toContain("Escuela Normal N.° 12");
  });

  it("marca sendFailedAt cuando falla y sigue con los demás", async () => {
    estudiantes().push({ id: "e4", workspaceId: "ws-1", cursoId: "cur-1", apellido: "G", nombre: "G", orden: 4, email: "b@x.com", userId: null, bajaAt: null });
    enviar.mockResolvedValueOnce({ status: "PROVIDER_REJECTED", detail: "no" });
    const r = await K.invitarEstudiantes("ws-1", "cur-1", ["e1", "e4"], 7);
    expect(r).toEqual({ enviadas: 1, fallidas: 1, omitidas: 0 });
    expect(invitaciones()[0]!.sendFailedAt).toBeInstanceOf(Date);
    expect(invitaciones()[0]!.sentAt).toBeNull();
    expect(invitaciones()[1]!.sentAt).toBeInstanceOf(Date);
  });

  it("un envío que lanza cuenta como fallido", async () => {
    enviar.mockRejectedValueOnce(new Error("red"));
    const r = await K.invitarEstudiantes("ws-1", "cur-1", ["e1"], 7);
    expect(r.fallidas).toBe(1);
    expect(invitaciones()[0]!.sendFailedAt).toBeInstanceOf(Date);
  });

  it("omite a quien está vinculado, sin correo o de otro curso", async () => {
    const r = await K.invitarEstudiantes("ws-1", "cur-1", ["e2", "e3", "ajeno"], 7);
    expect(r).toEqual({ enviadas: 0, fallidas: 0, omitidas: 3 });
    expect(enviar).not.toHaveBeenCalled();
    expect(invitaciones()).toHaveLength(0);
  });

  it("con 26 ids rechaza sin enviar nada", async () => {
    const ids = Array.from({ length: 26 }, (_, i) => `x${i}`);
    await expect(K.invitarEstudiantes("ws-1", "cur-1", ids, 7)).rejects.toThrow(/25/);
    expect(enviar).not.toHaveBeenCalled();
    expect(invitaciones()).toHaveLength(0);
  });

  it("revoca la invitación pendiente anterior", async () => {
    await K.invitarEstudiantes("ws-1", "cur-1", ["e1"], 7);
    await K.invitarEstudiantes("ws-1", "cur-1", ["e1"], 7);
    expect(invitaciones()).toHaveLength(2);
    expect(invitaciones()[0]!.revokedAt).toBeInstanceOf(Date);
    expect(invitaciones()[1]!.revokedAt).toBeNull();
  });
});

describe("revocarInvitaciones", () => {
  it("revoca las pendientes de ese estudiante y no las de otro workspace", async () => {
    invitaciones().push({ id: "i1", workspaceId: "ws-1", estudianteId: "e1", acceptedAt: null, revokedAt: null });
    invitaciones().push({ id: "i2", workspaceId: "ws-2", estudianteId: "e1", acceptedAt: null, revokedAt: null });
    await K.revocarInvitaciones("ws-1", "e1");
    expect(invitaciones()[0]!.revokedAt).toBeInstanceOf(Date);
    expect(invitaciones()[1]!.revokedAt).toBeNull();
  });
});

describe("datosDeLaDocente", () => {
  it("usa el nombre comercial, y el del workspace si no hay", async () => {
    expect(await K.datosDeLaDocente("ws-1", "cur-1")).toEqual({ docente: "Prof. Ana", curso: "3° B · Fotografía", escuela: "Escuela Normal N.° 12" });
    B.datos.fotofficeWorkspaceBranding!.length = 0;
    expect((await K.datosDeLaDocente("ws-1", "cur-1"))!.docente).toBe("Taller Ana");
    expect(await K.datosDeLaDocente("ws-1", "nada")).toBeNull();
  });
});

describe("cuentasDelCurso", () => {
  it("devuelve el estado de cada estudiante", async () => {
    const r = await K.cuentasDelCurso("ws-1", "cur-1");
    expect(r.map((x) => [x.estudianteId, x.estado, x.vinculado])).toEqual([
      ["e1", "SIN_INVITAR", false],
      ["e2", "SIN_CORREO", false],
      ["e3", "VINCULADO", true],
    ]);
  });
});
