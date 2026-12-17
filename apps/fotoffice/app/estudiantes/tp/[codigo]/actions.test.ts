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
  guardarDatosFoto: vi.fn(),
  ordenarFotos: vi.fn(),
  entregar: vi.fn(),
  after: vi.fn(),
  encolar: vi.fn(),
  correr: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ redirect: M.redirect }));
vi.mock("next/server", () => ({ after: M.after }));
vi.mock("@/lib/registro-docente/tp-ia-servidor", () => ({ encolarCorreccionIa: M.encolar, correrCorreccionIa: M.correr }));
vi.mock("@/lib/auth", () => ({ getAuthUser: M.getAuthUser }));
vi.mock("@/lib/registro-docente/continuidad", () => ({ guardarContinuidadEstudiante: M.guardar }));
vi.mock("@/lib/registro-docente/tp-estudiante", () => ({
  pedirSubidaFoto: M.pedirSubidaFoto,
  confirmarFoto: M.confirmarFoto,
  quitarFoto: M.quitarFoto,
  guardarDatosFoto: M.guardarDatosFoto,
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

describe("guardarDatosFotoAction", () => {
  it("pasa el userId de la sesión y arma los datos del alumno", async () => {
    M.guardarDatosFoto.mockResolvedValue({ ok: true });
    expect(await A.guardarDatosFotoAction(" abcd-2345 ", "f1", "Mi foto", "1/60", "f/2,8", "400")).toEqual({ ok: true });
    expect(M.guardarDatosFoto).toHaveBeenCalledWith("ABCD2345", 9, "f1", {
      epigrafe: "Mi foto",
      datosTomaAlumno: { tiempo: "1/60", diafragma: "f/2,8", iso: "400" },
    });
  });

  it("sin sesión no toca nada", async () => {
    M.getAuthUser.mockResolvedValue(null);
    expect(await A.guardarDatosFotoAction("ABCD2345", "f1", "x", "", "", "")).toMatchObject({ ok: false });
    expect(M.guardarDatosFoto).not.toHaveBeenCalled();
  });

  it("rechaza argumentos que no son texto o un archivo vacío", async () => {
    expect(await A.guardarDatosFotoAction("ABCD2345", "", "x", "", "", "")).toMatchObject({ ok: false });
    expect(await A.guardarDatosFotoAction("ABCD2345", "f1", 5 as unknown as string, "", "", "")).toMatchObject({ ok: false });
    expect(M.guardarDatosFoto).not.toHaveBeenCalled();
  });
});

describe("guardarDatosFotoAction con textos largos", () => {
  it("un epígrafe larguísimo pasa (el servidor lo recorta) en vez de dar un error confuso", async () => {
    M.guardarDatosFoto.mockResolvedValue({ ok: true });
    const largo = "x".repeat(5000);
    expect(await A.guardarDatosFotoAction("ABCD2345", "f1", largo, "", "", "")).toEqual({ ok: true });
    expect(M.guardarDatosFoto).toHaveBeenCalledWith("ABCD2345", 9, "f1", expect.objectContaining({ epigrafe: largo }));
  });

  it("tiempo, diafragma o ISO absurdamente largos: un mensaje que dice qué pasa", async () => {
    const r = await A.guardarDatosFotoAction("ABCD2345", "f1", "x", "1".repeat(1001), "", "");
    expect(r).toEqual({ ok: false, error: "El tiempo, el diafragma y el ISO admiten hasta 20 caracteres cada uno." });
    expect(M.guardarDatosFoto).not.toHaveBeenCalled();
  });

  it("un dato que no es texto: no dice «no encontramos esa foto»", async () => {
    const r = await A.guardarDatosFotoAction("ABCD2345", "f1", 5 as unknown as string, "", "", "");
    expect(r).toEqual({ ok: false, error: "No pudimos leer lo que escribiste. Volvé a cargar la página y probá de nuevo." });
  });
});

describe("la cuenta sale siempre de la sesión", () => {
  it("cada acción pasa el userId de la sesión y el código normalizado", async () => {
    M.pedirSubidaFoto.mockResolvedValue({ ok: true, clave: "k", url: "https://u" });
    M.confirmarFoto.mockResolvedValue({ ok: true });
    M.quitarFoto.mockResolvedValue({ ok: true });
    M.ordenarFotos.mockResolvedValue({ ok: true });
    M.entregar.mockResolvedValue({ ok: true, entregaId: "en-1", recienEntregada: false });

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

describe("entregarAction y la corrección automática", () => {
  it("recién entregada y encolada: registra un after que corre la corrección con su plazo; al estudiante, sólo ok", async () => {
    M.entregar.mockResolvedValue({ ok: true, entregaId: "en-1", recienEntregada: true });
    M.encolar.mockResolvedValue(true);
    const antes = Date.now();
    expect(await A.entregarAction("ABCD2345")).toEqual({ ok: true });
    expect(M.encolar).toHaveBeenCalledWith("en-1");
    expect(M.after).toHaveBeenCalledTimes(1);
    expect(M.correr).not.toHaveBeenCalled();
    await M.after.mock.calls[0]![0]();
    expect(M.correr).toHaveBeenCalledWith("en-1", { plazo: expect.any(Number) });
    const plazo = (M.correr.mock.calls[0]![1] as { plazo: number }).plazo;
    expect(plazo).toBeGreaterThanOrEqual(antes + 300_000);
    expect(plazo).toBeLessThanOrEqual(Date.now() + 300_000);
  });

  it("si ya estaba entregada no encola ni registra after", async () => {
    M.entregar.mockResolvedValue({ ok: true, entregaId: "en-1", recienEntregada: false });
    expect(await A.entregarAction("ABCD2345")).toEqual({ ok: true });
    expect(M.encolar).not.toHaveBeenCalled();
    expect(M.after).not.toHaveBeenCalled();
  });

  it("si no se encola (TP sin corrección automática, turno en marcha o tope de costo), no registra after", async () => {
    M.entregar.mockResolvedValue({ ok: true, entregaId: "en-1", recienEntregada: true });
    M.encolar.mockResolvedValue(false);
    expect(await A.entregarAction("ABCD2345")).toEqual({ ok: true });
    expect(M.after).not.toHaveBeenCalled();
  });

  it("si la cola falla, la entrega del estudiante sale bien igual (R17)", async () => {
    M.entregar.mockResolvedValue({ ok: true, entregaId: "en-1", recienEntregada: true });
    M.encolar.mockRejectedValue(new Error("db caída"));
    expect(await A.entregarAction("ABCD2345")).toEqual({ ok: true });
    expect(M.after).not.toHaveBeenCalled();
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
