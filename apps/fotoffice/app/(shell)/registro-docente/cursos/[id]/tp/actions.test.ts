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
  guardarAjustesIaTp: vi.fn(),
  tpEsDelEspacio: vi.fn(),
  materialesDeTp: vi.fn(),
  crearMaterial: vi.fn(),
  borrarMaterialDeTp: vi.fn(),
  almacenTpConfigurado: vi.fn(),
  urlSubidaMaterial: vi.fn(),
  borrarMaterial: vi.fn(),
  leerObjeto: vi.fn(),
  contarPaginasPdf: vi.fn(),
  sugerirCriterios: vi.fn(),
  conClave: vi.fn(),
  volverACorregir: vi.fn(),
  correrCorreccionIa: vi.fn(),
  after: vi.fn(),
}));

vi.mock("next/navigation", () => ({ redirect: M.redirect }));
vi.mock("next/cache", () => ({ revalidatePath: M.revalidatePath }));
vi.mock("next/server", () => ({ after: M.after }));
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

vi.mock("@/lib/registro-docente/tp-ia-vista", () => ({
  IA_NO_DISPONIBLE: "La corrección automática todavía no está disponible.",
  guardarAjustesIaTp: M.guardarAjustesIaTp,
  tpEsDelEspacio: M.tpEsDelEspacio,
  materialesDeTp: M.materialesDeTp,
  crearMaterial: M.crearMaterial,
  borrarMaterialDeTp: M.borrarMaterialDeTp,
  correccionAutomaticaConClave: M.conClave,
}));
vi.mock("@/lib/registro-docente/tp-almacen", () => ({
  almacenTpConfigurado: M.almacenTpConfigurado,
  urlSubidaMaterial: M.urlSubidaMaterial,
  borrarMaterial: M.borrarMaterial,
  leerObjeto: M.leerObjeto,
}));
vi.mock("@/lib/registro-docente/tp-ia-archivos", () => ({ contarPaginasPdf: M.contarPaginasPdf }));
vi.mock("@/lib/registro-docente/tp-ia-servidor", () => ({
  sugerirCriterios: M.sugerirCriterios,
  volverACorregir: M.volverACorregir,
  correrCorreccionIa: M.correrCorreccionIa,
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
  M.guardarAjustesIaTp.mockResolvedValue({ ok: true });
  M.tpEsDelEspacio.mockResolvedValue(true);
  M.materialesDeTp.mockResolvedValue([]);
  M.almacenTpConfigurado.mockReturnValue(true);
  M.urlSubidaMaterial.mockResolvedValue("https://almacen/firmado");
  M.borrarMaterial.mockResolvedValue(undefined);
  M.leerObjeto.mockResolvedValue(new Uint8Array(2000));
  M.contarPaginasPdf.mockResolvedValue(10);
  M.conClave.mockReturnValue(true);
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
      tipo: "ESCRITO",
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

// ── Etapa 3: la corrección automática ─────────────────────────────────────────────────────────

const claveMat = (tpId: string, id = "m1", ext = "pdf") => `registro-docente/tp/${tpId}/material/${id}.${ext}`;

describe("permisos de la corrección automática", () => {
  it("sin nivel MANAGE vuelve al tablero y no toca el material ni pide sugerencias", async () => {
    M.contexto.mockResolvedValue(null);
    expect(await correr(A.pedirSubidaMaterialAction("tp1", "application/pdf", 1000))).toEqual({ redirect: "/dashboard" });
    expect(await correr(A.confirmarMaterialAction("tp1", claveMat("tp1"), "Cuadernillo"))).toEqual({ redirect: "/dashboard" });
    expect(await correr(A.borrarMaterialAction("tp1", "m1"))).toEqual({ redirect: "/dashboard" });
    expect(await correr(A.sugerirCriteriosAction("tp1"))).toEqual({ redirect: "/dashboard" });
    expect(M.urlSubidaMaterial).not.toHaveBeenCalled();
    expect(M.crearMaterial).not.toHaveBeenCalled();
    expect(M.borrarMaterialDeTp).not.toHaveBeenCalled();
    expect(M.borrarMaterial).not.toHaveBeenCalled();
    expect(M.sugerirCriterios).not.toHaveBeenCalled();
  });
});

describe("guardarTpAction con los ajustes de la corrección automática", () => {
  const conIa = {
    ...tp,
    ia_ajustes: "1",
    corregirConIa: "1",
    expectativas: "Que entiendan las causas",
    criterio_ortografiaBaja: "1",
    criterio_parcialConPuntaje: "1",
  };

  it("después de crear el TP guarda los ajustes con el espacio y la persona de la sesión", async () => {
    M.crearTp.mockResolvedValue("tp9");
    const r = await correr(A.guardarTpAction({ error: null }, fd({ ...conIa, userId: "99" })));
    expect(M.guardarAjustesIaTp).toHaveBeenCalledWith("ws1", "tp9", 7, {
      corregirConIa: true,
      expectativas: "Que entiendan las causas",
      criterios: { ortografiaBaja: true, exigeVocabulario: false, cuentaPresentacion: false, parcialConPuntaje: true, fuentesExternas: false },
    });
    expect("redirect" in r && r.redirect).toMatch(/\/tp\/tp9\?ok=/);
  });

  it("en un TP de fotografía guarda los criterios de fotografía", async () => {
    M.crearTp.mockResolvedValue("tp9");
    await correr(
      A.guardarTpAction(
        { error: null },
        fd({ ...tp, tipo: "FOTOGRAFIA", ia_ajustes: "1", corregirConIa: "1", criterio_tecnica: "1", criterio_edicion: "1", criterio_ortografiaBaja: "1" }),
      ),
    );
    expect(M.crearTp.mock.calls[0]![2]).toMatchObject({ tipo: "FOTOGRAFIA" });
    expect(M.guardarAjustesIaTp).toHaveBeenCalledWith("ws1", "tp9", 7, {
      corregirConIa: true,
      expectativas: "",
      criterios: { tecnica: true, composicion: false, datosTomaVisibles: false, edicion: true, creatividad: false },
    });
  });

  it("sin la sección de la corrección automática no toca los ajustes", async () => {
    M.crearTp.mockResolvedValue("tp9");
    await correr(A.guardarTpAction({ error: null }, fd(tp)));
    expect(M.guardarAjustesIaTp).not.toHaveBeenCalled();
  });

  it("si el TP no se guarda, tampoco los ajustes", async () => {
    M.editarTp.mockRejectedValueOnce(new Error("TIENE_CORRECCIONES"));
    await A.guardarTpAction({ error: null }, fd({ ...conIa, tpId: "tp1" }));
    expect(M.guardarAjustesIaTp).not.toHaveBeenCalled();
  });

  it("si falta la tabla (P2021) el TP se guarda igual, como en la etapa 2 (R5)", async () => {
    M.guardarAjustesIaTp.mockResolvedValue({ ok: false, error: "La corrección automática todavía no está disponible." });
    const r = await correr(A.guardarTpAction({ error: null }, fd({ ...conIa, tpId: "tp1" })));
    expect(M.editarTp).toHaveBeenCalled();
    expect("redirect" in r && r.redirect).toMatch(/\/tp\/tp1\?ok=/);

    M.guardarAjustesIaTp.mockRejectedValue(Object.assign(new Error("La tabla no existe"), { code: "P2021" }));
    const r2 = await correr(A.guardarTpAction({ error: null }, fd({ ...conIa, tpId: "tp1" })));
    expect("redirect" in r2 && r2.redirect).toMatch(/\/tp\/tp1\?ok=/);
  });

  it("si los ajustes fallan por otra cosa, el TP queda guardado y se avisa", async () => {
    M.guardarAjustesIaTp.mockResolvedValue({ ok: false, error: "No se pudieron guardar los ajustes de la corrección automática. Probá de nuevo." });
    const r = await correr(A.guardarTpAction({ error: null }, fd({ ...conIa, tpId: "tp1" })));
    expect("redirect" in r && decodeURIComponent(r.redirect)).toMatch(/\/tp\/tp1\?error=TP guardado.*corrección automática/);
  });
});

describe("pedirSubidaMaterialAction", () => {
  it("arma una clave del TP y pide el enlace firmado", async () => {
    const r = await A.pedirSubidaMaterialAction("tp1", "application/pdf", 1000);
    expect(r).toMatchObject({ ok: true, url: "https://almacen/firmado" });
    const clave = (r as { clave: string }).clave;
    expect(clave).toMatch(/^registro-docente\/tp\/tp1\/material\/[\w-]+\.pdf$/);
    expect(M.tpEsDelEspacio).toHaveBeenCalledWith("ws1", "tp1");
    expect(M.urlSubidaMaterial).toHaveBeenCalledWith(clave, "application/pdf", 1000);
  });

  it("un TP de otro espacio, un tipo raro o un archivo muy pesado no piden enlace", async () => {
    M.tpEsDelEspacio.mockResolvedValueOnce(false);
    expect(await A.pedirSubidaMaterialAction("tp1", "application/pdf", 1000)).toMatchObject({ ok: false });
    expect(await A.pedirSubidaMaterialAction("tp1", "application/zip", 1000)).toMatchObject({ ok: false });
    expect(await A.pedirSubidaMaterialAction("tp1", "application/pdf", 16 * 1024 * 1024)).toMatchObject({ ok: false });
    expect(await A.pedirSubidaMaterialAction("../x", "application/pdf", 1000)).toMatchObject({ ok: false });
    expect(M.urlSubidaMaterial).not.toHaveBeenCalled();
  });

  it("el aviso de peso sale del tope (MAX_BYTES_MATERIAL), no de un número escrito a mano", async () => {
    const { MAX_BYTES_MATERIAL, megas } = await import("@/lib/registro-docente/tp-ia");
    const r = await A.pedirSubidaMaterialAction("tp1", "application/pdf", MAX_BYTES_MATERIAL + 1);
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining(`${megas(MAX_BYTES_MATERIAL)} MB`) });
    M.leerObjeto.mockResolvedValue(new Uint8Array(MAX_BYTES_MATERIAL + 1));
    const c = await A.confirmarMaterialAction("tp1", claveMat("tp1"), "x");
    expect(c).toMatchObject({ ok: false, error: expect.stringContaining(`${megas(MAX_BYTES_MATERIAL)} MB`) });
    expect(M.borrarMaterial).toHaveBeenCalledWith(claveMat("tp1"));
  });

  it("con el tope de archivos ya lleno no pide enlace", async () => {
    M.materialesDeTp.mockResolvedValue(Array.from({ length: 5 }, (_, i) => ({ id: `m${i}` })));
    expect(await A.pedirSubidaMaterialAction("tp1", "application/pdf", 1000)).toMatchObject({ ok: false });
    expect(M.urlSubidaMaterial).not.toHaveBeenCalled();
  });
});

describe("confirmarMaterialAction", () => {
  it("cuenta las páginas del PDF y lo anota con el espacio de la sesión", async () => {
    M.crearMaterial.mockResolvedValue({ ok: true, material: { id: "m1" } });
    const r = await A.confirmarMaterialAction("tp1", claveMat("tp1"), "  Cuadernillo  ");
    expect(r).toEqual({ ok: true });
    expect(M.contarPaginasPdf).toHaveBeenCalled();
    expect(M.crearMaterial).toHaveBeenCalledWith("ws1", "tp1", {
      titulo: "Cuadernillo",
      clave: claveMat("tp1"),
      tipo: "application/pdf",
      tamano: 2000,
      paginas: 10,
    });
    expect(M.borrarMaterial).not.toHaveBeenCalled();
  });

  it("una foto no cuenta páginas", async () => {
    M.crearMaterial.mockResolvedValue({ ok: true, material: { id: "m1" } });
    await A.confirmarMaterialAction("tp1", claveMat("tp1", "m1", "jpg"), "Hoja 1");
    expect(M.contarPaginasPdf).not.toHaveBeenCalled();
    expect(M.crearMaterial).toHaveBeenCalledWith("ws1", "tp1", expect.objectContaining({ tipo: "image/jpeg", paginas: null }));
  });

  it("un PDF de 120 páginas devuelve error y borra el objeto del almacén", async () => {
    M.contarPaginasPdf.mockResolvedValue(120);
    M.crearMaterial.mockResolvedValue({ ok: false, error: "El material del TP puede tener hasta 100 páginas en total." });
    const r = await A.confirmarMaterialAction("tp1", claveMat("tp1"), "Libro entero");
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("100 páginas") });
    expect(M.borrarMaterial).toHaveBeenCalledWith(claveMat("tp1"));
  });

  it("si crearMaterial rechaza por el peso total, también borra el objeto (R18)", async () => {
    M.crearMaterial.mockResolvedValue({ ok: false, error: "El material del TP no puede pasar de 14 MB en total." });
    expect(await A.confirmarMaterialAction("tp1", claveMat("tp1"), "x")).toMatchObject({ ok: false });
    expect(M.borrarMaterial).toHaveBeenCalledWith(claveMat("tp1"));
  });

  it("un PDF que no se puede abrir se borra y se avisa", async () => {
    M.contarPaginasPdf.mockRejectedValue(new Error("PDF_INVALIDO"));
    expect(await A.confirmarMaterialAction("tp1", claveMat("tp1"), "x")).toMatchObject({ ok: false });
    expect(M.borrarMaterial).toHaveBeenCalledWith(claveMat("tp1"));
    expect(M.crearMaterial).not.toHaveBeenCalled();
  });

  it("con una clave de otro TP: error, sin leer, sin anotar y sin borrar nada (R15)", async () => {
    const r = await A.confirmarMaterialAction("tp1", claveMat("tp2"), "x");
    expect(r).toMatchObject({ ok: false });
    expect(M.leerObjeto).not.toHaveBeenCalled();
    expect(M.crearMaterial).not.toHaveBeenCalled();
    expect(M.borrarMaterial).not.toHaveBeenCalled();
  });

  it("un TP de otro espacio: error sin leer ni borrar", async () => {
    M.tpEsDelEspacio.mockResolvedValue(false);
    expect(await A.confirmarMaterialAction("tp1", claveMat("tp1"), "x")).toMatchObject({ ok: false });
    expect(M.leerObjeto).not.toHaveBeenCalled();
    expect(M.borrarMaterial).not.toHaveBeenCalled();
  });

  it("si el archivo no llegó al almacén, avisa sin anotar", async () => {
    M.leerObjeto.mockRejectedValue(Object.assign(new Error("NoSuchKey"), { name: "NoSuchKey" }));
    expect(await A.confirmarMaterialAction("tp1", claveMat("tp1"), "x")).toMatchObject({ ok: false });
    expect(M.crearMaterial).not.toHaveBeenCalled();
  });
});

