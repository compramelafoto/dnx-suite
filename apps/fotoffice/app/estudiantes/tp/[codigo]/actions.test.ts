import { beforeEach, describe, expect, it, vi } from "vitest";

const M = vi.hoisted(() => ({
  getAuthUser: vi.fn(),
  redirect: vi.fn((ruta: string) => {
    throw new Error(`REDIRECT:${ruta}`);
  }),
  guardar: vi.fn(),
  pedirSubidaFoto: vi.fn(),
  confirmarFoto: vi.fn(),
  quitarFoto: vi.fn(),
  ordenarFotos: vi.fn(),
  entregar: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ redirect: M.redirect }));
vi.mock("@/lib/auth", () => ({ getAuthUser: M.getAuthUser }));
vi.mock("@/lib/registro-docente/continuidad", () => ({ guardarContinuidadEstudiante: M.guardar }));
vi.mock("@/lib/registro-docente/tp-estudiante", () => ({
  pedirSubidaFoto: M.pedirSubidaFoto,
  confirmarFoto: M.confirmarFoto,
  quitarFoto: M.quitarFoto,
  ordenarFotos: M.ordenarFotos,
  entregar: M.entregar,
}));

const A = await import("./actions");

const fd = (campos: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(campos)) f.set(k, v);
  return f;
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  M.getAuthUser.mockResolvedValue({ id: 9, email: "l@x.com" });
});

describe("la cuenta sale siempre de la sesión", () => {
  it("cada acción pasa el userId de la sesión y el código normalizado", async () => {
    M.pedirSubidaFoto.mockResolvedValue({ ok: true, clave: "k", url: "https://u" });
    M.confirmarFoto.mockResolvedValue({ ok: true });
    M.quitarFoto.mockResolvedValue({ ok: true });
    M.ordenarFotos.mockResolvedValue({ ok: true });
    M.entregar.mockResolvedValue({ ok: true });

    expect(await A.pedirSubidaFotoAction(" abcd-2345 ", "image/jpeg", 1000)).toEqual({ ok: true, clave: "k", url: "https://u" });
    await A.confirmarFotoAction("ABCD2345", "clave-1");
    await A.quitarFotoAction("ABCD2345", "f1");
    await A.ordenarFotosAction("ABCD2345", ["f2", "f1"]);
    await A.entregarAction("abcd2345");

    expect(M.pedirSubidaFoto).toHaveBeenCalledWith("ABCD2345", 9, "image/jpeg", 1000);
    expect(M.confirmarFoto).toHaveBeenCalledWith("ABCD2345", 9, "clave-1");
    expect(M.quitarFoto).toHaveBeenCalledWith("ABCD2345", 9, "f1");
    expect(M.ordenarFotos).toHaveBeenCalledWith("ABCD2345", 9, ["f2", "f1"]);
    expect(M.entregar).toHaveBeenCalledWith("ABCD2345", 9);
  });

  it("sin sesión no toca nada y pide volver a entrar", async () => {
    M.getAuthUser.mockResolvedValue(null);
    const r = await A.entregarAction("ABCD2345");
    expect(r).toEqual({ ok: false, error: expect.stringMatching(/sesión/i) });
    const s = await A.pedirSubidaFotoAction("ABCD2345", "image/jpeg", 10);
    expect(s.ok).toBe(false);
    expect(M.entregar).not.toHaveBeenCalled();
    expect(M.pedirSubidaFoto).not.toHaveBeenCalled();
  });

  it("un código mal formado no llega al servidor", async () => {
    const r = await A.entregarAction("../x");
    expect(r).toEqual({ ok: false, error: "Este enlace no existe o todavía no está publicado." });
    expect(M.entregar).not.toHaveBeenCalled();
  });
});

describe("errores", () => {
  it("los errores del servidor pasan tal cual", async () => {
    M.entregar.mockResolvedValue({ ok: false, error: "Subí al menos una foto antes de entregar." });
    expect(await A.entregarAction("ABCD2345")).toEqual({ ok: false, error: "Subí al menos una foto antes de entregar." });
    M.pedirSubidaFoto.mockResolvedValue({ ok: false, error: "La foto pesa demasiado (el máximo es 8 MB)." });
    expect(await A.pedirSubidaFotoAction("ABCD2345", "image/jpeg", 9e9)).toEqual({
      ok: false,
      error: "La foto pesa demasiado (el máximo es 8 MB).",
    });
  });

  it("una excepción se convierte en un aviso amable", async () => {
    M.quitarFoto.mockRejectedValue(new Error("db caída"));
    const r = await A.quitarFotoAction("ABCD2345", "f1");
    expect(r.ok).toBe(false);
    expect(r).toEqual({ ok: false, error: expect.stringMatching(/probá de nuevo/i) });
  });

  it("datos raros del cliente se rechazan antes de llamar al servidor", async () => {
    expect((await A.pedirSubidaFotoAction("ABCD2345", "", 10)).ok).toBe(false);
    expect((await A.pedirSubidaFotoAction("ABCD2345", "image/jpeg", Number.NaN)).ok).toBe(false);
    expect((await A.confirmarFotoAction("ABCD2345", "")).ok).toBe(false);
    expect((await A.ordenarFotosAction("ABCD2345", "f1" as unknown as string[])).ok).toBe(false);
    expect((await A.ordenarFotosAction("ABCD2345", [1 as unknown as string])).ok).toBe(false);
    expect(M.pedirSubidaFoto).not.toHaveBeenCalled();
    expect(M.confirmarFoto).not.toHaveBeenCalled();
    expect(M.ordenarFotos).not.toHaveBeenCalled();
  });
});

describe("entrarAction", () => {
  it("guarda la vuelta al TP y manda a iniciar sesión con ese `next`", async () => {
    await expect(A.entrarAction(fd({ codigo: "abcd2345" }))).rejects.toThrow("REDIRECT:/login?next=%2Festudiantes%2Ftp%2FABCD2345");
    expect(M.guardar).toHaveBeenCalledWith("/estudiantes/tp/ABCD2345");
  });

  it("con Google va al ingreso de Google con el mismo `next`", async () => {
    await expect(A.entrarAction(fd({ codigo: "ABCD2345", via: "google" }))).rejects.toThrow(
      "REDIRECT:/api/auth/google?next=%2Festudiantes%2Ftp%2FABCD2345",
    );
  });

  it("un código mal formado no guarda nada", async () => {
    await expect(A.entrarAction(fd({ codigo: "a/b" }))).rejects.toThrow("REDIRECT:/login");
    expect(M.guardar).not.toHaveBeenCalled();
  });
});
