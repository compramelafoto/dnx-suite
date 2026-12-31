import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Servidor del banco de consignas y de los documentos: se prueba contra una base falsa en memoria
 * (sólo lo que usa `banco-servidor.ts`), con el mismo estilo que `plan-servidor.test.ts`.
 */

type Fila = Record<string, unknown> & { id: string };
type Tabla = "plan" | "unidad" | "clase" | "material" | "consigna" | "enlace" | "documento" | "item";

const H = vi.hoisted(() => {
  const datos: Record<string, Record<string, unknown>[]> = {
    plan: [], unidad: [], clase: [], material: [], consigna: [], enlace: [], documento: [], item: [],
  };
  let seq = 0;
  return {
    datos,
    nuevoId: (p: string) => `${p}${++seq}`,
    reset: () => {
      for (const k of Object.keys(datos)) datos[k] = [];
      seq = 0;
    },
  };
});

const RELACIONES: Record<string, Record<string, [Tabla, string]>> = {
  unidad: { planificacion: ["plan", "planificacionId"] },
  clase: { planificacion: ["plan", "planificacionId"], unidad: ["unidad", "unidadId"] },
  material: { clase: ["clase", "claseId"], unidad: ["unidad", "unidadId"] },
  consigna: { planificacion: ["plan", "planificacionId"] },
  documento: { planificacion: ["plan", "planificacionId"] },
};

function coincide(tabla: Tabla, fila: Record<string, unknown>, where: Record<string, unknown> = {}): boolean {
  if (Array.isArray(where.OR)) {
    const { OR, ...resto } = where;
    return (OR as Record<string, unknown>[]).some((o) => coincide(tabla, fila, o)) && coincide(tabla, fila, resto);
  }
  return Object.entries(where).every(([k, v]) => {
    const rel = RELACIONES[tabla]?.[k];
    if (rel) {
      const [otra, fk] = rel;
      const relacionada = H.datos[otra].find((f) => f.id === fila[fk]);
      return !!relacionada && coincide(otra, relacionada, v as Record<string, unknown>);
    }
    const actual = fila[k] ?? null;
    if (v && typeof v === "object" && !(v instanceof Date)) {
      const op = v as { in?: unknown[]; not?: unknown };
      if ("in" in op) return (op.in ?? []).includes(actual);
      if ("not" in op) return actual !== (op.not ?? null);
    }
    return actual === (v ?? null);
  });
}

function ordenar(filas: Record<string, unknown>[], orderBy?: Record<string, "asc" | "desc"> | Record<string, "asc" | "desc">[]) {
  const claves = orderBy ? (Array.isArray(orderBy) ? orderBy : [orderBy]) : [];
  return [...filas].sort((a, b) => {
    for (const o of claves) {
      const [k, dir] = Object.entries(o)[0];
      const x = a[k] as number | string;
      const y = b[k] as number | string;
      if (x < y) return dir === "asc" ? -1 : 1;
      if (x > y) return dir === "asc" ? 1 : -1;
    }
    return 0;
  });
}

function borrarEnCascada(tabla: Tabla, fila: Record<string, unknown>) {
  H.datos[tabla] = H.datos[tabla].filter((f) => f !== fila);
  if (tabla === "consigna") for (const e of H.datos.enlace.filter((e) => e.consignaId === fila.id)) borrarEnCascada("enlace", e);
  if (tabla === "documento") for (const i of H.datos.item.filter((i) => i.documentoId === fila.id)) borrarEnCascada("item", i);
}

function delegado(tabla: Tabla) {
  const buscar = (a: { where?: Record<string, unknown> } = {}) => H.datos[tabla].filter((f) => coincide(tabla, f, a.where));
  return {
    findMany: async (a: { where?: Record<string, unknown>; orderBy?: never } = {}) => ordenar(buscar(a), a.orderBy),
    findFirst: async (a: { where?: Record<string, unknown>; orderBy?: never } = {}) => ordenar(buscar(a), a.orderBy)[0] ?? null,
    count: async (a: { where?: Record<string, unknown> } = {}) => buscar(a).length,
    create: async ({ data }: { data: Record<string, unknown> }) => {
      const fila = { id: H.nuevoId(tabla), createdAt: new Date(), ...data };
      H.datos[tabla].push(fila);
      return fila;
    },
    update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
      const fila = H.datos[tabla].find((f) => f.id === where.id);
      if (!fila) throw new Error(`no existe ${tabla} ${where.id}`);
      Object.assign(fila, data);
      return fila;
    },
    delete: async ({ where }: { where: { id: string } }) => {
      const fila = H.datos[tabla].find((f) => f.id === where.id);
      if (!fila) throw new Error(`no existe ${tabla} ${where.id}`);
      borrarEnCascada(tabla, fila);
      return fila;
    },
    deleteMany: async ({ where }: { where: Record<string, unknown> }) => {
      const filas = buscar({ where });
      for (const f of filas) borrarEnCascada(tabla, f);
      return { count: filas.length };
    },
  };
}

vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => {
  const prisma: Record<string, unknown> = {
    docentePlanificacion: delegado("plan"),
    docentePlanUnidad: delegado("unidad"),
    docentePlanClase: delegado("clase"),
    docentePlanMaterial: delegado("material"),
    docenteConsigna: delegado("consigna"),
    docenteConsignaMaterial: delegado("enlace"),
    docentePlanDocumento: delegado("documento"),
    docenteDocumentoItem: delegado("item"),
  };
  prisma.$transaction = async (arg: unknown) =>
    typeof arg === "function" ? (arg as (tx: unknown) => unknown)(prisma) : Promise.all(arg as Promise<unknown>[]);
  return { prisma, Prisma: { DbNull: null } };
});

const B = await import("./banco-servidor");
const { MAX_ITEMS_DOCUMENTO } = await import("./banco");

const WS = "ws1";
const OTRO = "ws2";
const filas = (t: Tabla) => H.datos[t] as Fila[];

/** Siembra una planificación con una unidad, una clase y un material de clase. */
function sembrar(workspaceId = WS, p = "p") {
  const plan = { id: `${p}plan`, workspaceId, titulo: "Fotografía", materia: "Fotografía", anio: "4°", nivel: "SECUNDARIO" };
  const unidad = { id: `${p}u1`, planificacionId: plan.id, orden: 0, titulo: "Unidad 1" };
  const unidad2 = { id: `${p}u2`, planificacionId: plan.id, orden: 1, titulo: "Unidad 2" };
  const clase = { id: `${p}c1`, planificacionId: plan.id, unidadId: unidad.id, orden: 0, titulo: "Luz" };
  const claseU2 = { id: `${p}c2`, planificacionId: plan.id, unidadId: unidad2.id, orden: 0, titulo: "Color" };
  const mat1 = { id: `${p}m1`, claseId: clase.id, unidadId: null, orden: 0, tipo: "ARCHIVO", titulo: "Mapa" };
  const mat2 = { id: `${p}m2`, claseId: null, unidadId: unidad.id, orden: 0, tipo: "ENLACE", titulo: "Texto" };
  H.datos.plan.push(plan);
  H.datos.unidad.push(unidad, unidad2);
  H.datos.clase.push(clase, claseU2);
  H.datos.material.push(mat1, mat2);
  return { plan: plan.id, u1: unidad.id, u2: unidad2.id, c1: clase.id, c2: claseU2.id, m1: mat1.id, m2: mat2.id };
}

const DESARROLLO = { tipo: "DESARROLLO", enunciado: "Explicá la luz dura.", puntaje: 2 };
const VF = { tipo: "VERDADERO_FALSO", enunciado: "La luz dura suaviza.", puntaje: 1, verdadera: false, pideJustificacion: true, puntosJustificacion: 1.5, respuestaJustificacion: "Endurece" };

async function crearConsigna(s: ReturnType<typeof sembrar>, entrada: Record<string, unknown> = DESARROLLO, extra: Partial<{ materiales: { materialId: string; ubicacion: string | null }[]; claseId: string | null; unidadId: string }> = {}) {
  const r = await B.guardarConsigna(WS, {
    planificacionId: s.plan,
    unidadId: extra.unidadId ?? s.u1,
    claseId: extra.claseId ?? null,
    entrada: entrada as never,
    materiales: extra.materiales ?? [],
  });
  if (!r.ok) throw new Error(r.error);
  return r.id;
}

async function crearDoc(s: ReturnType<typeof sembrar>, tipo = "PRUEBA", titulo = "Prueba 1") {
  return B.crearDocumento(WS, { planificacionId: s.plan, unidadId: null, tipo: tipo as never, titulo });
}

beforeEach(() => H.reset());

