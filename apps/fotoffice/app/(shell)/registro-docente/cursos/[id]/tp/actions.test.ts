import { beforeEach, describe, expect, it, vi } from "vitest";

const M = vi.hoisted(() => ({
  contexto: vi.fn(),
  redirect: vi.fn((url: string) => {
    throw new Error(`REDIRECT:${url}`);
  }),
  revalidatePath: vi.fn(),
  obtenerCurso: vi.fn(),
  crearTp: vi.fn(),
  editarTp: vi.fn(),
  publicarTp: vi.fn(),
  cerrarTp: vi.fn(),
  reabrirTp: vi.fn(),
  guardarCorreccion: vi.fn(),
  habilitarReentrega: vi.fn(),
  cancelarReentrega: vi.fn(),
}));

vi.mock("next/navigation", () => ({ redirect: M.redirect }));
vi.mock("next/cache", () => ({ revalidatePath: M.revalidatePath }));
vi.mock("@/lib/registro-docente/contexto", () => ({ contextoRegistro: M.contexto }));
vi.mock("@/lib/registro-docente/servidor", () => ({ obtenerCurso: M.obtenerCurso }));
vi.mock("@/lib/registro-docente/tp-servidor", () => ({
  crearTp: M.crearTp,
  editarTp: M.editarTp,
  publicarTp: M.publicarTp,
  cerrarTp: M.cerrarTp,
  reabrirTp: M.reabrirTp,
  guardarCorreccion: M.guardarCorreccion,
  habilitarReentrega: M.habilitarReentrega,
  cancelarReentrega: M.cancelarReentrega,
}));

const A = await import("./actions");

const fd = (campos: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(campos)) f.set(k, v);
  return f;
};

/** Corre la acción y devuelve a dónde redirigió (o su resultado si no redirigió). */
async function correr<T>(p: Promise<T>): Promise<{ redirect: string } | { valor: T }> {
  try {
    return { valor: await p };
  } catch (e) {
    const m = e instanceof Error ? /^REDIRECT:(.*)$/.exec(e.message) : null;
    if (m) return { redirect: m[1]! };
    throw e;
  }
}

const tp = {
  cursoId: "cur1",
  titulo: "TP 1",
  periodo: "T1",
  entregaHasta: "2026-12-20",
  consignaGeneral: "",
  consignas_n: "2",
  consigna_0_texto: "a",
  consigna_0_peso: "50",
  consigna_1_texto: "b",
  consigna_1_peso: "50",
};

beforeEach(() => {
  vi.clearAllMocks();
  M.contexto.mockResolvedValue({ workspaceId: "ws1", userId: 7 });
  M.obtenerCurso.mockResolvedValue({ id: "cur1", reglas: { valores: { periodos: [{ clave: "T1", nombre: "1.er trimestre" }] } } });
});

describe("permisos", () => {
  it("sin nivel MANAGE vuelve al tablero y no escribe nada", async () => {
    M.contexto.mockResolvedValue(null);
    expect(await correr(A.guardarTpAction({ error: null }, fd(tp)))).toEqual({ redirect: "/dashboard" });
    expect(await correr(A.publicarTpAction(fd({ cursoId: "cur1", tpId: "tp1" })))).toEqual({ redirect: "/dashboard" });
    expect(await correr(A.corregirAction({ error: null }, fd({ entregaId: "e1", accion: "aprobar" })))).toEqual({ redirect: "/dashboard" });
    expect(await correr(A.habilitarReentregaAction(fd({ entregaId: "e1" })))).toEqual({ redirect: "/dashboard" });
    expect(await correr(A.cancelarReentregaAction(fd({ entregaId: "e1" })))).toEqual({ redirect: "/dashboard" });
    expect(M.contexto).toHaveBeenCalledWith("MANAGE");
    expect(M.crearTp).not.toHaveBeenCalled();
    expect(M.publicarTp).not.toHaveBeenCalled();
    expect(M.guardarCorreccion).not.toHaveBeenCalled();
    expect(M.habilitarReentrega).not.toHaveBeenCalled();
    expect(M.cancelarReentrega).not.toHaveBeenCalled();
  });
});

describe("guardarTpAction", () => {
  it("crea con lo leído del formulario y va a la bandeja del TP", async () => {
    M.crearTp.mockResolvedValue("tp9");
    const r = await correr(A.guardarTpAction({ error: null }, fd(tp)));
    expect(M.crearTp).toHaveBeenCalledWith("ws1", "cur1", {
      titulo: "TP 1",
      periodo: "T1",
      entregaHasta: "2026-12-20",
      consignaGeneral: null,
      consignas: [
        { texto: "a", peso: 50, respuestaEsperada: null },
        { texto: "b", peso: 50, respuestaEsperada: null },
      ],
    });
    expect("redirect" in r && r.redirect).toMatch(/^\/registro-docente\/cursos\/cur1\/tp\/tp9\?ok=/);
  });

  it("con tpId edita en vez de crear", async () => {
    await correr(A.guardarTpAction({ error: null }, fd({ ...tp, tpId: "tp1", consigna_0_id: "c1" })));
    expect(M.editarTp).toHaveBeenCalledWith("ws1", "tp1", expect.objectContaining({ consignas: expect.arrayContaining([expect.objectContaining({ id: "c1" })]) }));
    expect(M.crearTp).not.toHaveBeenCalled();
  });

  it("pesos que no suman 100 devuelven el error sin guardar", async () => {
    const r = await A.guardarTpAction({ error: null }, fd({ ...tp, consigna_1_peso: "40" }));
    expect(r).toEqual({ error: "Los pesos tienen que sumar 100 %, ahora suman 90 %." });
    expect(M.crearTp).not.toHaveBeenCalled();
  });

  it("un período que no es del curso no se guarda", async () => {
    const r = await A.guardarTpAction({ error: null }, fd({ ...tp, periodo: "T9" }));
    expect(r).toEqual({ error: "Ese período no es de este curso." });
    expect(M.crearTp).not.toHaveBeenCalled();
  });

  it("traduce TIENE_CORRECCIONES y muestra tal cual el mensaje de los pesos", async () => {
    M.editarTp.mockRejectedValueOnce(new Error("TIENE_CORRECCIONES"));
    const r1 = await A.guardarTpAction({ error: null }, fd({ ...tp, tpId: "tp1" }));
    expect(r1.error).toMatch(/correcciones aprobadas/);
    M.crearTp.mockRejectedValueOnce(new Error("Cada consigna tiene que pesar más de 0 %."));
    const r2 = await A.guardarTpAction({ error: null }, fd(tp));
    expect(r2).toEqual({ error: "Cada consigna tiene que pesar más de 0 %." });
  });
});

