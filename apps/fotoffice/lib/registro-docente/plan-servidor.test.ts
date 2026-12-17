import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Servidor de la planificación: se prueba contra una base falsa en memoria (sólo lo que usa
 * `plan-servidor.ts`), así los órdenes, los borrados en cascada y el filtro por espacio se ven
 * en los datos y no en qué funciones se llamaron.
 */

type Fila = Record<string, unknown> & { id: string };
type Tabla = "plan" | "unidad" | "clase" | "material" | "curso";

const H = vi.hoisted(() => {
  const datos: Record<string, Record<string, unknown>[]> = { plan: [], unidad: [], clase: [], material: [], curso: [] };
  let seq = 0;
  return {
    datos,
    nuevoId: (p: string) => `${p}${++seq}`,
    reset: () => {
      for (const k of Object.keys(datos)) datos[k] = [];
      seq = 0;
    },
    urlSubida: vi.fn(async (clave: string) => `https://r2/subir/${clave}`),
    urlVista: vi.fn(async (clave: string) => `https://r2/ver/${clave}`),
    tamano: vi.fn(async (): Promise<number | null> => null),
    copiar: vi.fn(async () => {}),
    borrarArchivo: vi.fn(async () => {}),
    configurado: vi.fn(() => true),
  };
});

// Relaciones que el código usa en los `where`: campo → [tabla, clave foránea].
const RELACIONES: Record<string, Record<string, [Tabla, string]>> = {
  unidad: { planificacion: ["plan", "planificacionId"] },
  clase: { planificacion: ["plan", "planificacionId"], unidad: ["unidad", "unidadId"] },
  material: { clase: ["clase", "claseId"], unidad: ["unidad", "unidadId"] },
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
      const op = v as { in?: unknown[]; not?: unknown; lt?: Date };
      if ("in" in op) return (op.in ?? []).includes(actual);
      if ("lt" in op) return actual instanceof Date && actual < (op.lt as Date);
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
  if (tabla === "plan") {
    for (const u of H.datos.unidad.filter((u) => u.planificacionId === fila.id)) borrarEnCascada("unidad", u);
    for (const c of H.datos.curso.filter((c) => c.planificacionId === fila.id)) c.planificacionId = null;
  }
  if (tabla === "unidad") for (const c of H.datos.clase.filter((c) => c.unidadId === fila.id)) borrarEnCascada("clase", c);
  if (tabla === "unidad") for (const m of H.datos.material.filter((m) => m.unidadId === fila.id)) borrarEnCascada("material", m);
  if (tabla === "clase") for (const m of H.datos.material.filter((m) => m.claseId === fila.id)) borrarEnCascada("material", m);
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
    updateMany: async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
      const filas = buscar({ where });
      for (const f of filas) Object.assign(f, data);
      return { count: filas.length };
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
    docenteCurso: delegado("curso"),
  };
  prisma.$transaction = async (arg: unknown) =>
    typeof arg === "function" ? (arg as (tx: unknown) => unknown)(prisma) : Promise.all(arg as Promise<unknown>[]);
  return { prisma, Prisma: {} };
});
vi.mock("./plan-almacen", () => ({
  almacenPlanConfigurado: H.configurado,
  urlSubidaMaterial: H.urlSubida,
  urlVistaMaterial: H.urlVista,
  tamanoMaterial: H.tamano,
  copiarMaterial: H.copiar,
  esArchivoInexistente: (e: unknown) => (e as { name?: string })?.name === "NoSuchKey",
  borrarArchivoMaterial: H.borrarArchivo,
}));

const S = await import("./plan-servidor");

const WS = "ws1";
const OTRO = "ws2";
const DATOS = { titulo: "Fotografía 4°", materia: "Fotografía", anio: "4°", nivel: "SECUNDARIO" as const, descripcion: null };
const CLASE = { titulo: "Luz", temas: "Luz natural", tarea: null, paraTraer: null, tpModelo: null, notasPrivadas: null };

const filas = (t: Tabla) => H.datos[t] as Fila[];
const ordenes = (unidadId: string) =>
  filas("clase")
    .filter((c) => c.unidadId === unidadId)
    .sort((a, b) => (a.orden as number) - (b.orden as number));

/** Pide la subida y la confirma como si el archivo hubiera llegado. */
async function subir(destino: { claseId: string } | { unidadId: string }, nombreArchivo: string, mime: string, titulo: string, tamano = 10) {
  const r = await S.pedirSubidaMaterial(WS, destino, { nombreArchivo, mime, tamano, titulo });
  if (!r.ok) throw new Error(r.error);
  H.tamano.mockResolvedValueOnce(tamano);
  const c = await S.confirmarSubidaMaterial(WS, r.materialId);
  if (!c.ok) throw new Error(c.error);
  return r.materialId;
}