describe("espacios", () => {
  it("lecturas con un id de otro espacio no encuentran nada", async () => {
    const o = sembrar(OTRO, "o");
    H.datos.consigna.push({ id: "cx", planificacionId: o.plan, unidadId: o.u1, tipo: "DESARROLLO", enunciado: "x", puntaje: 1, orden: 0, temas: "", renglones: 6, pideJustificacion: false });
    H.datos.documento.push({ id: "dx", planificacionId: o.plan, unidadId: null, tipo: "TP", titulo: "T", versiones: 1, semilla: "s", orden: 0 });
    expect(await B.obtenerConsigna(WS, "cx")).toBeNull();
    expect(await B.listarConsignas(WS, o.plan)).toEqual([]);
    expect(await B.listarDocumentos(WS, o.plan)).toEqual([]);
    expect(await B.documentoParaImprimir(WS, "dx")).toBeNull();
  });

  it("las escrituras con ids de otro espacio tiran NO_EXISTE y no tocan nada", async () => {
    const o = sembrar(OTRO, "o");
    H.datos.consigna.push({ id: "cx", planificacionId: o.plan, unidadId: o.u1, tipo: "DESARROLLO", enunciado: "x", puntaje: 1, orden: 0, temas: "", renglones: 6, pideJustificacion: false, archivadaAt: null });
    H.datos.documento.push({ id: "dx", planificacionId: o.plan, unidadId: null, tipo: "GUIA", titulo: "T", versiones: 1, semilla: "s", orden: 0 });
    const entrada = DESARROLLO as never;
    await expect(B.guardarConsigna(WS, { planificacionId: o.plan, unidadId: o.u1, claseId: null, entrada, materiales: [] })).rejects.toThrow("NO_EXISTE");
    await expect(B.guardarConsigna(WS, { id: "cx", planificacionId: o.plan, unidadId: o.u1, claseId: null, entrada, materiales: [] })).rejects.toThrow("NO_EXISTE");
    await expect(B.archivarConsigna(WS, "cx", true)).rejects.toThrow("NO_EXISTE");
    await expect(B.borrarConsigna(WS, "cx")).rejects.toThrow("NO_EXISTE");
    await expect(B.traerConsignas(WS, { ids: ["cx"], planificacionId: "pplan", unidadId: "pu1" })).rejects.toThrow("NO_EXISTE");
    await expect(B.crearDocumento(WS, { planificacionId: o.plan, unidadId: null, tipo: "TP", titulo: "x" })).rejects.toThrow("NO_EXISTE");
    await expect(B.guardarDocumento(WS, "dx", { titulo: "Y", instrucciones: null, versiones: 1, items: [] })).rejects.toThrow("NO_EXISTE");
    await expect(B.regenerarMezcla(WS, "dx")).rejects.toThrow("NO_EXISTE");
    await expect(B.borrarDocumento(WS, "dx")).rejects.toThrow("NO_EXISTE");
    expect(filas("consigna")).toHaveLength(1);
    expect(filas("documento")[0].semilla).toBe("s");
  });
});

