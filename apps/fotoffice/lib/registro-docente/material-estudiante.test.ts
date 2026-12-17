import { beforeEach, describe, expect, it, vi } from "vitest";

type Fila = Record<string, unknown>;

/** Base simulada en memoria (filtros por igualdad, `in` y `not`), como la de tp-estudiante.test.ts. */
const B = vi.hoisted(() => {
  const datos: Record<string, Fila[]> = {};
  const esObjeto = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !(v instanceof Date) && !Array.isArray(v);
  const cumple = (f: Fila, w: Record<string, unknown> = {}): boolean =>
    Object.entries(w).every(([k, v]) => {
      if (esObjeto(v) && "in" in v) return (v.in as unknown[]).includes(f[k]);
      if (esObjeto(v) && "not" in v) return (f[k] ?? null) !== (v.not ?? null);
      return (f[k] ?? null) === (v ?? null);
    });
  const consultas: string[] = [];
  const tabla = (nombre: string) => {
    datos[nombre] ??= [];
    return {
      findFirst: async (a: { where: Record<string, unknown> }) => {
        consultas.push(`${nombre}.findFirst`);
        const f = datos[nombre]!.find((x) => cumple(x, a.where));
        return f ? { ...f } : null;
      },
      findMany: async (a: { where?: Record<string, unknown> } = {}) => {
        consultas.push(`${nombre}.findMany`);
        return datos[nombre]!.filter((x) => cumple(x, a.where)).map((x) => ({ ...x }));
      },
    };
  };
  const prisma = {
    docenteEstudiante: tabla("docenteEstudiante"),
    docenteCurso: tabla("docenteCurso"),
    docentePlanificacion: tabla("docentePlanificacion"),
    docentePlanUnidad: tabla("docentePlanUnidad"),
    docentePlanClase: tabla("docentePlanClase"),
    docentePlanMaterial: tabla("docentePlanMaterial"),
    docenteAvance: tabla("docenteAvance"),
  };
  return {
    datos,
    consultas,
    prisma,
    vaciar: () => {
      for (const k of Object.keys(datos)) datos[k] = [];
      consultas.length = 0;
    },
  };
});

const M = vi.hoisted(() => ({
  urlVista: vi.fn(async (clave: string, nombre: string) => `https://firmada.test/${clave}/${nombre}`),
  listo: vi.fn(),
  datos: vi.fn(),
  obtener: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: B.prisma }));
vi.mock("./plan-almacen", () => ({ urlVistaMaterial: M.urlVista }));
vi.mock("./cuentas-servidor", () => ({ datosDeLaDocente: M.datos }));
vi.mock("./plan-servidor", () => ({ obtenerPlanificacion: M.obtener }));
vi.mock("./cuadernillo-servidor", async (orig) => ({ ...(await orig<typeof import("./cuadernillo-servidor")>()), cuadernilloListo: M.listo }));

import { avisosParaTraer, cuadernilloParaCuenta, cursosConPlanificacion, materialDelCursoParaCuenta, urlMaterialParaCuenta } from "./material-estudiante";

const WS = "ws1";
const USER = 7;
const F = new Date("2027-04-01T10:00:00.000Z");

function sembrar(extra: { curso?: Fila; estudiante?: Fila } = {}) {
  B.datos.docenteEstudiante!.push({ id: "e1", workspaceId: WS, cursoId: "k1", userId: USER, bajaAt: null, ...extra.estudiante });
  B.datos.docenteCurso!.push({ id: "k1", workspaceId: WS, planificacionId: "p1", materia: "Fotografía", cicloLectivo: 2027, archivadoAt: null, ...extra.curso });
  B.datos.docentePlanificacion!.push({ id: "p1", workspaceId: WS });
  B.datos.docentePlanUnidad!.push({ id: "u1", planificacionId: "p1", orden: 0, updatedAt: F });
  B.datos.docentePlanClase!.push(
    { id: "c1", planificacionId: "p1", unidadId: "u1", orden: 0, titulo: "Luz", paraTraer: "Cámara", updatedAt: F },
    { id: "c2", planificacionId: "p1", unidadId: "u1", orden: 1, titulo: "Encuadre", paraTraer: "  Trípode  ", updatedAt: F },
  );
}

