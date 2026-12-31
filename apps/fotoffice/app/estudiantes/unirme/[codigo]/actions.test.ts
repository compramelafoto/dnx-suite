import { beforeEach, describe, expect, it, vi } from "vitest";

const M = vi.hoisted(() => ({
  cursoPorCodigo: vi.fn(),
  crearSolicitud: vi.fn(),
  enviar: vi.fn(),
  getAuthUser: vi.fn(),
  redirect: vi.fn(),
  guardar: vi.fn(),
  borrar: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ redirect: M.redirect }));
vi.mock("@/lib/auth", () => ({ getAuthUser: M.getAuthUser }));
vi.mock("@/lib/registro-docente/cuentas-servidor", () => ({
  cursoPorCodigo: M.cursoPorCodigo,
  crearSolicitud: M.crearSolicitud,
}));
vi.mock("@/lib/registro-docente/crear-cuenta", async (orig) => ({
  ...(await orig<typeof import("@/lib/registro-docente/crear-cuenta")>()),
  enviarCorreoCrearContrasena: M.enviar,
}));
vi.mock("@repo/db", () => ({ prisma: {} }));
vi.mock("@/lib/registro-docente/continuidad", () => ({
  guardarContinuidadEstudiante: M.guardar,
  borrarContinuidadEstudiante: M.borrar,
}));
vi.mock("@repo/auth", () => ({ requestPasswordReset: vi.fn() }));

const { solicitarAltaAction, crearCuentaAction } = await import("./actions");

const fd = (campos: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(campos)) f.set(k, v);
  return f;
};

beforeEach(() => {
  vi.resetAllMocks();
  M.getAuthUser.mockResolvedValue({ id: 9, email: "l@x.com" });
});

describe("solicitarAltaAction", () => {
  it("sin sesión no crea nada", async () => {
    M.getAuthUser.mockResolvedValue(null);
    const r = await solicitarAltaAction(undefined, fd({ codigo: "ABC234", apellido: "Gómez", nombre: "Lucía" }));
    expect(r.error).toMatch(/sesión/i);
    expect(M.crearSolicitud).not.toHaveBeenCalled();
  });

  it("pide apellido y nombre", async () => {
    const r = await solicitarAltaAction(undefined, fd({ codigo: "ABC234", apellido: "  ", nombre: "Lucía" }));
    expect(r.error).toMatch(/apellido y nombre/i);
    expect(M.crearSolicitud).not.toHaveBeenCalled();
  });

  it("guarda «Apellido, Nombre» y va a la pantalla de espera", async () => {
    M.crearSolicitud.mockResolvedValue("CREADA");
    await solicitarAltaAction(undefined, fd({ codigo: "ABC234", apellido: " Gómez ", nombre: " Lucía " }));
    expect(M.crearSolicitud).toHaveBeenCalledWith("ABC234", 9, "Gómez, Lucía");
    expect(M.redirect).toHaveBeenCalledWith("/estudiantes/espera");
  });

  it("código inválido muestra el texto de «no está activo»", async () => {
    M.crearSolicitud.mockResolvedValue("CODIGO_INVALIDO");
    const r = await solicitarAltaAction(undefined, fd({ codigo: "ABC234", apellido: "G", nombre: "L" }));
    expect(r.error).toBe("Este código no está activo. Pedíselo de nuevo a tu docente.");
    expect(M.redirect).not.toHaveBeenCalled();
  });
});

describe("crearCuentaAction", () => {
  it("con un código inactivo no crea usuario ni manda correo", async () => {
    M.cursoPorCodigo.mockResolvedValue(null);
    const r = await crearCuentaAction(undefined, fd({ codigo: "ABC234", email: "a@x.com" }));
    expect(r.estado).toBe("INVALIDA");
    expect(M.enviar).not.toHaveBeenCalled();
  });

  it("con un correo mal escrito no manda nada", async () => {
    M.cursoPorCodigo.mockResolvedValue({ cursoId: "c" });
    const r = await crearCuentaAction(undefined, fd({ codigo: "ABC234", email: "no-es-correo" }));
    expect(r.estado).toBe("INVALIDA");
    expect(M.enviar).not.toHaveBeenCalled();
  });

  it("normaliza el correo y delega en el helper compartido", async () => {
    M.cursoPorCodigo.mockResolvedValue({ cursoId: "c" });
    M.enviar.mockResolvedValue({ estado: "ENVIADO", mensaje: "ok" });
    const r = await crearCuentaAction(undefined, fd({ codigo: "ABC234", email: "  Lucia@X.com " }));
    expect(M.enviar).toHaveBeenCalledWith("lucia@x.com", expect.stringContaining("contraseña"));
    expect(r.estado).toBe("ENVIADO");
  });
});

describe("continuidad del código", () => {
  it("al mandar el correo guarda la vuelta a la página del código (normalizado)", async () => {
    M.cursoPorCodigo.mockResolvedValue({ cursoId: "c" });
    M.enviar.mockResolvedValue({ estado: "ENVIADO", mensaje: "ok" });
    await crearCuentaAction(undefined, fd({ codigo: " abc-234 ", email: "l@x.com" }));
    expect(M.guardar).toHaveBeenCalledWith("/estudiantes/unirme/ABC234");
  });

  it("si el envío falla no guarda nada", async () => {
    M.cursoPorCodigo.mockResolvedValue({ cursoId: "c" });
    M.enviar.mockResolvedValue({ estado: "FALLO_ENVIO", mensaje: "x" });
    await crearCuentaAction(undefined, fd({ codigo: "ABC234", email: "l@x.com" }));
    expect(M.guardar).not.toHaveBeenCalled();
  });

  it("al pedir el alta se borra la continuidad", async () => {
    M.crearSolicitud.mockResolvedValue("CREADA");
    await solicitarAltaAction(undefined, fd({ codigo: "ABC234", apellido: "G", nombre: "L" }));
    expect(M.borrar).toHaveBeenCalled();
  });
});