describe("guardarConsigna", () => {
  it("una consigna nueva va al final de su unidad y guarda los campos de la validación", async () => {
    const s = sembrar();
    const a = await crearConsigna(s, DESARROLLO);
    const b = await crearConsigna(s, VF);
    const c = await crearConsigna(s, DESARROLLO, { unidadId: s.u2 });
    const orden = (id: string) => filas("consigna").find((f) => f.id === id)!.orden;
    expect([orden(a), orden(b), orden(c)]).toEqual([0, 1, 0]);
    expect(filas("consigna").find((f) => f.id === b)).toMatchObject({
      planificacionId: s.plan, tipo: "VERDADERO_FALSO", verdadera: false, pideJustificacion: true, puntosJustificacion: 1.5, claseId: null,
    });
  });

  it("no copia campos de más que vengan en la entrada", async () => {
    const s = sembrar();
    const id = await crearConsigna(s, { ...DESARROLLO, planificacionId: "otra", workspaceId: OTRO, archivadaAt: new Date() });
    const fila = filas("consigna").find((f) => f.id === id)!;
    expect(fila.planificacionId).toBe(s.plan);
    expect(fila).not.toHaveProperty("workspaceId");
    expect(fila.archivadaAt ?? null).toBeNull();
  });

  it("devuelve el error de validación sin guardar", async () => {
    const s = sembrar();
    const r = await B.guardarConsigna(WS, { planificacionId: s.plan, unidadId: s.u1, claseId: null, entrada: { ...DESARROLLO, enunciado: " " }, materiales: [] });
    expect(r).toEqual({ ok: false, error: "Escribí el enunciado." });
    expect(filas("consigna")).toHaveLength(0);
  });

  it("un material de otra planificación → NO_EXISTE", async () => {
    const s = sembrar();
    const o = sembrar(WS, "o");
    await expect(
      B.guardarConsigna(WS, { planificacionId: s.plan, unidadId: s.u1, claseId: null, entrada: DESARROLLO, materiales: [{ materialId: o.m1, ubicacion: null }] }),
    ).rejects.toThrow("NO_EXISTE");
    expect(filas("consigna")).toHaveLength(0);
  });

  it("una clase de otra unidad → NO_EXISTE; una unidad de otra planificación también", async () => {
    const s = sembrar();
    const o = sembrar(WS, "o");
    await expect(
      B.guardarConsigna(WS, { planificacionId: s.plan, unidadId: s.u1, claseId: s.c2, entrada: DESARROLLO, materiales: [] }),
    ).rejects.toThrow("NO_EXISTE");
    await expect(
      B.guardarConsigna(WS, { planificacionId: s.plan, unidadId: o.u1, claseId: null, entrada: DESARROLLO, materiales: [] }),
    ).rejects.toThrow("NO_EXISTE");
  });

  it("al editar reemplaza los enlaces de material (de clase y de unidad) y conserva el lugar", async () => {
    const s = sembrar();
    const a = await crearConsigna(s, DESARROLLO, { claseId: s.c1, materiales: [{ materialId: s.m1, ubicacion: "arriba" }] });
    const b = await crearConsigna(s, VF);
    const r = await B.guardarConsigna(WS, {
      id: a, planificacionId: s.plan, unidadId: s.u1, claseId: s.c1,
      entrada: { ...DESARROLLO, enunciado: "Otro" },
      materiales: [{ materialId: s.m2, ubicacion: " pie " }, { materialId: s.m2, ubicacion: "repetido" }],
    });
    expect(r).toEqual({ ok: true, id: a });
    expect(filas("enlace").filter((e) => e.consignaId === a)).toEqual([
      expect.objectContaining({ materialId: s.m2, ubicacion: "pie", orden: 0 }),
    ]);
    expect(filas("consigna").find((f) => f.id === a)).toMatchObject({ enunciado: "Otro", orden: 0 });
    expect(filas("consigna").find((f) => f.id === b)!.orden).toBe(1);
  });

  it("editar las opciones: la marca de correcta sigue al texto", async () => {
    const s = sembrar();
    const id = await crearConsigna(s, {
      tipo: "OPCION_MULTIPLE", enunciado: "¿Cuál?", puntaje: 1,
      opciones: [{ texto: "A", correcta: false }, { texto: "B", correcta: true }, { texto: "C", correcta: false }],
    });
    await B.guardarConsigna(WS, {
      id, planificacionId: s.plan, unidadId: s.u1, claseId: null,
      entrada: { tipo: "OPCION_MULTIPLE", enunciado: "¿Cuál?", puntaje: 1, opciones: [{ texto: "C", correcta: false }, { texto: "B", correcta: true }] },
      materiales: [],
    });
    expect(filas("consigna")[0]).toMatchObject({ opciones: ["C", "B"], correcta: 1 });
  });
});