beforeEach(() => {
  H.reset();
  vi.clearAllMocks();
  H.configurado.mockReturnValue(true);
  H.tamano.mockResolvedValue(null);
  H.copiar.mockResolvedValue(undefined);
});

describe("planificaciones", () => {
  it("crear arma también la «Unidad 1» vacía", async () => {
    const id = await S.crearPlanificacion(WS, DATOS);
    expect(filas("plan")).toEqual([expect.objectContaining({ id, workspaceId: WS, titulo: "Fotografía 4°" })]);
    expect(filas("unidad")).toEqual([expect.objectContaining({ planificacionId: id, orden: 0, titulo: "Unidad 1" })]);
  });

  it("editar y borrar con un id de otro espacio → NO_EXISTE", async () => {
    const id = await S.crearPlanificacion(OTRO, DATOS);
    await expect(S.editarPlanificacion(WS, id, { ...DATOS, titulo: "X" })).rejects.toThrow("NO_EXISTE");
    await expect(S.borrarPlanificacion(WS, id)).rejects.toThrow("NO_EXISTE");
    expect(filas("plan")[0].titulo).toBe("Fotografía 4°");
  });

  it("borrar deja a los cursos sin planificación y borra los archivos (aunque R2 falle)", async () => {
    const id = await S.crearPlanificacion(WS, DATOS);
    H.datos.curso.push({ id: "c1", workspaceId: WS, planificacionId: id, anio: "4°", division: "A", materia: "Foto", turno: null, archivadoAt: null });
    const unidad = filas("unidad")[0].id;
    const clase = await S.guardarClase(WS, unidad, CLASE);
    const r = await S.pedirSubidaMaterial(WS, { claseId: clase }, { nombreArchivo: "a.pdf", mime: "application/pdf", tamano: 1000, titulo: "Apunte" });
    expect(r.ok).toBe(true);
    H.borrarArchivo.mockRejectedValueOnce(new Error("R2 caído"));
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    await S.borrarPlanificacion(WS, id);
    error.mockRestore();
    expect(filas("plan")).toHaveLength(0);
    expect(filas("material")).toHaveLength(0);
    expect(H.datos.curso[0].planificacionId).toBeNull();
    expect(H.borrarArchivo).toHaveBeenCalledWith(expect.stringMatching(new RegExp(`^registro-docente/plan/${id}/`)));
  });

  it("listar cuenta clases y nombra los cursos enganchados, sólo del espacio", async () => {
    const id = await S.crearPlanificacion(WS, DATOS);
    await S.crearPlanificacion(OTRO, DATOS);
    H.datos.curso.push({ id: "c1", workspaceId: WS, planificacionId: id, anio: "4°", division: "A", materia: "Foto", turno: "Mañana", archivadoAt: null });
    await S.guardarClase(WS, filas("unidad")[0].id, CLASE);
    await S.guardarClase(WS, filas("unidad")[0].id, CLASE);
    const lista = await S.listarPlanificaciones(WS);
    expect(lista).toEqual([
      expect.objectContaining({ id, cantidadClases: 2, cursos: [{ id: "c1", nombre: "4° A · Foto · Mañana" }] }),
    ]);
  });

  it("obtener numera las clases de corrido por unidad y devuelve null si es de otro espacio", async () => {
    const id = await S.crearPlanificacion(WS, DATOS);
    const u1 = filas("unidad")[0].id;
    const u2 = await S.guardarUnidad(WS, id, { titulo: "Unidad 2", descripcion: null });
    await S.guardarClase(WS, u2, { ...CLASE, titulo: "C" });
    await S.guardarClase(WS, u1, { ...CLASE, titulo: "A" });
    await S.guardarClase(WS, u1, { ...CLASE, titulo: "B" });
    const plan = await S.obtenerPlanificacion(WS, id);
    expect(plan?.unidades.map((u) => u.clases.map((c) => `${c.numero}${c.titulo}`))).toEqual([["1A", "2B"], ["3C"]]);
    expect(await S.obtenerPlanificacion(OTRO, id)).toBeNull();
  });
});

