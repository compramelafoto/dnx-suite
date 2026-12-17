import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Avance por curso y libro de temas, contra una base falsa en memoria (sólo lo que usan
 * `avance-servidor.ts`, `obtenerPlanificacion`, `borrarClase`/`guardarClase` y `guardarAsistencia`).
 */

type Tabla = "curso" | "escuela" | "plan" | "unidad" | "clase" | "material" | "dclase" | "avance" | "asistencia";

const H = vi.hoisted(() => {
  const datos: Record<string, Record<string, unknown>[]> = {};
  let seq = 0;
  return {
    datos,
    nuevoId: (p: string) => `${p}${++seq}`,
    reset: () => {
      for (const k of ["curso", "escuela", "plan", "unidad", "clase", "material", "dclase", "avance", "asistencia"]) datos[k] = [];
      seq = 0;
    },
  };
});

const RELACIONES: Record<string, Record<string, [Tabla, string]>> = {
  unidad: { planificacion: ["plan", "planificacionId"] },
  clase: { planificacion: ["plan", "planificacionId"], unidad: ["unidad", "unidadId"] },
  material: { clase: ["clase", "claseId"] },
  avance: { curso: ["curso", "cursoId"] },
};

function coincide(tabla: Tabla, fila: Record<string, unknown>, where: Record<string, unknown> = {}): boolean {
  return Object.entries(where).every(([k, v]) => {
    const rel = RELACIONES[tabla]?.[k];
    if (rel) {
      const [otra, fk] = rel;
      const relacionada = H.datos[otra].find((f) => f.id === fila[fk]);
      return !!relacionada && coincide(otra, relacionada, v as Record<string, unknown>);
    }
    const actual = fila[k] ?? null;
    if (v instanceof Date) return actual instanceof Date && actual.getTime() === v.getTime();
    if (v && typeof v === "object") {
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
      const x = a[k] as number;
      const y = b[k] as number;
      if (x < y) return dir === "asc" ? -1 : 1;
      if (x > y) return dir === "asc" ? 1 : -1;
    }
    return 0;
  });
}

function borrarEnCascada(tabla: Tabla, fila: Record<string, unknown>) {
  H.datos[tabla] = H.datos[tabla].filter((f) => f !== fila);
  if (tabla === "unidad") for (const c of H.datos.clase.filter((c) => c.unidadId === fila.id)) borrarEnCascada("clase", c);
  if (tabla === "clase") {
    for (const m of H.datos.material.filter((m) => m.claseId === fila.id)) borrarEnCascada("material", m);
    for (const a of H.datos.avance.filter((a) => a.planClaseId === fila.id)) a.planClaseId = null;
  }
  if (tabla === "dclase") for (const a of H.datos.avance.filter((a) => a.claseId === fila.id)) borrarEnCascada("avance", a);
}

/** Lo que devuelve una fila: a un día del registro se le agregan sus asistencias (las pide `guardarAsistencia`). */
function conRelaciones(tabla: Tabla, fila: Record<string, unknown>) {
  if (tabla !== "dclase") return fila;
  return { ...fila, asistencias: H.datos.asistencia.filter((a) => a.claseId === fila.id) };
}