describe("listar, obtener, archivar, borrar", () => {
  it("listarConsignas cuenta los documentos distintos que la usan y filtra", async () => {
    const s = sembrar();
    const a = await crearConsigna(s, { ...DESARROLLO, enunciado: "Luz dura", temas: "luz" });
    const b = await crearConsigna(s, { ...VF, enunciado: "Sombras" });
    await crearConsigna(s, { ...DESARROLLO, enunciado: "Color" }, { unidadId: s.u2 });
    const d1 = await crearDoc(s, "GUIA");
    const d2 = await crearDoc(s, "GUIA", "Guía 2");
    await B.guardarDocumento(WS, d1, { titulo: "G1", instrucciones: null, versiones: 1, items: [{ consignaId: a, texto: null, puntaje: null }] });
    await B.guardarDocumento(WS, d2, { titulo: "G2", instrucciones: null, versiones: 1, items: [{ consignaId: a, texto: null, puntaje: null }] });
    const todas = await B.listarConsignas(WS, s.plan);
    expect(todas).toHaveLength(3);
    expect(todas.find((c) => c.id === a)).toMatchObject({ usos: 2, puntaje: 2, archivada: false, tipo: "DESARROLLO" });
    expect(todas.find((c) => c.id === b)).toMatchObject({ usos: 0, puntaje: 1 });
    expect((await B.listarConsignas(WS, s.plan, { unidadId: s.u2 })).length).toBe(1);
    expect((await B.listarConsignas(WS, s.plan, { tipo: "VERDADERO_FALSO" })).map((c) => c.id)).toEqual([b]);
    expect((await B.listarConsignas(WS, s.plan, { texto: "LUZ" })).map((c) => c.id)).toEqual([a]);
    await B.archivarConsigna(WS, b, true);
    expect((await B.listarConsignas(WS, s.plan)).map((c) => c.id)).not.toContain(b);
    expect((await B.listarConsignas(WS, s.plan, { archivadas: true })).map((c) => c.id)).toEqual([b]);
  });

  it("obtenerConsigna trae los materiales enlazados", async () => {
    const s = sembrar();
    const id = await crearConsigna(s, VF, { materiales: [{ materialId: s.m1, ubicacion: "arriba" }, { materialId: s.m2, ubicacion: null }] });
    const c = await B.obtenerConsigna(WS, id);
    expect(c).toMatchObject({ id, tipo: "VERDADERO_FALSO", puntosJustificacion: 1.5, archivada: false });
    expect(c?.materiales).toEqual([
      { materialId: s.m1, titulo: "Mapa", tipo: "ARCHIVO", ubicacion: "arriba" },
      { materialId: s.m2, titulo: "Texto", tipo: "ENLACE", ubicacion: null },
    ]);
  });

  it("borrar una consigna usada en 2 documentos da el aviso", async () => {
    const s = sembrar();
    const a = await crearConsigna(s);
    for (const t of ["Uno", "Dos"]) {
      const d = await crearDoc(s, "GUIA", t);
      await B.guardarDocumento(WS, d, { titulo: t, instrucciones: null, versiones: 1, items: [{ consignaId: a, texto: null, puntaje: null }] });
    }
    expect(await B.borrarConsigna(WS, a)).toEqual({ ok: false, error: "Esta consigna está en 2 documentos. Podés archivarla." });
    expect(filas("consigna")).toHaveLength(1);
  });

  it("borrar una consigna sin usos la borra con sus enlaces", async () => {
    const s = sembrar();
    const a = await crearConsigna(s, DESARROLLO, { materiales: [{ materialId: s.m1, ubicacion: null }] });
    expect(await B.borrarConsigna(WS, a)).toEqual({ ok: true });
    expect(filas("consigna")).toHaveLength(0);
    expect(filas("enlace")).toHaveLength(0);
  });

  it("archivar una consigna usada no la saca del documento", async () => {
    const s = sembrar();
    const a = await crearConsigna(s);
    const d = await crearDoc(s);
    await B.guardarDocumento(WS, d, { titulo: "P", instrucciones: null, versiones: 1, items: [{ consignaId: a, texto: null, puntaje: null }] });
    await B.archivarConsigna(WS, a, true);
    const doc = await B.documentoParaImprimir(WS, d);
    expect(doc?.items).toHaveLength(1);
    expect(doc?.items[0]).toMatchObject({ tipo: "DESARROLLO", enunciado: "Explicá la luz dura." });
    await B.archivarConsigna(WS, a, false);
    expect(filas("consigna")[0].archivadaAt ?? null).toBeNull();
  });
});