describe("unidades y clases", () => {
  it("guardarClase con una unidad de otro espacio → NO_EXISTE", async () => {
    await S.crearPlanificacion(OTRO, DATOS);
    await expect(S.guardarClase(WS, filas("unidad")[0].id, CLASE)).rejects.toThrow("NO_EXISTE");
    expect(filas("clase")).toHaveLength(0);
  });

  it("guardarClase con pesos [40, 30] tira el mensaje del TP modelo", async () => {
    await S.crearPlanificacion(WS, DATOS);
    const tp = { titulo: "TP 1", consignas: [{ texto: "a", peso: 40 }, { texto: "b", peso: 30 }] };
    await expect(S.guardarClase(WS, filas("unidad")[0].id, { ...CLASE, tpModelo: tp })).rejects.toThrow(/sumar exactamente 100/);
    expect(filas("clase")).toHaveLength(0);
  });

  it("guardarClase nueva va al final y al editar conserva el lugar", async () => {
    await S.crearPlanificacion(WS, DATOS);
    const u = filas("unidad")[0].id;
    const a = await S.guardarClase(WS, u, { ...CLASE, titulo: "A" });
    const b = await S.guardarClase(WS, u, { ...CLASE, titulo: "B" });
    await S.guardarClase(WS, u, { ...CLASE, id: a, titulo: "A2", notasPrivadas: "ojo" });
    expect(ordenes(u).map((c) => [c.id, c.titulo, c.orden])).toEqual([
      [a, "A2", 0],
      [b, "B", 1],
    ]);
  });

  it("no se puede borrar la última unidad", async () => {
    await S.crearPlanificacion(WS, DATOS);
    await expect(S.borrarUnidad(WS, filas("unidad")[0].id)).rejects.toThrow("ULTIMA_UNIDAD");
  });

  it("moverClase de la unidad A posición 0 a la unidad B posición 1 deja 0..n sin huecos", async () => {
    const id = await S.crearPlanificacion(WS, DATOS);
    const ua = filas("unidad")[0].id;
    const ub = await S.guardarUnidad(WS, id, { titulo: "B", descripcion: null });
    const a0 = await S.guardarClase(WS, ua, { ...CLASE, titulo: "a0" });
    await S.guardarClase(WS, ua, { ...CLASE, titulo: "a1" });
    await S.guardarClase(WS, ua, { ...CLASE, titulo: "a2" });
    await S.guardarClase(WS, ub, { ...CLASE, titulo: "b0" });
    await S.guardarClase(WS, ub, { ...CLASE, titulo: "b1" });
    await S.moverClase(WS, a0, { unidadId: ub, posicion: 1 });
    expect(ordenes(ua).map((c) => [c.titulo, c.orden])).toEqual([
      ["a1", 0],
      ["a2", 1],
    ]);
    expect(ordenes(ub).map((c) => [c.titulo, c.orden])).toEqual([
      ["b0", 0],
      ["a0", 1],
      ["b1", 2],
    ]);
  });

  it("moverClase a una unidad de otra planificación → NO_EXISTE", async () => {
    await S.crearPlanificacion(WS, DATOS);
    await S.crearPlanificacion(WS, DATOS);
    const [u1, u2] = filas("unidad").map((u) => u.id);
    const c = await S.guardarClase(WS, u1, CLASE);
    await expect(S.moverClase(WS, c, { unidadId: u2, posicion: 0 })).rejects.toThrow("NO_EXISTE");
  });

  it("moverUnidad reescribe el orden de las unidades", async () => {
    const id = await S.crearPlanificacion(WS, DATOS);
    const u2 = await S.guardarUnidad(WS, id, { titulo: "Unidad 2", descripcion: null });
    await S.guardarUnidad(WS, id, { titulo: "Unidad 3", descripcion: null });
    await S.moverUnidad(WS, u2, 0);
    const titulos = [...filas("unidad")].sort((a, b) => (a.orden as number) - (b.orden as number)).map((u) => `${u.orden}${u.titulo}`);
    expect(titulos).toEqual(["0Unidad 2", "1Unidad 1", "2Unidad 3"]);
  });

  it("duplicarClase queda justo después y copia los archivos a claves nuevas", async () => {
    const id = await S.crearPlanificacion(WS, DATOS);
    const u = filas("unidad")[0].id;
    const a = await S.guardarClase(WS, u, { ...CLASE, titulo: "A" });
    await S.guardarClase(WS, u, { ...CLASE, titulo: "B" });
    await subir({ claseId: a }, "a.pdf", "application/pdf", "Apunte");
    const copia = await S.duplicarClase(WS, a);
    expect(ordenes(u).map((c) => c.id)).toEqual([a, copia, ordenes(u)[2].id]);
    expect(ordenes(u).map((c) => c.orden)).toEqual([0, 1, 2]);
    const nuevo = filas("material").find((m) => m.claseId === copia)!;
    expect(nuevo.clave).toBe(`registro-docente/plan/${id}/${nuevo.id}.pdf`);
    expect(H.copiar).toHaveBeenCalledWith(expect.stringContaining(`registro-docente/plan/${id}/`), nuevo.clave);
  });

  it("duplicarClase: si falla la copia de un archivo, no deja la clase nueva", async () => {
    await S.crearPlanificacion(WS, DATOS);
    const u = filas("unidad")[0].id;
    const a = await S.guardarClase(WS, u, CLASE);
    await subir({ claseId: a }, "a.pdf", "application/pdf", "Apunte");
    H.copiar.mockRejectedValueOnce(new Error("R2 caído"));
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(S.duplicarClase(WS, a)).rejects.toThrow();
    error.mockRestore();
    expect(filas("clase")).toHaveLength(1);
    expect(filas("material")).toHaveLength(1);
  });
});