function delegado(tabla: Tabla) {
  const buscar = (a: { where?: Record<string, unknown> } = {}) => H.datos[tabla].filter((f) => coincide(tabla, f, a.where));
  const crear = (data: Record<string, unknown>) => {
    const fila = { id: H.nuevoId(tabla), createdAt: new Date(), ...data };
    H.datos[tabla].push(fila);
    return fila;
  };
  return {
    findMany: async (a: { where?: Record<string, unknown>; orderBy?: never } = {}) => ordenar(buscar(a), a.orderBy),
    findFirst: async (a: { where?: Record<string, unknown>; orderBy?: never } = {}) => ordenar(buscar(a), a.orderBy)[0] ?? null,
    count: async (a: { where?: Record<string, unknown> } = {}) => buscar(a).length,
    create: async ({ data }: { data: Record<string, unknown> }) => crear(data),
    update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
      const fila = H.datos[tabla].find((f) => f.id === where.id);
      if (!fila) throw new Error(`no existe ${tabla} ${where.id}`);
      return Object.assign(fila, data);
    },
    updateMany: async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
      const filas = buscar({ where });
      for (const f of filas) Object.assign(f, data);
      return { count: filas.length };
    },
    upsert: async ({ where, create, update }: { where: Record<string, Record<string, unknown>>; create: Record<string, unknown>; update: Record<string, unknown> }) => {
      const clave = Object.values(where)[0];
      const fila = buscar({ where: clave })[0];
      return conRelaciones(tabla, fila ? Object.assign(fila, update) : crear(create));
    },
    delete: async ({ where }: { where: { id: string } }) => {
      const fila = H.datos[tabla].find((f) => f.id === where.id);
      if (!fila) throw new Error(`no existe ${tabla} ${where.id}`);
      borrarEnCascada(tabla, fila);
      return fila;
    },
  };
}

vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => {
  const prisma: Record<string, unknown> = {
    docenteCurso: delegado("curso"),
    docenteEscuela: delegado("escuela"),
    docentePlanificacion: delegado("plan"),
    docentePlanUnidad: delegado("unidad"),
    docentePlanClase: delegado("clase"),
    docentePlanMaterial: delegado("material"),
    docenteClase: delegado("dclase"),
    docenteAvance: delegado("avance"),
    docenteAsistencia: delegado("asistencia"),
  };
  prisma.$transaction = async (arg: unknown) =>
    typeof arg === "function" ? (arg as (tx: unknown) => unknown)(prisma) : Promise.all(arg as Promise<unknown>[]);
  return { prisma, Prisma: { DbNull: null } };
});
vi.mock("./plan-almacen", () => ({
  almacenPlanConfigurado: () => true,
  urlSubidaMaterial: async () => "",
  urlVistaMaterial: async () => "",
  tamanoMaterial: async () => null,
  copiarMaterial: async () => {},
  esArchivoInexistente: () => false,
  borrarArchivoMaterial: async () => {},
}));

const A = await import("./avance-servidor");
const P = await import("./plan-servidor");
const S = await import("./servidor");

const WS = "ws1";
const fila = (tabla: Tabla, data: Record<string, unknown>) => {
  const f = { id: H.nuevoId(tabla), createdAt: new Date(), ...data };
  H.datos[tabla].push(f);
  return f.id;
};

/** Escuela, una planificación de dos unidades (c1, c2 | c3) y dos cursos que la siguen. */
function armar() {
  const escuelaId = fila("escuela", { workspaceId: WS, nombre: "Escuela Normal", numero: "30" });
  const planId = fila("plan", { workspaceId: WS, titulo: "Plan 4°", materia: "Historia", anio: "4°", nivel: "SECUNDARIO" });
  const u1 = fila("unidad", { planificacionId: planId, orden: 0, titulo: "Unidad 1", descripcion: null });
  const u2 = fila("unidad", { planificacionId: planId, orden: 1, titulo: "Unidad 2", descripcion: null });
  const clase = (unidadId: string, orden: number, titulo: string) =>
    fila("clase", { planificacionId: planId, unidadId, orden, titulo, temas: `Temas de ${titulo}`, tarea: null, tpModelo: null, notasPrivadas: null });
  const c1 = clase(u1, 0, "Revolución de Mayo");
  const c2 = clase(u1, 1, "Asamblea del año XIII");
  const c3 = clase(u2, 0, "Independencia");
  const curso = (division: string) =>
    fila("curso", { workspaceId: WS, escuelaId, cicloLectivo: 2027, anio: "4°", division, materia: "Historia", turno: null, planificacionId: planId, archivadoAt: null, estudiantes: [] });
  return { escuelaId, planId, u1, u2, c1, c2, c3, cursoA: curso("A"), cursoB: curso("B") };
}