describe("traerConsignas", () => {
  it("copia desde otra planificación del mismo espacio, al final de la unidad, sin clase ni enlaces", async () => {
    const s = sembrar(WS, "a");
    const t = sembrar(WS, "b");
    const x = await crearConsigna(s, DESARROLLO, { claseId: s.c1, materiales: [{ materialId: s.m1, ubicacion: "arriba" }] });
    const y = await crearConsigna(s, VF);
    await crearConsigna(t, DESARROLLO, { unidadId: t.u1 });
    const n = await B.traerConsignas(WS, { ids: [x, y], planificacionId: t.plan, unidadId: t.u1 });
    expect(n).toBe(2);
    const nuevas = filas("consigna").filter((c) => c.planificacionId === t.plan && c.id !== filas("consigna").find((f) => f.planificacionId === t.plan)!.id);
    expect(nuevas.map((c) => [c.tipo, c.unidadId, c.claseId ?? null, c.orden, c.archivadaAt ?? null])).toEqual([
      ["DESARROLLO", t.u1, null, 1, null],
      ["VERDADERO_FALSO", t.u1, null, 2, null],
    ]);
    expect(filas("enlace")).toHaveLength(1);
    expect(filas("consigna").filter((c) => c.planificacionId === s.plan)).toHaveLength(2);
  });

  it("un id de otro espacio o de la misma planificación → NO_EXISTE y no copia nada", async () => {
    const s = sembrar(WS, "a");
    const t = sembrar(WS, "b");
    const o = sembrar(OTRO, "o");
    const propia = await crearConsigna(s);
    H.datos.consigna.push({ id: "ajena", planificacionId: o.plan, unidadId: o.u1, tipo: "DESARROLLO", enunciado: "x", puntaje: 1, orden: 0, temas: "", renglones: 6, pideJustificacion: false });
    await expect(B.traerConsignas(WS, { ids: [propia, "ajena"], planificacionId: t.plan, unidadId: t.u1 })).rejects.toThrow("NO_EXISTE");
    await expect(B.traerConsignas(WS, { ids: [propia], planificacionId: s.plan, unidadId: s.u1 })).rejects.toThrow("NO_EXISTE");
    await expect(B.traerConsignas(WS, { ids: [propia], planificacionId: t.plan, unidadId: s.u1 })).rejects.toThrow("NO_EXISTE");
    expect(filas("consigna")).toHaveLength(2);
  });
});

