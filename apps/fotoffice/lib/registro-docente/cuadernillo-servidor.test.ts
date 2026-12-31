import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PlanCompleto } from "./plan-servidor";
import type { EntradaCuadernillo } from "./cuadernillo";
import { opcionesPorDefecto, seccionesSoloTitulos, type OpcionesExportar } from "./exportar-opciones";

const H = vi.hoisted(() => ({
  tamano: vi.fn<(clave: string) => Promise<number | null>>(),
  leer: vi.fn<(clave: string) => Promise<Uint8Array>>(),
  guardar: vi.fn<(clave: string, bytes: Uint8Array, mime: string) => Promise<void>>(),
  descarga: vi.fn<(clave: string, nombre: string) => Promise<string>>(),
  armar: vi.fn<(e: EntradaCuadernillo, leer?: unknown, o?: OpcionesExportar) => Promise<Uint8Array>>(),
}));

const P = vi.hoisted(() => ({
  cabecera: vi.fn(),
  unidades: vi.fn(),
  clases: vi.fn(),
  materiales: vi.fn(),
  branding: vi.fn(),
  espacio: vi.fn(),
  obtener: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({
  prisma: {
    docentePlanificacion: { findFirst: P.cabecera },
    docentePlanUnidad: { findMany: P.unidades },
    docentePlanClase: { findMany: P.clases },
    docentePlanMaterial: { findMany: P.materiales },
    fotofficeWorkspaceBranding: { findUnique: P.branding },
    workspace: { findUnique: P.espacio },
  },
}));
vi.mock("./plan-servidor", () => ({ obtenerPlanificacion: P.obtener }));
vi.mock("./plan-almacen", () => ({
  tamanoMaterial: H.tamano,
  leerArchivoMaterial: H.leer,
  guardarArchivoMaterial: H.guardar,
  urlDescargaMaterial: H.descarga,
}));
vi.mock("./cuadernillo", async (orig) => ({ ...(await orig<typeof import("./cuadernillo")>()), armarCuadernillo: H.armar }));

import { claveCuadernillo, cuadernilloDeLaDocente, cuadernilloListo, entradaDesdePlan, huellaCuadernillo } from "./cuadernillo-servidor";
import { MAX_BYTES_CUADERNILLO } from "./cuadernillo";

const portada = { titulo: "Plan", lineas: ["Fotografía · 2027"] };

function plan(): PlanCompleto {
  const clase = (id: string, numero: number) => ({
    id, unidadId: "u1", orden: numero - 1, numero, titulo: `Clase ${numero}`, temas: "t", tarea: null, paraTraer: "cámara",
    tpModelo: { titulo: "SECRETO", consignas: [] }, notasPrivadas: "NOTA SECRETA",
    materiales: [{ id: "m1", orden: 0, tipo: "ENLACE", titulo: "Link", clave: null, nombreArchivo: null, mime: null, tamano: null, url: "https://x.y", referencia: null }],
  });
  return {
    id: "p1", titulo: "Plan", materia: "Fotografía", anio: "2027", nivel: "SUPERIOR", descripcion: null, copiadaDeId: null, copiadaDeVersionId: null,
    unidades: [
      { id: "u1", orden: 0, titulo: "U1", descripcion: null, clases: [clase("c1", 1), clase("c2", 2)] },
      { id: "u2", orden: 1, titulo: "U2", descripcion: null, clases: [] },
    ],
  } as unknown as PlanCompleto;
}

beforeEach(() => {
  vi.clearAllMocks();
  H.tamano.mockResolvedValue(null);
  H.leer.mockResolvedValue(new Uint8Array([1]));
  H.guardar.mockResolvedValue(undefined);
  H.descarga.mockImplementation(async (c, n) => `https://r2/descarga/${c}?n=${n}`);
  H.armar.mockResolvedValue(new Uint8Array([37, 80, 68, 70]));
  const f = new Date("2027-01-01T00:00:00Z");
  P.cabecera.mockResolvedValue({ id: "p1", updatedAt: f });
  P.unidades.mockResolvedValue([{ id: "u1", updatedAt: f }]);
  P.clases.mockResolvedValue([{ id: "c1", updatedAt: f }]);
  P.materiales.mockResolvedValue([]);
  P.branding.mockResolvedValue({ commercialName: "Estudio Luz" });
  P.espacio.mockResolvedValue({ name: "Espacio" });
  P.obtener.mockResolvedValue(plan());
});

describe("huella y clave", () => {
  it("huellaCuadernillo cambia si cambia un updatedAt", () => {
    const a = huellaCuadernillo(["p1", "2027-01-01T00:00:00.000Z"]);
    const b = huellaCuadernillo(["p1", "2027-01-02T00:00:00.000Z"]);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(a).not.toBe(b);
    expect(huellaCuadernillo(["p1", "2027-01-01T00:00:00.000Z"])).toBe(a);
  });
  it("claveCuadernillo pasa la validación de claves de plan-almacen", () => {
    const k = claveCuadernillo("ws1", "abc");
    expect(k).toBe("registro-docente/cuadernillos/ws1/abc.pdf");
    expect(/^registro-docente\/[^\x00-\x1f]+$/.test(k)).toBe(true);
  });
});

describe("entradaDesdePlan", () => {
  it("con claseId deja sólo esa clase y su unidad", () => {
    const e = entradaDesdePlan(plan(), portada, "c2")!;
    expect(e.unidades).toHaveLength(1);
    expect(e.unidades[0].clases.map((c) => c.numero)).toEqual([2]);
  });
  it("devuelve null si la clase no existe", () => {
    expect(entradaDesdePlan(plan(), portada, "nada")).toBeNull();
  });
  it("nunca copia notasPrivadas ni tpModelo", () => {
    const json = JSON.stringify(entradaDesdePlan(plan(), portada));
    expect(json).not.toContain("SECRETO");
    expect(json).not.toContain("NOTA SECRETA");
    expect(json).toContain("cámara");
  });
  it("mapea ENLACE sin url fuera y REFERENCIA sin texto usa el título", () => {
    const p = plan();
    p.unidades[0].clases[0].materiales = [
      { id: "a", orden: 0, tipo: "ENLACE", titulo: "x", url: null },
      { id: "b", orden: 1, tipo: "REFERENCIA", titulo: "Libro", referencia: null },
    ] as never;
    const e = entradaDesdePlan(p, portada, "c1")!;
    expect(e.unidades[0].clases[0].materiales).toEqual([{ tipo: "REFERENCIA", titulo: "Libro", referencia: "Libro" }]);
  });
});

describe("cuadernilloListo", () => {
  const entrada = (tamano = 10): EntradaCuadernillo => ({
    portada,
    unidades: [{ titulo: "U", clases: [{ numero: 1, titulo: "C", temas: "", tarea: null, paraTraer: null, materiales: [
      { tipo: "ARCHIVO", titulo: "a", clave: "registro-docente/x.pdf", nombreArchivo: "a.pdf", mime: "application/pdf", tamano },
    ] }] }],
  });

  it("no arma si el PDF ya existe", async () => {
    H.tamano.mockResolvedValue(123);
    const r = await cuadernilloListo("ws1", entrada(), ["p1"], "Cuadernillo.pdf");
    expect(r.ok).toBe(true);
    expect(H.leer).not.toHaveBeenCalled();
    expect(H.guardar).not.toHaveBeenCalled();
    expect(H.armar).not.toHaveBeenCalled();
    expect(H.descarga).toHaveBeenCalledTimes(1);
  });
  it("arma y guarda si no existe", async () => {
    const r = await cuadernilloListo("ws1", entrada(), ["p1"], "Cuadernillo.pdf");
    expect(r).toEqual({ ok: true, url: expect.stringContaining("registro-docente/cuadernillos/ws1/") });
    expect(H.armar).toHaveBeenCalledTimes(1);
    expect(H.guardar).toHaveBeenCalledWith(expect.stringMatching(/\.pdf$/), expect.any(Uint8Array), "application/pdf");
  });
  it("devuelve 413 sin bajar nada si pasa el tope", async () => {
    const r = await cuadernilloListo("ws1", entrada(MAX_BYTES_CUADERNILLO + 1), ["p1"], "C.pdf");
    expect(r).toEqual({ ok: false, status: 413, error: "El cuadernillo completo es demasiado grande; bajalo clase por clase" });
    expect(H.tamano).not.toHaveBeenCalled();
    expect(H.leer).not.toHaveBeenCalled();
  });
  it("la misma huella da la misma clave; otra huella arma de nuevo", async () => {
    await cuadernilloListo("ws1", entrada(), ["a"], "C.pdf");
    await cuadernilloListo("ws1", entrada(), ["a"], "C.pdf");
    await cuadernilloListo("ws1", entrada(), ["b"], "C.pdf");
    const claves = H.tamano.mock.calls.map((c) => c[0]);
    expect(claves[0]).toBe(claves[1]);
    expect(claves[2]).not.toBe(claves[0]);
  });
});

describe("cuadernilloDeLaDocente", () => {
  it("plan de otro espacio: 404 y no firma", async () => {
    P.cabecera.mockResolvedValue(null);
    P.obtener.mockResolvedValue(null);
    const r = await cuadernilloDeLaDocente("ws1", "p1");
    expect(r).toMatchObject({ ok: false, status: 404 });
    expect(H.descarga).not.toHaveBeenCalled();
  });
  it("claseId desconocida: 404 y no firma", async () => {
    const r = await cuadernilloDeLaDocente("ws1", "p1", "nada");
    expect(r).toMatchObject({ ok: false, status: 404 });
    expect(H.descarga).not.toHaveBeenCalled();
  });
  it("si R2 o el PDF fallan: 500 con el mensaje exacto y console.error", async () => {
    const espia = vi.spyOn(console, "error").mockImplementation(() => {});
    H.armar.mockRejectedValue(new Error("boom"));
    const r = await cuadernilloDeLaDocente("ws1", "p1");
    expect(r).toEqual({ ok: false, status: 500, error: "No pudimos armar el cuadernillo. Probá de nuevo en un rato." });
    expect(espia).toHaveBeenCalled();
    espia.mockRestore();
  });
  it("si armar falla, no se guarda nada", async () => {
    const espia = vi.spyOn(console, "error").mockImplementation(() => {});
    H.armar.mockRejectedValue(new Error("R2 timeout"));
    const r = await cuadernilloDeLaDocente("ws1", "p1");
    expect(r).toMatchObject({ ok: false, status: 500 });
    expect(H.guardar).not.toHaveBeenCalled();
    espia.mockRestore();
  });
  it("la huella de una clase no cambia si se edita otra clase, y sí si se edita ella", async () => {
    const t = (d: string) => new Date(d);
    const configurar = (a: Date, b: Date) => {
      P.clases.mockResolvedValue([
        { id: "c1", unidadId: "u1", updatedAt: a },
        { id: "c2", unidadId: "u1", updatedAt: b },
      ]);
    };
    const claveDe = async () => {
      H.tamano.mockClear();
      await cuadernilloDeLaDocente("ws1", "p1", "c1");
      return H.tamano.mock.calls[0][0];
    };
    configurar(t("2027-01-01"), t("2027-01-01"));
    const base = await claveDe();
    configurar(t("2027-01-01"), t("2027-02-01"));
    expect(await claveDe()).toBe(base);
    configurar(t("2027-03-01"), t("2027-01-01"));
    expect(await claveDe()).not.toBe(base);
  });
  it("la clave de una clase suelta cambia si cambia su número, aunque su updatedAt sea el mismo", async () => {
    P.clases.mockResolvedValue([
      { id: "c1", unidadId: "u1", updatedAt: new Date("2027-01-01") },
      { id: "c2", unidadId: "u1", updatedAt: new Date("2027-01-01") },
    ]);
    const claveDe = async () => {
      H.tamano.mockClear();
      await cuadernilloDeLaDocente("ws1", "p1", "c2");
      return H.tamano.mock.calls[0][0];
    };
    const base = await claveDe();
    const desplazado = plan();
    desplazado.unidades[0].clases[1].numero = 3;
    P.obtener.mockResolvedValue(desplazado);
    expect(await claveDe()).not.toBe(base);
  });
  it("nombres de descarga: completo y por clase", async () => {
    await cuadernilloDeLaDocente("ws1", "p1");
    expect(H.descarga).toHaveBeenLastCalledWith(expect.any(String), "Cuadernillo - Plan.pdf");
    await cuadernilloDeLaDocente("ws1", "p1", "c2");
    expect(H.descarga).toHaveBeenLastCalledWith(expect.any(String), "Clase 2 - Clase 2.pdf");
  });
  it("la portada usa commercialName y, si falta, el nombre del espacio", async () => {
    await cuadernilloDeLaDocente("ws1", "p1");
    expect(H.armar.mock.calls[0][0].portada.lineas).toContain("Prof. Estudio Luz");
    P.branding.mockResolvedValue(null);
    await cuadernilloDeLaDocente("ws1", "p1", "c1");
    expect(H.armar.mock.calls[1][0].portada.lineas).toContain("Prof. Espacio");
  });
  it("lee la huella antes que el contenido", async () => {
    await cuadernilloDeLaDocente("ws1", "p1");
    expect(P.cabecera.mock.invocationCallOrder[0]).toBeLessThan(P.obtener.mock.invocationCallOrder[0]);
    expect(P.materiales.mock.invocationCallOrder[0]).toBeLessThan(P.obtener.mock.invocationCallOrder[0]);
  });
});

describe("exportar con opciones (diálogo)", () => {
  const conOpciones = (o: Partial<OpcionesExportar["secciones"]>, estilo: OpcionesExportar["estilo"] = "calido"): OpcionesExportar => ({
    estilo,
    secciones: { ...opcionesPorDefecto().secciones, ...o },
  });
  const claveCon = async (o?: OpcionesExportar) => {
    H.tamano.mockClear();
    await cuadernilloDeLaDocente("ws1", "p1", undefined, o);
    return H.tamano.mock.calls[0][0];
  };

  it("cada estilo y cada juego de casillas es otro PDF guardado", async () => {
    const claves = new Set([
      await claveCon(),
      await claveCon(conOpciones({})),
      await claveCon(conOpciones({}, "clasico")),
      await claveCon(conOpciones({ temas: false })),
    ]);
    expect(claves.size).toBe(4);
    expect(await claveCon(conOpciones({}, "clasico"))).toBe(await claveCon(conOpciones({}, "clasico")));
  });

  it("pasa las opciones al armado y nombra el archivo «Planificación»", async () => {
    const o = conOpciones({}, "minimalista");
    await cuadernilloDeLaDocente("ws1", "p1", undefined, o);
    expect(H.armar.mock.calls[0][2]).toEqual(o);
    expect(H.descarga).toHaveBeenLastCalledWith(expect.any(String), "Planificación - Plan.pdf");
  });

  it("el TP modelo y las notas privadas viajan sólo si se marcaron", async () => {
    await cuadernilloDeLaDocente("ws1", "p1", undefined, conOpciones({}));
    let c = H.armar.mock.calls[0][0].unidades[0].clases[0];
    expect(c.notasPrivadas ?? null).toBeNull();
    expect(c.tpModelo ?? null).toBeNull();

    await cuadernilloDeLaDocente("ws1", "p1", undefined, conOpciones({ notasPrivadas: true }));
    c = H.armar.mock.calls[1][0].unidades[0].clases[0];
    expect(c.notasPrivadas).toBe("NOTA SECRETA");
    expect(c.tpModelo ?? null).toBeNull();

    await cuadernilloDeLaDocente("ws1", "p1", undefined, conOpciones({ tpModelo: true }));
    c = H.armar.mock.calls[2][0].unidades[0].clases[0];
    expect(c.tpModelo).toMatchObject({ titulo: "SECRETO" });
    expect(c.notasPrivadas ?? null).toBeNull();
  });

  it("sin los adjuntos no cuenta su peso para el tope de tamaño", async () => {
    const p = plan();
    p.unidades[0].clases[0].materiales = [
      { id: "m9", orden: 0, tipo: "ARCHIVO", titulo: "Enorme", clave: "k", nombreArchivo: "e.pdf", mime: "application/pdf", tamano: MAX_BYTES_CUADERNILLO + 1, url: null, referencia: null },
    ];
    P.obtener.mockResolvedValue(p);
    expect(await cuadernilloDeLaDocente("ws1", "p1", undefined, conOpciones({}))).toMatchObject({ ok: false, status: 413 });
    expect(await cuadernilloDeLaDocente("ws1", "p1", undefined, { estilo: "compacto", secciones: { ...seccionesSoloTitulos(), materiales: true } })).toMatchObject({ ok: true });
  });

  it("la entrada lleva la presentación del plan y la descripción de cada unidad", async () => {
    const p = plan();
    (p as { descripcion: string | null }).descripcion = "Presentación";
    p.unidades[0].descripcion = "Desc U1";
    P.obtener.mockResolvedValue(p);
    await cuadernilloDeLaDocente("ws1", "p1", undefined, conOpciones({ descripcionPlan: true, descripcionUnidad: true }));
    const e = H.armar.mock.calls[0][0];
    expect(e.presentacion).toBe("Presentación");
    expect(e.unidades[0].descripcion).toBe("Desc U1");
  });
});