describe("materiales", () => {
  async function unaClase() {
    const planId = await S.crearPlanificacion(WS, DATOS);
    const claseId = await S.guardarClase(WS, filas("unidad")[0].id, CLASE);
    return { planId, claseId };
  }

  it("pedirSubidaMaterial crea el ARCHIVO con su clave y devuelve la URL firmada", async () => {
    const { planId, claseId } = await unaClase();
    const r = await S.pedirSubidaMaterial(WS, { claseId }, { nombreArchivo: "foto.png", mime: "image/png", tamano: 500, titulo: "Ejemplo" });
    if (!r.ok) throw new Error(r.error);
    const m = filas("material")[0];
    expect(m).toMatchObject({ id: r.materialId, tipo: "ARCHIVO", clave: `registro-docente/plan/${planId}/${r.materialId}.png`, tamano: null });
    expect(r.url).toBe(`https://r2/subir/${m.clave}`);
  });

  it("pedirSubidaMaterial con 20 materiales → {ok:false}", async () => {
    const { claseId } = await unaClase();
    for (let i = 0; i < 20; i++) {
      const r = await S.agregarMaterialTexto(WS, { claseId }, { tipo: "REFERENCIA", titulo: `R${i}`, referencia: "Libro" });
      expect(r.ok).toBe(true);
    }
    const r = await S.pedirSubidaMaterial(WS, { claseId }, { nombreArchivo: "a.pdf", mime: "application/pdf", tamano: 10, titulo: "A" });
    expect(r.ok).toBe(false);
    expect(filas("material")).toHaveLength(20);
  });

  it("pedirSubidaMaterial con un PDF de 21 MB → {ok:false}", async () => {
    const { claseId } = await unaClase();
    const r = await S.pedirSubidaMaterial(WS, { claseId }, { nombreArchivo: "a.pdf", mime: "application/pdf", tamano: 21 * 1024 * 1024, titulo: "A" });
    expect(r).toEqual({ ok: false, error: "El PDF no puede pesar más de 20 MB." });
    expect(filas("material")).toHaveLength(0);
  });

  it("confirmarSubidaMaterial si el archivo no llegó o llegó inválido borra el registro y devuelve {ok:false}", async () => {
    const { claseId } = await unaClase();
    const r = await S.pedirSubidaMaterial(WS, { claseId }, { nombreArchivo: "a.pdf", mime: "application/pdf", tamano: 1000, titulo: "A" });
    if (!r.ok) throw new Error(r.error);
    expect(await S.confirmarSubidaMaterial(WS, r.materialId)).toMatchObject({ ok: false });
    const r2 = await S.pedirSubidaMaterial(WS, { claseId }, { nombreArchivo: "b.pdf", mime: "application/pdf", tamano: 1000, titulo: "B" });
    if (!r2.ok) throw new Error(r2.error);
    H.tamano.mockResolvedValueOnce(21 * 1024 * 1024);
    expect(await S.confirmarSubidaMaterial(WS, r2.materialId)).toMatchObject({ ok: false });
    expect(filas("material")).toHaveLength(0);
    expect(H.borrarArchivo).toHaveBeenCalledWith(expect.stringContaining(r2.materialId));
  });

  it("confirmarSubidaMaterial con el archivo en R2 anota el tamaño real y queda listo", async () => {
    const { claseId } = await unaClase();
    const r = await S.pedirSubidaMaterial(WS, { claseId }, { nombreArchivo: "a.pdf", mime: "application/pdf", tamano: 1000, titulo: "A" });
    if (!r.ok) throw new Error(r.error);
    H.tamano.mockResolvedValueOnce(1000);
    expect(await S.confirmarSubidaMaterial(WS, r.materialId)).toEqual({ ok: true });
    expect(filas("material")).toEqual([expect.objectContaining({ id: r.materialId, tamano: 1000 })]);
  });

  it("una subida abandonada no se lista, no se copia, no se ve y no se duplica", async () => {
    const { planId, claseId } = await unaClase();
    await subir({ claseId }, "listo.pdf", "application/pdf", "Listo");
    const r = await S.pedirSubidaMaterial(WS, { claseId }, { nombreArchivo: "x.pdf", mime: "application/pdf", tamano: 10, titulo: "Abandonado" });
    if (!r.ok) throw new Error(r.error);

    const plan = await S.obtenerPlanificacion(WS, planId);
    expect(plan!.unidades[0].clases[0].materiales.map((m) => m.titulo)).toEqual(["Listo"]);
    expect(await S.urlDeMaterial(WS, r.materialId)).toBeNull();

    const nuevo = await S.copiarPlanificacion(WS, planId, "Copia");
    const copia = await S.obtenerPlanificacion(WS, nuevo);
    expect(copia!.unidades[0].clases[0].materiales.map((m) => m.titulo)).toEqual(["Listo"]);
    const duplicada = await S.duplicarClase(WS, claseId);
    expect(filas("material").filter((m) => m.claseId === duplicada).map((m) => m.titulo)).toEqual(["Listo"]);
    expect(H.copiar).toHaveBeenCalledTimes(2);
  });

  it("las subidas abandonadas viejas se limpian y no ocupan el tope de 20", async () => {
    const { claseId } = await unaClase();
    for (let i = 0; i < 20; i++) {
      await S.pedirSubidaMaterial(WS, { claseId }, { nombreArchivo: "a.pdf", mime: "application/pdf", tamano: 10, titulo: `A${i}` });
    }
    expect((await S.pedirSubidaMaterial(WS, { claseId }, { nombreArchivo: "a.pdf", mime: "application/pdf", tamano: 10, titulo: "X" })).ok).toBe(false);
    for (const m of filas("material")) m.createdAt = new Date(Date.now() - 60 * 60_000);
    const r = await S.pedirSubidaMaterial(WS, { claseId }, { nombreArchivo: "a.pdf", mime: "application/pdf", tamano: 10, titulo: "Nuevo" });
    expect(r.ok).toBe(true);
    expect(filas("material").map((m) => m.titulo)).toEqual(["Nuevo"]);
    expect(H.borrarArchivo).toHaveBeenCalledTimes(20);
  });

  it("agregarMaterialTexto con `javascript:` → {ok:false}", async () => {
    const { claseId } = await unaClase();
    const r = await S.agregarMaterialTexto(WS, { claseId }, { tipo: "ENLACE", titulo: "X", url: "javascript:alert(1)" });
    expect(r.ok).toBe(false);
    expect(filas("material")).toHaveLength(0);
  });

  it("urlDeMaterial firma el archivo, devuelve el enlace y no ve materiales de otro espacio", async () => {
    const { claseId } = await unaClase();
    const e = await S.agregarMaterialTexto(WS, { claseId }, { tipo: "ENLACE", titulo: "Web", url: "https://ejemplo.com" });
    if (!e.ok) throw new Error(e.error);
    expect(await S.urlDeMaterial(WS, e.id)).toBe("https://ejemplo.com");
    expect(await S.urlDeMaterial(OTRO, e.id)).toBeNull();
  });

  it("borrarMaterial borra el registro y el archivo", async () => {
    const { claseId } = await unaClase();
    const r = await S.pedirSubidaMaterial(WS, { claseId }, { nombreArchivo: "a.pdf", mime: "application/pdf", tamano: 10, titulo: "A" });
    if (!r.ok) throw new Error(r.error);
    const clave = filas("material")[0].clave;
    await expect(S.borrarMaterial(OTRO, r.materialId)).rejects.toThrow("NO_EXISTE");
    await S.borrarMaterial(WS, r.materialId);
    expect(filas("material")).toHaveLength(0);
    expect(H.borrarArchivo).toHaveBeenCalledWith(clave);
  });
});