describe("documentos", () => {
  it("crearDocumento guarda una semilla y va al final; listarDocumentos resume ítems y puntos", async () => {
    const s = sembrar();
    const a = await crearConsigna(s, DESARROLLO);
    const b = await crearConsigna(s, VF);
    const d1 = await crearDoc(s, "PRUEBA", "Uno");
    const d2 = await crearDoc(s, "GUIA", "Dos");
    expect(filas("documento").map((d) => [d.titulo, d.orden, d.versiones])).toEqual([["Uno", 0, 1], ["Dos", 1, 1]]);
    expect(typeof filas("documento")[0].semilla).toBe("string");
    expect(filas("documento")[0].semilla).not.toBe("");
    await B.guardarDocumento(WS, d1, { titulo: "Uno", instrucciones: null, versiones: 2, items: [{ consignaId: a, texto: null, puntaje: "3,5" }, { consignaId: b, texto: null, puntaje: null }] });
    const lista = await B.listarDocumentos(WS, s.plan);
    expect(lista.map((d) => d.id)).toEqual([d1, d2]);
    expect(lista[0]).toMatchObject({ tipo: "PRUEBA", titulo: "Uno", items: 2, puntos: 6, versiones: 2 });
    expect(lista[1]).toMatchObject({ items: 0, puntos: 0 });
  });

  it("crearDocumento con unidad de otra planificación → NO_EXISTE", async () => {
    const s = sembrar();
    const o = sembrar(WS, "o");
    await expect(B.crearDocumento(WS, { planificacionId: s.plan, unidadId: o.u1, tipo: "TP", titulo: "x" })).rejects.toThrow("NO_EXISTE");
  });

  it("un bloque de texto en una PRUEBA da error y no guarda", async () => {
    const s = sembrar();
    const a = await crearConsigna(s);
    const d = await crearDoc(s, "PRUEBA");
    const r = await B.guardarDocumento(WS, d, { titulo: "P", instrucciones: null, versiones: 1, items: [{ consignaId: a, texto: null, puntaje: null }, { consignaId: null, texto: "Leé esto", puntaje: null }] });
    expect(r.ok).toBe(false);
    expect(filas("item")).toHaveLength(0);
  });

  it("la misma consigna dos veces en un documento da error y no guarda", async () => {
    const s = sembrar();
    const a = await crearConsigna(s);
    const b = await crearConsigna(s, { ...DESARROLLO, enunciado: "Otra" });
    const d = await crearDoc(s, "PRUEBA");
    const item = (consignaId: string) => ({ consignaId, texto: null, puntaje: null });
    const r = await B.guardarDocumento(WS, d, { titulo: "P", instrucciones: null, versiones: 1, items: [item(a), item(b), item(a)] });
    expect(r).toEqual({ ok: false, error: "Esa consigna ya está en el documento." });
    expect(filas("item")).toHaveLength(0);
    expect((await B.guardarDocumento(WS, d, { titulo: "P", instrucciones: null, versiones: 1, items: [item(a), item(b)] })).ok).toBe(true);
  });

  it("una GUIA con versiones: 3 guarda 1 y acepta bloques de texto", async () => {
    const s = sembrar();
    const d = await crearDoc(s, "GUIA");
    const r = await B.guardarDocumento(WS, d, { titulo: " Guía ", instrucciones: " Leé ", versiones: 3, items: [{ consignaId: null, texto: "Intro", puntaje: null }] });
    expect(r).toEqual({ ok: true });
    expect(filas("documento")[0]).toMatchObject({ titulo: "Guía", instrucciones: "Leé", versiones: 1 });
    expect(filas("item")).toEqual([expect.objectContaining({ documentoId: d, orden: 0, texto: "Intro", consignaId: null })]);
  });

  it("valida versiones, título, tope de ítems, puntaje y que lleve consignas si tiene nota", async () => {
    const s = sembrar();
    const a = await crearConsigna(s);
    const d = await crearDoc(s, "PRUEBA");
    const ok = { titulo: "P", instrucciones: null, versiones: 1, items: [{ consignaId: a, texto: null, puntaje: null as string | number | null }] };
    expect((await B.guardarDocumento(WS, d, { ...ok, versiones: 5 })).ok).toBe(false);
    expect((await B.guardarDocumento(WS, d, { ...ok, versiones: 0 })).ok).toBe(false);
    expect((await B.guardarDocumento(WS, d, { ...ok, titulo: " " })).ok).toBe(false);
    expect((await B.guardarDocumento(WS, d, { ...ok, items: [] })).ok).toBe(false);
    expect((await B.guardarDocumento(WS, d, { ...ok, items: [{ consignaId: a, texto: null, puntaje: 0 }] })).ok).toBe(false);
    expect((await B.guardarDocumento(WS, d, { ...ok, items: [{ consignaId: a, texto: null, puntaje: 101 }] })).ok).toBe(false);
    const muchos = Array.from({ length: MAX_ITEMS_DOCUMENTO + 1 }, () => ({ consignaId: a, texto: null, puntaje: null }));
    expect((await B.guardarDocumento(WS, d, { ...ok, items: muchos })).ok).toBe(false);
    expect((await B.guardarDocumento(WS, d, { ...ok, versiones: 4 })).ok).toBe(true);
    expect(filas("documento")[0].versiones).toBe(4);
  });

  it("consignas archivadas: se rechazan si el documento no las tenía; si ya las tenía, se conservan", async () => {
    const s = sembrar();
    const a = await crearConsigna(s);
    const b = await crearConsigna(s, VF);
    const d = await crearDoc(s, "GUIA");
    await B.guardarDocumento(WS, d, { titulo: "G", instrucciones: null, versiones: 1, items: [{ consignaId: a, texto: null, puntaje: null }] });
    await B.archivarConsigna(WS, a, true);
    await B.archivarConsigna(WS, b, true);
    const conservada = await B.guardarDocumento(WS, d, { titulo: "G2", instrucciones: null, versiones: 1, items: [{ consignaId: a, texto: null, puntaje: 4 }] });
    expect(conservada).toEqual({ ok: true });
    const nueva = await B.guardarDocumento(WS, d, { titulo: "G3", instrucciones: null, versiones: 1, items: [{ consignaId: a, texto: null, puntaje: null }, { consignaId: b, texto: null, puntaje: null }] });
    expect(nueva.ok).toBe(false);
    expect(filas("item")).toEqual([expect.objectContaining({ consignaId: a, puntaje: 4 })]);
  });

  it("una consigna de otra planificación → NO_EXISTE", async () => {
    const s = sembrar();
    const o = sembrar(WS, "o");
    const ajena = await B.guardarConsigna(WS, { planificacionId: o.plan, unidadId: o.u1, claseId: null, entrada: DESARROLLO, materiales: [] });
    const d = await crearDoc(s, "GUIA");
    await expect(
      B.guardarDocumento(WS, d, { titulo: "G", instrucciones: null, versiones: 1, items: [{ consignaId: (ajena as { id: string }).id, texto: null, puntaje: null }] }),
    ).rejects.toThrow("NO_EXISTE");
  });

  it("regenerarMezcla cambia la semilla y borrarDocumento lo borra con sus ítems", async () => {
    const s = sembrar();
    const a = await crearConsigna(s);
    const d = await crearDoc(s, "PRUEBA");
    await B.guardarDocumento(WS, d, { titulo: "P", instrucciones: null, versiones: 2, items: [{ consignaId: a, texto: null, puntaje: null }] });
    const antes = filas("documento")[0].semilla;
    await B.regenerarMezcla(WS, d);
    expect(filas("documento")[0].semilla).not.toBe(antes);
    await B.borrarDocumento(WS, d);
    expect(filas("documento")).toHaveLength(0);
    expect(filas("item")).toHaveLength(0);
    expect(filas("consigna")).toHaveLength(1);
  });
});