describe("borrarMaterialAction", () => {
  it("borra la fila con el espacio de la sesión y después el objeto", async () => {
    M.borrarMaterialDeTp.mockResolvedValue({ ok: true, clave: claveMat("tp1") });
    expect(await A.borrarMaterialAction("tp1", "m1")).toEqual({ ok: true });
    expect(M.borrarMaterialDeTp).toHaveBeenCalledWith("ws1", "tp1", "m1");
    expect(M.borrarMaterial).toHaveBeenCalledWith(claveMat("tp1"));
  });

  it("si no es suyo no borra nada del almacén", async () => {
    M.borrarMaterialDeTp.mockResolvedValue({ ok: false, error: "No encontramos ese material." });
    expect(await A.borrarMaterialAction("tp1", "m1")).toMatchObject({ ok: false });
    expect(M.borrarMaterial).not.toHaveBeenCalled();
  });
});

describe("sugerirCriteriosAction", () => {
  it("pasa el espacio de la sesión y devuelve la sugerencia", async () => {
    const sugerencia = { expectativas: "x", consignas: [], avisos: [] };
    M.sugerirCriterios.mockResolvedValue({ ok: true, sugerencia });
    expect(await A.sugerirCriteriosAction("tp1")).toEqual({ ok: true, sugerencia });
    expect(M.sugerirCriterios).toHaveBeenCalledWith("ws1", "tp1");
  });

  it("sin la clave del servicio no llama", async () => {
    M.conClave.mockReturnValue(false);
    expect(await A.sugerirCriteriosAction("tp1")).toEqual({ ok: false, error: "La corrección automática no está disponible por ahora." });
    expect(M.sugerirCriterios).not.toHaveBeenCalled();
  });
});