function planDePrueba() {
  const clase = (id: string, numero: number) => ({
    id, unidadId: "u1", orden: numero - 1, numero, titulo: `Clase ${numero}`, temas: "t", tarea: null, paraTraer: "Tijera",
    tpModelo: { titulo: "SECRETO-TP", consignas: [] }, notasPrivadas: "NOTA-SECRETA",
    materiales: [
      { id: "m1", orden: 0, tipo: "ARCHIVO", titulo: "Apunte", clave: "k/apunte.pdf", nombreArchivo: "apunte.pdf", mime: "application/pdf", tamano: 100, url: null, referencia: null },
      { id: "m2", orden: 1, tipo: "ENLACE", titulo: "Link", clave: null, nombreArchivo: null, mime: null, tamano: null, url: "https://x.y", referencia: null },
      { id: "m3", orden: 2, tipo: "REFERENCIA", titulo: "Libro", clave: null, nombreArchivo: null, mime: null, tamano: null, url: null, referencia: "Barthes" },
    ],
  });
  return {
    id: "p1", titulo: "Plan", materia: "Fotografía", anio: "2027", nivel: "TERCIARIO", descripcion: null, copiadaDeId: null, copiadaDeVersionId: null,
    unidades: [{ id: "u1", orden: 0, titulo: "U1", descripcion: null, clases: [clase("c1", 1), clase("c2", 2)] }],
  };
}

beforeEach(() => {
  B.vaciar();
  vi.clearAllMocks();
  M.datos.mockResolvedValue({ docente: "Belén", curso: "3° B", escuela: "ISET N.° 18" });
  M.obtener.mockResolvedValue(planDePrueba());
  M.listo.mockResolvedValue({ ok: true, url: "https://pdf.test/x" });
});

describe("avisosParaTraer", () => {
  it("aviso de la próxima clase según los avances", async () => {
    sembrar();
    expect((await avisosParaTraer(USER)).get("k1")).toEqual({ cursoId: "k1", numero: 1, titulo: "Luz", paraTraer: "Cámara" });
    B.datos.docenteAvance!.push({ cursoId: "k1", planClaseId: "c1", estado: "COMPLETA" });
    expect((await avisosParaTraer(USER)).get("k1")).toEqual({ cursoId: "k1", numero: 2, titulo: "Encuadre", paraTraer: "Trípode" });
    B.datos.docenteAvance!.push({ cursoId: "k1", planClaseId: "c2", estado: "PARCIAL" });
    expect((await avisosParaTraer(USER)).get("k1")?.numero).toBe(2);
  });

  it("sin aviso si la próxima clase no tiene paraTraer", async () => {
    sembrar();
    B.datos.docentePlanClase![0]!.paraTraer = "   ";
    expect((await avisosParaTraer(USER)).size).toBe(0);
    B.datos.docentePlanClase![0]!.paraTraer = null;
    expect((await avisosParaTraer(USER)).size).toBe(0);
  });

  it("sin aviso ni material si el estudiante está dado de baja o el curso archivado", async () => {
    sembrar({ estudiante: { bajaAt: F } });
    expect((await avisosParaTraer(USER)).size).toBe(0);
    expect(await materialDelCursoParaCuenta(USER, "k1")).toBeNull();
    B.vaciar();
    sembrar({ curso: { archivadoAt: F } });
    expect((await avisosParaTraer(USER)).size).toBe(0);
    expect(await materialDelCursoParaCuenta(USER, "k1")).toBeNull();
    expect(await cuadernilloParaCuenta(USER, "k1")).toMatchObject({ ok: false, status: 404 });
    expect(M.listo).not.toHaveBeenCalled();
  });

  it("no mira a otro estudiante ni usa una consulta por curso", async () => {
    sembrar();
    B.datos.docenteEstudiante!.push({ id: "e2", workspaceId: WS, cursoId: "k2", userId: 99, bajaAt: null });
    B.datos.docenteCurso!.push({ id: "k2", workspaceId: WS, planificacionId: "p1", materia: "X", cicloLectivo: 2027, archivadoAt: null });
    B.consultas.length = 0;
    const r = await avisosParaTraer(USER);
    expect([...r.keys()]).toEqual(["k1"]);
    expect(B.consultas.length).toBe(5);
  });
});