describe("paraTraer", () => {
  it("guardarClase guarda paraTraer recortado y vacío como null", async () => {
    await S.crearPlanificacion(WS, DATOS);
    const u = filas("unidad")[0].id;
    const a = await S.guardarClase(WS, u, { ...CLASE, paraTraer: "  regla  " });
    expect(filas("clase").find((c) => c.id === a)!.paraTraer).toBe("regla");
    await S.guardarClase(WS, u, { ...CLASE, id: a, paraTraer: "   " });
    expect(filas("clase").find((c) => c.id === a)!.paraTraer).toBeNull();
  });
});

describe("copiar y enganchar", () => {
  it("copiarPlanificacion copia paraTraer", async () => {
    const id = await S.crearPlanificacion(WS, DATOS);
    await S.guardarClase(WS, filas("unidad")[0].id, { ...CLASE, paraTraer: "Cartulina" });
    const nuevo = await S.copiarPlanificacion(WS, id, "Copia");
    const plan = await S.obtenerPlanificacion(WS, nuevo);
    expect(plan!.unidades[0].clases[0].paraTraer).toBe("Cartulina");
  });

  it("copiarPlanificacion copia todo, con notas privadas y un copiarMaterial por archivo a claves nuevas", async () => {
    const id = await S.crearPlanificacion(WS, DATOS);
    const u = filas("unidad")[0].id;
    const c = await S.guardarClase(WS, u, { ...CLASE, notasPrivadas: "sólo yo" });
    await subir({ claseId: c }, "a.pdf", "application/pdf", "A");
    await subir({ claseId: c }, "b.jpg", "image/jpeg", "B");
    await S.agregarMaterialTexto(WS, { claseId: c }, { tipo: "ENLACE", titulo: "Web", url: "https://ejemplo.com" });

    const nuevo = await S.copiarPlanificacion(WS, id, "Mi copia");

    expect(filas("plan").find((p) => p.id === nuevo)).toMatchObject({ titulo: "Mi copia", copiadaDeId: id, workspaceId: WS });
    const plan = await S.obtenerPlanificacion(WS, nuevo);
    const clase = plan!.unidades[0].clases[0];
    expect(clase.notasPrivadas).toBe("sólo yo");
    expect(clase.materiales.map((m) => m.titulo)).toEqual(["A", "B", "Web"]);
    expect(H.copiar).toHaveBeenCalledTimes(2);
    for (const [, destino] of H.copiar.mock.calls as unknown as [string, string][]) {
      expect(destino).toMatch(new RegExp(`^registro-docente/plan/${nuevo}/`));
    }
    expect(clase.materiales.filter((m) => m.tipo === "ARCHIVO").map((m) => m.clave)).toEqual(
      (H.copiar.mock.calls as unknown as [string, string][]).map(([, d]) => d),
    );
  });

  it("copiarPlanificacion: si falta en R2 el original de un material confirmado, saltea sólo ese", async () => {
    const id = await S.crearPlanificacion(WS, DATOS);
    const c = await S.guardarClase(WS, filas("unidad")[0].id, CLASE);
    await subir({ claseId: c }, "a.pdf", "application/pdf", "A");
    await subir({ claseId: c }, "b.pdf", "application/pdf", "B");
    H.copiar.mockRejectedValueOnce(Object.assign(new Error("no está"), { name: "NoSuchKey" }));
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const nuevo = await S.copiarPlanificacion(WS, id, "Copia");
    error.mockRestore();
    const copia = await S.obtenerPlanificacion(WS, nuevo);
    expect(copia!.unidades[0].clases[0].materiales.map((m) => m.titulo)).toEqual(["B"]);
    expect(H.copiar).toHaveBeenCalledTimes(2);
  });

  it("copiarPlanificacion de otro espacio → NO_EXISTE", async () => {
    const id = await S.crearPlanificacion(OTRO, DATOS);
    await expect(S.copiarPlanificacion(WS, id, "x")).rejects.toThrow("NO_EXISTE");
  });

  it("engancharCurso: curso o planificación de otro espacio → NO_EXISTE; null desengancha", async () => {
    const propia = await S.crearPlanificacion(WS, DATOS);
    const ajena = await S.crearPlanificacion(OTRO, DATOS);
    H.datos.curso.push({ id: "c1", workspaceId: WS, planificacionId: null });
    H.datos.curso.push({ id: "c2", workspaceId: OTRO, planificacionId: null });
    await expect(S.engancharCurso(WS, "c1", ajena)).rejects.toThrow("NO_EXISTE");
    await expect(S.engancharCurso(WS, "c2", propia)).rejects.toThrow("NO_EXISTE");
    await S.engancharCurso(WS, "c1", propia);
    expect(H.datos.curso[0].planificacionId).toBe(propia);
    await S.engancharCurso(WS, "c1", null);
    expect(H.datos.curso[0].planificacionId).toBeNull();
  });
});