describe("volverACorregirAction", () => {
  const campos = { cursoId: "cur1", tpId: "tp1", entregaId: "e1" };
  const ruta = "/registro-docente/cursos/cur1/tp/tp1/entregas/e1";

  it("pide la corrección de nuevo en su espacio y la corre después de responder, con su plazo", async () => {
    M.volverACorregir.mockResolvedValue({ ok: true });
    M.correrCorreccionIa.mockResolvedValue({ estado: "PROPUESTA" });
    const antes = Date.now();
    const r = await correr(A.volverACorregirAction(fd(campos)));
    expect(r).toEqual({ redirect: expect.stringMatching(new RegExp(`^${ruta}\\?ok=`)) });
    expect(M.contexto).toHaveBeenCalledWith("MANAGE");
    expect(M.volverACorregir).toHaveBeenCalledWith("ws1", "e1");
    expect(M.after).toHaveBeenCalledTimes(1);
    await M.after.mock.calls[0]![0]();
    const [id, opciones] = M.correrCorreccionIa.mock.calls[0]!;
    expect(id).toBe("e1");
    expect(opciones.plazo).toBeGreaterThanOrEqual(antes + 300_000);
    expect(opciones.plazo).toBeLessThanOrEqual(Date.now() + 300_000);
  });

  it("una entrega de otro espacio (rechazada) no registra after y vuelve con el error", async () => {
    M.volverACorregir.mockResolvedValue({ ok: false, error: "No encontramos esa entrega." });
    const r = await correr(A.volverACorregirAction(fd(campos)));
    expect(r).toEqual({ redirect: `${ruta}?error=${encodeURIComponent("No encontramos esa entrega.")}` });
    expect(M.after).not.toHaveBeenCalled();
  });

  it("sin permiso, sin clave del servicio o sin entrega: no pide nada", async () => {
    M.contexto.mockResolvedValueOnce(null);
    expect(await correr(A.volverACorregirAction(fd(campos)))).toEqual({ redirect: "/dashboard" });
    M.conClave.mockReturnValueOnce(false);
    const r = await correr(A.volverACorregirAction(fd(campos)));
    expect(r).toEqual({ redirect: expect.stringContaining(`${ruta}?error=`) });
    expect(await correr(A.volverACorregirAction(fd({ ...campos, entregaId: "../x" })))).toEqual({
      redirect: expect.stringContaining("?error="),
    });
    expect(M.volverACorregir).not.toHaveBeenCalled();
    expect(M.after).not.toHaveBeenCalled();
  });

  it("si pedirla lanza, vuelve con un aviso y no registra after", async () => {
    M.volverACorregir.mockRejectedValue(new Error("base caída"));
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await correr(A.volverACorregirAction(fd(campos)));
    expect(r).toEqual({ redirect: expect.stringContaining(`${ruta}?error=`) });
    expect(M.after).not.toHaveBeenCalled();
    error.mockRestore();
  });
});