describe("cursosConPlanificacion", () => {
  it("sólo los cursos vigentes con planificación de la cuenta", async () => {
    sembrar();
    B.datos.docenteEstudiante!.push({ id: "e2", workspaceId: WS, cursoId: "k2", userId: USER, bajaAt: null });
    B.datos.docenteCurso!.push({ id: "k2", workspaceId: WS, planificacionId: null, materia: "X", cicloLectivo: 2027, archivadoAt: null });
    B.datos.docenteEstudiante!.push({ id: "e3", workspaceId: WS, cursoId: "k3", userId: 99, bajaAt: null });
    B.datos.docenteCurso!.push({ id: "k3", workspaceId: WS, planificacionId: "p1", materia: "Y", cicloLectivo: 2027, archivadoAt: null });
    expect([...(await cursosConPlanificacion(USER))]).toEqual(["k1"]);
  });
});

describe("materialDelCursoParaCuenta", () => {
  it("nunca incluye notasPrivadas ni tpModelo", async () => {
    sembrar();
    const r = await materialDelCursoParaCuenta(USER, "k1");
    expect(r).not.toBeNull();
    const texto = JSON.stringify(r);
    expect(texto).not.toContain("NOTA-SECRETA");
    expect(texto).not.toContain("SECRETO-TP");
    expect(texto).not.toContain("notasPrivadas");
    expect(texto).not.toContain("tpModelo");
    expect(texto).not.toContain("k/apunte.pdf");
    expect(r).toMatchObject({ cursoId: "k1", curso: "3° B", escuela: "ISET N.° 18", docente: "Belén" });
    expect(r!.unidades[0]!.clases[0]!.materiales[0]).toEqual({ id: "m1", tipo: "ARCHIVO", titulo: "Apunte", nombreArchivo: "apunte.pdf", tamano: 100 });
  });

  it("no devuelve un enlace con URL inválida", async () => {
    sembrar();
    const plan = planDePrueba();
    plan.unidades[0]!.clases[0]!.materiales.push({ id: "m9", orden: 3, tipo: "ENLACE", titulo: "Malo", clave: null, nombreArchivo: null, mime: null, tamano: null, url: "javascript:alert(1)", referencia: null });
    M.obtener.mockResolvedValue(plan);
    const texto = JSON.stringify(await materialDelCursoParaCuenta(USER, "k1"));
    expect(texto).not.toContain("javascript:");
    expect(texto).toContain("https://x.y");
  });

  it("devuelve null para un curso sin planificación o de otra cuenta", async () => {
    sembrar({ curso: { planificacionId: null } });
    expect(await materialDelCursoParaCuenta(USER, "k1")).toBeNull();
    B.vaciar();
    sembrar();
    expect(await materialDelCursoParaCuenta(123, "k1")).toBeNull();
  });
});