const marca = (cursoId: string, planClaseId: string, fecha: string, estado: "COMPLETA" | "PARCIAL" | "SALTEADA", nota: string | null = null) =>
  A.marcarClase(WS, { cursoId, planClaseId, fecha, estado, nota });

beforeEach(() => H.reset());

// Las pruebas usan fechas de marzo de 2027: «hoy» queda fijo después de esas fechas.
const HOY = new Date("2027-06-15T15:00:00.000Z");
beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(HOY);
});
afterAll(() => vi.useRealTimers());

describe("avance por curso", () => {
  it("dos cursos con la misma planificación llevan cada uno su avance", async () => {
    const x = armar();
    expect(await marca(x.cursoA, x.c1, "2027-03-02", "COMPLETA")).toEqual({ ok: true });

    const a = await A.claseDelDia(WS, x.cursoA, "2027-03-03");
    const b = await A.claseDelDia(WS, x.cursoB, "2027-03-03");
    expect(a?.proxima?.id).toBe(x.c2);
    expect(a?.avance).toEqual({ dadas: 1, total: 3 });
    expect(b?.proxima?.id).toBe(x.c1);
    expect(b?.avance).toEqual({ dadas: 0, total: 3 });
  });

  it("una clase dada a medias vuelve como próxima; salteada cuenta como dada", async () => {
    const x = armar();
    await marca(x.cursoA, x.c1, "2027-03-02", "PARCIAL", "  faltó el cierre  ");
    let hoy = await A.claseDelDia(WS, x.cursoA, "2027-03-02");
    expect(hoy?.proxima?.id).toBe(x.c1);
    expect(hoy?.avance.dadas).toBe(0);
    expect(hoy?.marcadasHoy).toEqual([expect.objectContaining({ numero: 1, titulo: "Revolución de Mayo", estado: "PARCIAL", nota: "faltó el cierre" })]);

    await marca(x.cursoA, x.c1, "2027-03-03", "SALTEADA");
    hoy = await A.claseDelDia(WS, x.cursoA, "2027-03-03");
    expect(hoy?.proxima?.id).toBe(x.c2);
    expect(hoy?.avance.dadas).toBe(1);
    expect(hoy?.marcadasHoy.map((m) => m.estado)).toEqual(["SALTEADA"]);
  });

  it("marcar crea el día como dictado; en un día sin clase no se puede", async () => {
    const x = armar();
    await marca(x.cursoA, x.c1, "2027-03-02", "COMPLETA");
    expect(H.datos.dclase).toEqual([expect.objectContaining({ cursoId: x.cursoA, estado: "DICTADA" })]);

    fila("dclase", { cursoId: x.cursoA, fecha: new Date("2027-03-04T00:00:00.000Z"), estado: "SIN_CLASE", motivo: "Paro" });
    expect(await marca(x.cursoA, x.c2, "2027-03-04", "COMPLETA")).toEqual({ ok: false, error: "Ese día está cargado sin clase." });
    expect((await A.claseDelDia(WS, x.cursoA, "2027-03-04"))?.sinClase).toEqual({ motivo: "Paro" });
    expect(H.datos.avance).toHaveLength(1);
  });

  it("no se marca una clase de una fecha futura (en hora argentina)", async () => {
    const x = armar();
    const futura = { ok: false, error: "No se puede marcar una clase de una fecha futura." };
    expect(await marca(x.cursoA, x.c1, "2027-06-16", "COMPLETA")).toEqual(futura);
    expect(await marca(x.cursoA, x.c1, "2028-01-01", "COMPLETA")).toEqual(futura);
    expect(H.datos.avance).toHaveLength(0);
    expect(H.datos.dclase ?? []).toHaveLength(0);
    // Hoy sí, aunque en UTC ya sea mañana: 15/06 a las 23:30 en Argentina es 16/06 02:30 UTC.
    vi.setSystemTime(new Date("2027-06-16T02:30:00.000Z"));
    try {
      expect(await marca(x.cursoA, x.c1, "2027-06-16", "COMPLETA")).toEqual(futura);
      expect(await marca(x.cursoA, x.c1, "2027-06-15", "COMPLETA")).toEqual({ ok: true });
    } finally {
      vi.setSystemTime(HOY);
    }
  });

  it("no se marca una clase de otra planificación ni en un curso archivado", async () => {
    const x = armar();
    const otroPlan = fila("plan", { workspaceId: WS, titulo: "Otro", materia: "", anio: "", nivel: "SECUNDARIO" });
    const otraUnidad = fila("unidad", { planificacionId: otroPlan, orden: 0, titulo: "U", descripcion: null });
    const ajena = fila("clase", { planificacionId: otroPlan, unidadId: otraUnidad, orden: 0, titulo: "Ajena", temas: "", tarea: null, tpModelo: null, notasPrivadas: null });
    expect(await marca(x.cursoA, ajena, "2027-03-02", "COMPLETA")).toMatchObject({ ok: false });

    H.datos.curso.find((c) => c.id === x.cursoB)!.archivadoAt = new Date();
    expect(await marca(x.cursoB, x.c1, "2027-03-02", "COMPLETA")).toEqual({ ok: false, error: "El curso está archivado." });
    expect(H.datos.avance).toHaveLength(0);
    expect((await A.claseDelDia(WS, x.cursoB, "2027-03-02"))?.curso.archivado).toBe(true);
    expect((await A.claseDelDia(WS, x.cursoA, "2027-03-02"))?.curso.archivado).toBe(false);
  });

  it("deshacer una marca la borra; en un curso archivado no", async () => {
    const x = armar();
    await marca(x.cursoA, x.c1, "2027-03-02", "COMPLETA");
    await marca(x.cursoB, x.c1, "2027-03-02", "COMPLETA");
    const [deA, deB] = H.datos.avance.map((a) => a.id as string);

    await A.deshacerMarca(WS, deA);
    expect((await A.claseDelDia(WS, x.cursoA, "2027-03-02"))?.proxima?.id).toBe(x.c1);

    H.datos.curso.find((c) => c.id === x.cursoB)!.archivadoAt = new Date();
    await expect(A.deshacerMarca(WS, deB)).rejects.toThrow("ARCHIVADO");
    await expect(A.deshacerMarca("otro", deB)).rejects.toThrow("NO_EXISTE");
  });

  it("un curso de otro espacio no se ve", async () => {
    const x = armar();
    expect(await A.claseDelDia("otro", x.cursoA, "2027-03-02")).toBeNull();
    expect(await A.libroDeTemas("otro", x.cursoA)).toBeNull();
    expect(await A.marcarClase("otro", { cursoId: x.cursoA, planClaseId: x.c1, fecha: "2027-03-02", estado: "COMPLETA", nota: null })).toMatchObject({ ok: false });
  });

  it("un curso sin planificación no tiene próxima clase", async () => {
    const x = armar();
    H.datos.curso.find((c) => c.id === x.cursoA)!.planificacionId = null;
    const hoy = await A.claseDelDia(WS, x.cursoA, "2027-03-02");
    expect(hoy).toMatchObject({ proxima: null, avance: { dadas: 0, total: 0 }, curso: { planificacionId: null } });
  });
});