describe("obtenerDocumento", () => {
  it("trae los ítems tal como se editan; otro espacio no encuentra nada", async () => {
    const s = sembrar();
    const a = await crearConsigna(s, VF);
    const d = await B.crearDocumento(WS, { planificacionId: s.plan, unidadId: s.u1, tipo: "GUIA", titulo: "Guía" });
    await B.guardarDocumento(WS, d, { titulo: "Guía", instrucciones: "Leé", versiones: 1, items: [{ consignaId: null, texto: "Intro", puntaje: null }, { consignaId: a, texto: null, puntaje: "2,5" }] });
    expect(await B.obtenerDocumento(WS, d)).toEqual({
      id: d, planificacionId: s.plan, unidadId: s.u1, tipo: "GUIA", titulo: "Guía", instrucciones: "Leé", versiones: 1,
      items: [{ consignaId: null, texto: "Intro", puntaje: null }, { consignaId: a, texto: null, puntaje: 2.5 }],
    });
    expect(await B.obtenerDocumento(OTRO, d)).toBeNull();
    const lista = await B.listarConsignas(WS, s.plan);
    expect(lista[0].puntosJustificacion).toBe(1.5);
  });
});

describe("documentoParaImprimir", () => {
  it("junta una sola vez el material compartido con sus ubicaciones y suma los puntos", async () => {
    const s = sembrar();
    const a = await crearConsigna(s, { ...DESARROLLO, puntaje: 2 }, { materiales: [{ materialId: s.m1, ubicacion: "arriba" }, { materialId: s.m2, ubicacion: null }] });
    const b = await crearConsigna(s, VF, { materiales: [{ materialId: s.m1, ubicacion: "abajo" }] });
    const c = await crearConsigna(s, { ...DESARROLLO, enunciado: "Otra", puntaje: 1 }, { materiales: [{ materialId: s.m1, ubicacion: "arriba" }] });
    const d = await crearDoc(s, "PRUEBA", "Final");
    await B.guardarDocumento(WS, d, {
      titulo: "Final", instrucciones: "Con lapicera", versiones: 2,
      items: [
        { consignaId: a, texto: null, puntaje: 5 },
        { consignaId: b, texto: null, puntaje: null },
        { consignaId: c, texto: null, puntaje: null },
      ],
    });
    const doc = await B.documentoParaImprimir(WS, d);
    expect(doc).toMatchObject({ tipo: "PRUEBA", titulo: "Final", instrucciones: "Con lapicera", versiones: 2, materia: "Fotografía", anio: "4°" });
    expect(doc?.semilla).toBe(filas("documento")[0].semilla);
    expect(doc?.materiales).toEqual([
      { titulo: "Mapa", tipo: "ARCHIVO", ubicaciones: ["arriba", "abajo"] },
      { titulo: "Texto", tipo: "ENLACE", ubicaciones: [] },
    ]);
    // 5 (puntaje del ítem) + (1 + 1,5 de justificación) + 1
    expect(doc?.puntosTotales).toBe(8.5);
    expect(doc?.items.map((i) => (i.tipo === null ? 0 : i.puntos))).toEqual([5, 2.5, 1]);
    expect(doc?.items[1]).toMatchObject({ tipo: "VERDADERO_FALSO", verdadera: false, pideJustificacion: true, puntosJustificacion: 1.5, respuestaJustificacion: "Endurece", opciones: null, correcta: null });
  });

  it("los bloques de texto salen como ítems sin tipo, en orden", async () => {
    const s = sembrar();
    const a = await crearConsigna(s);
    const d = await crearDoc(s, "CUADERNILLO");
    await B.guardarDocumento(WS, d, { titulo: "C", instrucciones: null, versiones: 1, items: [{ consignaId: null, texto: "Intro", puntaje: null }, { consignaId: a, texto: null, puntaje: null }] });
    const doc = await B.documentoParaImprimir(WS, d);
    expect(doc?.items[0]).toMatchObject({ tipo: null, texto: "Intro" });
    expect(doc?.items[1]).toMatchObject({ tipo: "DESARROLLO", renglones: 6, puntos: 2 });
    expect(doc?.puntosTotales).toBe(2);
  });
});
