import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PlanCompleto } from "./plan-servidor";

const H = vi.hoisted(() => ({
  tamano: vi.fn<(clave: string) => Promise<number | null>>(),
  leer: vi.fn<(clave: string) => Promise<Uint8Array>>(),
  guardar: vi.fn<(clave: string, bytes: Uint8Array, mime: string) => Promise<void>>(),
  descarga: vi.fn<(clave: string, nombre: string) => Promise<string>>(),
  armar: vi.fn<() => Promise<Uint8Array>>(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: {} }));
vi.mock("./plan-almacen", () => ({
  tamanoMaterial: H.tamano,
  leerArchivoMaterial: H.leer,
  guardarArchivoMaterial: H.guardar,
  urlDescargaMaterial: H.descarga,
}));
vi.mock("./cuadernillo", async (orig) => ({ ...(await orig<typeof import("./cuadernillo")>()), armarCuadernillo: H.armar }));

import { claveCuadernillo, cuadernilloListo, entradaDesdePlan, huellaCuadernillo } from "./cuadernillo-servidor";
import { MAX_BYTES_CUADERNILLO, type EntradaCuadernillo } from "./cuadernillo";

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