describe("publicar", () => {
  it("si faltan consignas vuelve con el error a la bandeja", async () => {
    M.publicarTp.mockRejectedValue(new Error("Cargá al menos una consigna."));
    const r = await correr(A.publicarTpAction(fd({ cursoId: "cur1", tpId: "tp1" })));
    expect(r).toEqual({ redirect: `/registro-docente/cursos/cur1/tp/tp1?error=${encodeURIComponent("Cargá al menos una consigna.")}` });
  });
});

describe("corregirAction", () => {
  const base = { cursoId: "cur1", tpId: "tp1", entregaId: "e1", version: "2026-12-14T10:00:00.000Z", "puntaje:c1": "7", "comentario:c1": "ok", notaFinal: "", devolucion: "Bien" };

  it("«Guardar» no aprueba y vuelve a la misma entrega", async () => {
    M.guardarCorreccion.mockResolvedValue({ ok: true });
    const r = await correr(A.corregirAction({ error: null }, fd({ ...base, accion: "guardar" })));
    expect(M.guardarCorreccion).toHaveBeenCalledWith(
      "ws1",
      "e1",
      { puntajes: { c1: { puntaje: "7", comentario: "ok" } }, notaFinal: "", devolucion: "Bien" },
      7,
      false,
      "2026-12-14T10:00:00.000Z",
    );
    expect("redirect" in r && r.redirect).toMatch(/^\/registro-docente\/cursos\/cur1\/tp\/tp1\/entregas\/e1\?ok=/);
  });

  it("«Aprobar y siguiente» aprueba y va a la siguiente", async () => {
    M.guardarCorreccion.mockResolvedValue({ ok: true });
    const r = await correr(A.corregirAction({ error: null }, fd({ ...base, accion: "siguiente", siguienteId: "e2" })));
    expect(M.guardarCorreccion.mock.calls[0]![4]).toBe(true);
    expect("redirect" in r && r.redirect).toMatch(/\/entregas\/e2\?ok=/);
  });

  it("un error de lo escrito vuelve como texto, sin redirigir", async () => {
    M.guardarCorreccion.mockResolvedValue({ ok: false, error: "Consigna 1: El puntaje va de 0 a 10." });
    const r = await A.corregirAction({ error: null }, fd({ ...base, accion: "aprobar" }));
    expect(r).toEqual({ error: "Consigna 1: El puntaje va de 0 a 10." });
    expect(M.redirect).not.toHaveBeenCalled();
  });

  it("un id raro no arma rutas", async () => {
    M.guardarCorreccion.mockResolvedValue({ ok: true });
    await correr(A.corregirAction({ error: null }, fd({ ...base, accion: "siguiente", siguienteId: "../../x" })));
    expect(M.redirect.mock.calls[0]![0]).toMatch(/^\/registro-docente\/cursos\/cur1\/tp\/tp1\?ok=/);
  });
});

describe("habilitarReentregaAction", () => {
  it("NO_APROBADA se explica en español", async () => {
    M.habilitarReentrega.mockRejectedValue(new Error("NO_APROBADA"));
    const r = await correr(A.habilitarReentregaAction(fd({ cursoId: "cur1", tpId: "tp1", entregaId: "e1" })));
    expect("redirect" in r && decodeURIComponent(r.redirect)).toContain("Sólo se puede habilitar la reentrega de una corrección aprobada.");
  });
});

describe("cancelarReentregaAction", () => {
  it("cancela con el espacio de la sesión y vuelve a la entrega con aviso", async () => {
    M.cancelarReentrega.mockResolvedValue(undefined);
    const r = await correr(A.cancelarReentregaAction(fd({ cursoId: "cur1", tpId: "tp1", entregaId: "e1" })));
    expect(M.cancelarReentrega).toHaveBeenCalledWith("ws1", "e1");
    expect("redirect" in r && r.redirect).toMatch(/^\/registro-docente\/cursos\/cur1\/tp\/tp1\/entregas\/e1\?ok=/);
  });

  it("SIN_REENTREGA se explica en español", async () => {
    M.cancelarReentrega.mockRejectedValue(new Error("SIN_REENTREGA"));
    const r = await correr(A.cancelarReentregaAction(fd({ cursoId: "cur1", tpId: "tp1", entregaId: "e1" })));
    expect("redirect" in r && decodeURIComponent(r.redirect)).toContain("No hay una reentrega para cancelar");
  });
});