describe("libro de temas", () => {
  it("guarda número, título y temas del momento aunque la clase se renombre o se borre", async () => {
    const x = armar();
    await marca(x.cursoA, x.c2, "2027-03-02", "COMPLETA");
    await P.guardarClase(WS, x.u1, { id: x.c2, titulo: "Otro nombre", temas: "Otros temas", tarea: null, paraTraer: null, tpModelo: null, notasPrivadas: null });
    await P.borrarClase(WS, x.c2);

    const libro = await A.libroDeTemas(WS, x.cursoA);
    expect(libro?.filas).toEqual([
      { fecha: "2027-03-02", sinClase: null, marcas: [{ numero: 2, titulo: "Asamblea del año XIII", temas: "Temas de Asamblea del año XIII", estado: "COMPLETA", nota: null }] },
    ]);
    // Ya no está en el plan: no cuenta para el avance actual.
    expect(libro?.avance).toEqual({
      dadas: 0,
      total: 2,
      porUnidad: [
        { titulo: "Unidad 1", dadas: 0, total: 1 },
        { titulo: "Unidad 2", dadas: 0, total: 1 },
      ],
    });
  });

  it("una fila por día en orden de fecha, con los días sin marcas y los sin clase", async () => {
    const x = armar();
    await marca(x.cursoA, x.c3, "2027-03-09", "SALTEADA");
    fila("dclase", { cursoId: x.cursoA, fecha: new Date("2027-03-05T00:00:00.000Z"), estado: "SIN_CLASE", motivo: "Feriado" });
    await marca(x.cursoA, x.c1, "2027-03-02", "COMPLETA");
    await marca(x.cursoA, x.c2, "2027-03-02", "PARCIAL", "Sigue el jueves");
    fila("dclase", { cursoId: x.cursoA, fecha: new Date("2027-03-03T00:00:00.000Z"), estado: "DICTADA", motivo: null });
    await marca(x.cursoB, x.c1, "2027-03-02", "COMPLETA");

    const libro = await A.libroDeTemas(WS, x.cursoA);
    expect(libro?.curso).toEqual({
      id: x.cursoA,
      nombre: "4° A · Historia",
      escuela: "Escuela Normal N.° 30",
      cicloLectivo: 2027,
      planificacion: "Plan 4°",
    });
    expect(libro?.filas.map((f) => [f.fecha, f.sinClase, f.marcas.map((m) => `${m.numero}:${m.estado}`)])).toEqual([
      ["2027-03-02", null, ["1:COMPLETA", "2:PARCIAL"]],
      ["2027-03-03", null, []],
      ["2027-03-05", { motivo: "Feriado" }, []],
      ["2027-03-09", null, ["3:SALTEADA"]],
    ]);
    expect(libro?.avance).toEqual({
      dadas: 2,
      total: 3,
      porUnidad: [
        { titulo: "Unidad 1", dadas: 1, total: 2 },
        { titulo: "Unidad 2", dadas: 1, total: 1 },
      ],
    });
  });
});

describe("asistencia y avance", () => {
  const planilla = (cursoId: string, sinClase: boolean) => ({ cursoId, fecha: "2027-03-02", sinClase, motivo: sinClase ? "Paro" : null, horaDocente: null, registros: [] });

  it("no deja poner sin clase un día con temas marcados", async () => {
    const x = armar();
    await marca(x.cursoA, x.c1, "2027-03-02", "COMPLETA");
    await expect(S.guardarAsistencia(WS, planilla(x.cursoA, true))).rejects.toThrow("TIENE_AVANCE");
    expect(H.datos.dclase[0]).toMatchObject({ estado: "DICTADA" });
    // Como clase dictada se sigue guardando.
    await expect(S.guardarAsistencia(WS, planilla(x.cursoA, false))).resolves.toEqual({ guardados: 0, ignorados: 0 });
  });

  it("sin marcas, sin clase funciona como antes", async () => {
    const x = armar();
    await expect(S.guardarAsistencia(WS, planilla(x.cursoB, true))).resolves.toEqual({ guardados: 0, ignorados: 0 });
    expect(H.datos.dclase).toEqual([expect.objectContaining({ cursoId: x.cursoB, estado: "SIN_CLASE", motivo: "Paro" })]);
  });
});
