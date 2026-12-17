import { beforeEach, describe, expect, it, vi } from "vitest";

const C = vi.hoisted(() => {
  const valores = new Map<string, { value: string; opciones?: Record<string, unknown> }>();
  return {
    valores,
    store: {
      get: (k: string) => (valores.has(k) ? { name: k, value: valores.get(k)!.value } : undefined),
      set: vi.fn((k: string, value: string, opciones?: Record<string, unknown>) => {
        valores.set(k, { value, opciones });
      }),
      delete: vi.fn((k: string) => {
        valores.delete(k);
      }),
    },
  };
});

vi.mock("next/headers", () => ({ cookies: async () => C.store }));

const {
  CONTINUIDAD_ESTUDIANTE_COOKIE,
  rutaDeEstudianteSegura,
  guardarContinuidadEstudiante,
  leerContinuidadEstudiante,
  borrarContinuidadEstudiante,
} = await import("./continuidad");

beforeEach(() => {
  C.valores.clear();
  C.store.set.mockClear();
  C.store.delete.mockClear();
});

describe("rutaDeEstudianteSegura", () => {
  it("acepta las rutas de invitación y de código", () => {
    expect(rutaDeEstudianteSegura("/estudiantes/invitacion/abc_DEF-123")).toBe("/estudiantes/invitacion/abc_DEF-123");
    expect(rutaDeEstudianteSegura("/estudiantes/unirme/ABC234")).toBe("/estudiantes/unirme/ABC234");
    expect(rutaDeEstudianteSegura("/estudiantes/espera")).toBe("/estudiantes/espera");
  });

  it("descarta todo lo que no es una ruta interna de /estudiantes/", () => {
    for (const malo of [
      null,
      undefined,
      "",
      "//evil.com/estudiantes/x",
      "https://evil.com/estudiantes/invitacion/x",
      "/estudiantes/../workspace",
      "/estudiantes/%2e%2e/workspace",
      "/estudiantes/%2E%2E/workspace",
      "/estudiantes/./x",
      "/estudiantes/x%2f..%2fworkspace",
      "/estudiantes\\..\\workspace",
      "/estudiantes",
      "/estudiantes/",
      "/estudiantesfalso/x",
      "/workspace",
      "/estudiantes/invitacion/x?next=/workspace",
      "/estudiantes/invitacion/x#y",
      "/estudiantes/invitacion/x\n",
      "/estudiantes//invitacion",
    ]) {
      expect(rutaDeEstudianteSegura(malo), String(malo)).toBeNull();
    }
  });
});

describe("cookie de continuidad del estudiante", () => {
  it("guarda una ruta segura en una cookie httpOnly de vida corta", async () => {
    await guardarContinuidadEstudiante("/estudiantes/invitacion/tok");
    expect(C.store.set).toHaveBeenCalledWith(
      CONTINUIDAD_ESTUDIANTE_COOKIE,
      "/estudiantes/invitacion/tok",
      expect.objectContaining({ httpOnly: true, sameSite: "lax", path: "/", maxAge: 3600 }),
    );
    expect(await leerContinuidadEstudiante()).toBe("/estudiantes/invitacion/tok");
  });

  it("no guarda una ruta insegura", async () => {
    await guardarContinuidadEstudiante("/workspace");
    expect(C.store.set).not.toHaveBeenCalled();
  });

  it("una cookie manipulada no se lee", async () => {
    C.valores.set(CONTINUIDAD_ESTUDIANTE_COOKIE, { value: "//evil.com" });
    expect(await leerContinuidadEstudiante()).toBeNull();
  });

  it("borrar la quita, y si el contexto no deja escribir cookies no rompe", async () => {
    await guardarContinuidadEstudiante("/estudiantes/unirme/ABC234");
    await borrarContinuidadEstudiante();
    expect(await leerContinuidadEstudiante()).toBeNull();
    C.store.delete.mockImplementationOnce(() => {
      throw new Error("Cookies can only be modified in a Server Action or Route Handler");
    });
    await expect(borrarContinuidadEstudiante()).resolves.toBeUndefined();
  });
});