describe("material de la unidad", () => {
  async function unaUnidad() {
    const planId = await S.crearPlanificacion(WS, DATOS);
    const unidadId = filas("unidad")[0].id;
    const claseId = await S.guardarClase(WS, unidadId, CLASE);
    return { planId, unidadId, claseId };
  }

  it("pedirSubidaMaterial con una unidad crea el material con unidadId, sin claseId, y la clave sale de la planificación", async () => {
    const { planId, unidadId } = await unaUnidad();
    const r = await S.pedirSubidaMaterial(WS, { unidadId }, { nombreArchivo: "guia.pdf", mime: "application/pdf", tamano: 500, titulo: "Guía" });
    if (!r.ok) throw new Error(r.error);
    const m = filas("material")[0];
    expect(m).toMatchObject({ id: r.materialId, unidadId, tipo: "ARCHIVO", clave: `registro-docente/plan/${planId}/${r.materialId}.pdf` });
    expect(m.claseId ?? null).toBeNull();
  });

  it("con una unidad de otro espacio → NO_EXISTE (subir y agregar texto)", async () => {
    await S.crearPlanificacion(OTRO, DATOS);
    const ajena = filas("unidad")[0].id;
    await expect(
      S.pedirSubidaMaterial(WS, { unidadId: ajena }, { nombreArchivo: "a.pdf", mime: "application/pdf", tamano: 10, titulo: "A" }),
    ).rejects.toThrow("NO_EXISTE");
    await expect(S.agregarMaterialTexto(WS, { unidadId: ajena }, { tipo: "REFERENCIA", titulo: "R", referencia: "Libro" })).rejects.toThrow("NO_EXISTE");
    expect(filas("material")).toHaveLength(0);
  });

  it("el material 21 de una unidad da el error de tope y el tope no se mezcla con el de sus clases", async () => {
    const { unidadId, claseId } = await unaUnidad();
    await S.agregarMaterialTexto(WS, { claseId }, { tipo: "REFERENCIA", titulo: "De clase", referencia: "Libro" });
    for (let i = 0; i < 20; i++) {
      const r = await S.agregarMaterialTexto(WS, { unidadId }, { tipo: "REFERENCIA", titulo: `R${i}`, referencia: "Libro" });
      expect(r.ok).toBe(true);
    }
    const r = await S.agregarMaterialTexto(WS, { unidadId }, { tipo: "REFERENCIA", titulo: "R21", referencia: "Libro" });
    expect(r).toEqual({ ok: false, error: "Una unidad puede tener hasta 20 materiales." });
    const s = await S.pedirSubidaMaterial(WS, { unidadId }, { nombreArchivo: "a.pdf", mime: "application/pdf", tamano: 10, titulo: "A" });
    expect(s.ok).toBe(false);
    expect(filas("material").filter((m) => m.unidadId === unidadId)).toHaveLength(20);
  });

  it("obtenerPlanificacion lista los materiales de la unidad aparte de los de sus clases", async () => {
    const { planId, unidadId, claseId } = await unaUnidad();
    await S.agregarMaterialTexto(WS, { claseId }, { tipo: "ENLACE", titulo: "De clase", url: "https://ejemplo.com" });
    await subir({ unidadId }, "u1.pdf", "application/pdf", "U1");
    await S.agregarMaterialTexto(WS, { unidadId }, { tipo: "REFERENCIA", titulo: "U2", referencia: "Libro" });
    const plan = await S.obtenerPlanificacion(WS, planId);
    const u = plan!.unidades[0];
    expect(u.materiales.map((m) => m.titulo)).toEqual(["U1", "U2"]);
    expect(u.clases[0].materiales.map((m) => m.titulo)).toEqual(["De clase"]);
  });

  it("copiarPlanificacion copia los materiales de unidad a la unidad nueva, con el archivo duplicado", async () => {
    const { planId, unidadId } = await unaUnidad();
    await subir({ unidadId }, "u1.pdf", "application/pdf", "U1");
    await S.agregarMaterialTexto(WS, { unidadId }, { tipo: "ENLACE", titulo: "Web", url: "https://ejemplo.com" });
    const nuevo = await S.copiarPlanificacion(WS, planId, "Copia");
    const plan = await S.obtenerPlanificacion(WS, nuevo);
    const u = plan!.unidades[0];
    expect(u.materiales.map((m) => m.titulo)).toEqual(["U1", "Web"]);
    expect(u.id).not.toBe(unidadId);
    expect(H.copiar).toHaveBeenCalledTimes(1);
    const [origen, destino] = H.copiar.mock.calls[0] as unknown as [string, string];
    expect(origen).toMatch(new RegExp(`^registro-docente/plan/${planId}/`));
    expect(destino).toMatch(new RegExp(`^registro-docente/plan/${nuevo}/`));
    expect(u.materiales[0].clave).toBe(destino);
    // los originales quedan donde estaban
    expect(filas("material").filter((m) => m.unidadId === unidadId)).toHaveLength(2);
  });

  it("confirmar, ver y borrar encuentran materiales de unidad (y no los de otro espacio)", async () => {
    const { unidadId } = await unaUnidad();
    const id = await subir({ unidadId }, "u1.pdf", "application/pdf", "U1");
    expect(await S.urlDeMaterial(WS, id)).toMatch(/^https:\/\/r2\/ver\//);
    expect(await S.urlDeMaterial(OTRO, id)).toBeNull();
    await expect(S.borrarMaterial(OTRO, id)).rejects.toThrow("NO_EXISTE");
    await S.borrarMaterial(WS, id);
    expect(filas("material")).toHaveLength(0);
    expect(H.borrarArchivo).toHaveBeenCalledTimes(1);
  });

  it("borrarPlanificacion también borra del almacén los archivos de las unidades", async () => {
    const { planId, unidadId, claseId } = await unaUnidad();
    await subir({ claseId }, "c.pdf", "application/pdf", "C");
    await subir({ unidadId }, "u.pdf", "application/pdf", "U");
    const claves = filas("material").map((m) => m.clave);
    await S.borrarPlanificacion(WS, planId);
    expect(filas("material")).toHaveLength(0);
    expect(H.borrarArchivo.mock.calls.map((c) => (c as unknown[])[0]).sort()).toEqual([...claves].sort());
  });

  it("borrarUnidad también borra del almacén los archivos de la unidad y de sus clases", async () => {
    const { planId, unidadId, claseId } = await unaUnidad();
    const otra = await S.guardarUnidad(WS, planId, { titulo: "Unidad 2", descripcion: null });
    await subir({ claseId }, "c.pdf", "application/pdf", "C");
    await subir({ unidadId }, "u.pdf", "application/pdf", "U");
    await subir({ unidadId: otra }, "o.pdf", "application/pdf", "Otra");
    const claves = filas("material").filter((m) => m.titulo !== "Otra").map((m) => m.clave);
    await S.borrarUnidad(WS, unidadId);
    expect(filas("material").map((m) => m.titulo)).toEqual(["Otra"]);
    expect(H.borrarArchivo.mock.calls.map((c) => (c as unknown[])[0]).sort()).toEqual([...claves].sort());
  });

  it("un destino con campos de más no los lleva a la fila creada", async () => {
    const { planId, unidadId, claseId } = await unaUnidad();
    const ajeno = "registro-docente/plan/otra/x.pdf";
    const sucio = (d: object) => d as never;
    const r = await S.pedirSubidaMaterial(WS, sucio({ unidadId, clave: ajeno, planificacionId: "otra" }), { nombreArchivo: "a.pdf", mime: "application/pdf", tamano: 10, titulo: "A" });
    if (!r.ok) throw new Error(r.error);
    const t = await S.agregarMaterialTexto(WS, sucio({ claseId, clave: ajeno, planificacionId: "otra" }), { tipo: "REFERENCIA", titulo: "R", referencia: "Libro" });
    expect(t.ok).toBe(true);
    const [a, b] = filas("material");
    expect(a.clave).toBe(`registro-docente/plan/${planId}/${r.materialId}.pdf`);
    expect(a.planificacionId).toBeUndefined();
    expect(b.clave ?? null).toBeNull();
    expect(b.planificacionId).toBeUndefined();
    expect(b.unidadId ?? null).toBeNull();
  });

  it("un destino con claseId y unidadId a la vez, vacío o mal formado → NO_EXISTE", async () => {
    const { unidadId, claseId } = await unaUnidad();
    const m = { nombreArchivo: "a.pdf", mime: "application/pdf", tamano: 10, titulo: "A" };
    const t = { tipo: "REFERENCIA" as const, titulo: "R", referencia: "Libro" };
    for (const d of [{ claseId, unidadId }, {}, { unidadId: "" }, { claseId: 5 }, { unidadId: { in: [unidadId] } }]) {
      await expect(S.pedirSubidaMaterial(WS, d as never, m)).rejects.toThrow("NO_EXISTE");
      await expect(S.agregarMaterialTexto(WS, d as never, t)).rejects.toThrow("NO_EXISTE");
    }
    expect(filas("material")).toHaveLength(0);
  });
});