describe("urlMaterialParaCuenta", () => {
  it("firma el archivo y devuelve la URL del enlace de su planificación", async () => {
    sembrar();
    B.datos.docentePlanMaterial!.push(
      { id: "m1", claseId: "c1", tipo: "ARCHIVO", titulo: "Apunte", clave: "k/apunte.pdf", nombreArchivo: "apunte.pdf", tamano: 100, url: null },
      { id: "m2", claseId: "c1", tipo: "ENLACE", titulo: "Link", clave: null, nombreArchivo: null, tamano: null, url: "https://x.y" },
      { id: "m4", claseId: "c1", tipo: "ARCHIVO", titulo: "Sin confirmar", clave: null, nombreArchivo: null, tamano: null, url: null },
    );
    expect(await urlMaterialParaCuenta(USER, "m1")).toBe("https://firmada.test/k/apunte.pdf/apunte.pdf");
    expect(await urlMaterialParaCuenta(USER, "m2")).toBe("https://x.y");
    expect(await urlMaterialParaCuenta(USER, "m4")).toBeNull();
  });

  it("devuelve null si la planificación es de otro espacio", async () => {
    sembrar();
    B.datos.docentePlanificacion![0]!.workspaceId = "otro-espacio";
    B.datos.docentePlanMaterial!.push({ id: "m1", claseId: "c1", tipo: "ARCHIVO", titulo: "Apunte", clave: "k/apunte.pdf", nombreArchivo: "apunte.pdf", tamano: 100, url: null });
    expect(await urlMaterialParaCuenta(USER, "m1")).toBeNull();
    expect(M.urlVista).not.toHaveBeenCalled();
  });

  it("devuelve null para un material de otra planificación", async () => {
    sembrar();
    B.datos.docentePlanClase!.push({ id: "cx", planificacionId: "otro", unidadId: "ux", orden: 0, titulo: "Ajena", paraTraer: null, updatedAt: F });
    B.datos.docentePlanMaterial!.push({ id: "mx", claseId: "cx", tipo: "ARCHIVO", titulo: "Ajeno", clave: "k/ajeno.pdf", nombreArchivo: "a.pdf", tamano: 5, url: null });
    expect(await urlMaterialParaCuenta(USER, "mx")).toBeNull();
    expect(await urlMaterialParaCuenta(USER, "no-existe")).toBeNull();
    expect(M.urlVista).not.toHaveBeenCalled();
  });
});

describe("cuadernilloParaCuenta", () => {
  it("usa una huella distinta por curso", async () => {
    sembrar();
    B.datos.docenteEstudiante!.push({ id: "e3", workspaceId: WS, cursoId: "k3", userId: USER, bajaAt: null });
    B.datos.docenteCurso!.push({ id: "k3", workspaceId: WS, planificacionId: "p1", materia: "Fotografía", cicloLectivo: 2027, archivadoAt: null });
    await cuadernilloParaCuenta(USER, "k1");
    await cuadernilloParaCuenta(USER, "k3");
    const [ws1, entrada, huella1, nombre] = M.listo.mock.calls[0]!;
    const huella2 = M.listo.mock.calls[1]![2];
    expect(ws1).toBe(WS);
    expect(huella1).not.toEqual(huella2);
    expect(huella1).toContain("curso:k1");
    expect(nombre).toBe("Cuadernillo - Fotografía.pdf");
    expect(entrada.portada).toEqual({ titulo: "Fotografía", lineas: ["3° B", "ISET N.° 18", "Prof. Belén", "Ciclo lectivo 2027"] });
  });

  it("la huella de una clase suelta cambia si cambia su número, aunque su updatedAt sea el mismo", async () => {
    sembrar();
    await cuadernilloParaCuenta(USER, "k1", "c2");
    const desplazado = planDePrueba();
    desplazado.unidades[0]!.clases[1]!.numero = 3;
    M.obtener.mockResolvedValue(desplazado);
    await cuadernilloParaCuenta(USER, "k1", "c2");
    expect(M.listo.mock.calls[0]![2]).not.toEqual(M.listo.mock.calls[1]![2]);
  });

  it("con claseId pide sólo esa clase y la nombra", async () => {
    sembrar();
    await cuadernilloParaCuenta(USER, "k1", "c2");
    expect(M.listo.mock.calls[0]![3]).toBe("Clase 2 - Clase 2.pdf");
    expect(await cuadernilloParaCuenta(USER, "k1", "ajena")).toMatchObject({ ok: false, status: 404 });
  });
});
