import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Biblioteca de planificaciones: se prueba contra una base falsa en memoria (sólo lo que usan
 * `biblioteca-servidor.ts` y `obtenerPlanificacion`), así lo publicado y lo copiado se ve en los datos.
 */

type Tabla = "plan" | "unidad" | "clase" | "material" | "curso" | "version" | "consigna" | "enlace" | "documento" | "item";

const H = vi.hoisted(() => {
  const datos: Record<string, Record<string, unknown>[]> = { plan: [], unidad: [], clase: [], material: [], curso: [], version: [], consigna: [], enlace: [], documento: [], item: [] };
  let seq = 0;
  return {
    datos,
    nuevoId: (p: string) => `${p}${++seq}`,
    reset: () => {
      for (const k of Object.keys(datos)) datos[k] = [];
      seq = 0;
    },
    urlVista: vi.fn(async (clave: string) => `https://r2/ver/${clave}`),
    copiar: vi.fn(async (_origen: string, _destino: string) => {}),
    borrarArchivo: vi.fn(async (_clave: string) => {}),
    wheres: [] as unknown[],
  };
});

const RELACIONES: Record<string, Record<string, [Tabla, string]>> = {
  unidad: { planificacion: ["plan", "planificacionId"] },
  clase: { planificacion: ["plan", "planificacionId"], unidad: ["unidad", "unidadId"] },
  material: { clase: ["clase", "claseId"] },
  consigna: { planificacion: ["plan", "planificacionId"] },
  documento: { planificacion: ["plan", "planificacionId"] },
};

function coincide(tabla: Tabla, fila: Record<string, unknown>, where: Record<string, unknown> = {}): boolean {
  return Object.entries(where).every(([k, v]) => {
    if (k === "OR") return (v as Record<string, unknown>[]).some((w) => coincide(tabla, fila, w));
    const rel = RELACIONES[tabla]?.[k];
    if (rel) {
      const [otra, fk] = rel;
      const relacionada = H.datos[otra].find((f) => f.id === fila[fk]);
      return !!relacionada && coincide(otra, relacionada, v as Record<string, unknown>);
    }
    const actual = fila[k] ?? null;
    if (v && typeof v === "object" && !(v instanceof Date)) {
      const op = v as { in?: unknown[]; not?: unknown; contains?: string; equals?: string };
      if ("in" in op) return (op.in ?? []).includes(actual);
      if ("not" in op) return actual !== (op.not ?? null);
      if ("contains" in op) return typeof actual === "string" && actual.toLowerCase().includes(op.contains!.toLowerCase());
      if ("equals" in op) return typeof actual === "string" && actual.toLowerCase() === op.equals!.toLowerCase();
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
    for (const d of H.datos.documento.filter((d) => d.planificacionId === fila.id)) borrarEnCascada("documento", d);
    for (const c of H.datos.consigna.filter((c) => c.planificacionId === fila.id)) borrarEnCascada("consigna", c);
  }
  if (tabla === "unidad") for (const m of H.datos.material.filter((m) => m.unidadId === fila.id)) borrarEnCascada("material", m);
  if (tabla === "material") H.datos.enlace = H.datos.enlace.filter((e) => e.materialId !== fila.id);
  if (tabla === "consigna") H.datos.enlace = H.datos.enlace.filter((e) => e.consignaId !== fila.id);
  if (tabla === "documento") H.datos.item = H.datos.item.filter((i) => i.documentoId !== fila.id);
  if (tabla === "plan") {
    for (const u of H.datos.unidad.filter((u) => u.planificacionId === fila.id)) borrarEnCascada("unidad", u);
    for (const v of H.datos.version.filter((v) => v.planificacionId === fila.id)) v.planificacionId = null;
  }
  if (tabla === "unidad") for (const c of H.datos.clase.filter((c) => c.unidadId === fila.id)) borrarEnCascada("clase", c);
  if (tabla === "clase") for (const m of H.datos.material.filter((m) => m.claseId === fila.id)) borrarEnCascada("material", m);
}

function aplicar(fila: Record<string, unknown>, data: Record<string, unknown>) {
  for (const [k, v] of Object.entries(data)) {
    if (v && typeof v === "object" && "increment" in (v as object)) fila[k] = (fila[k] as number) + (v as { increment: number }).increment;
    else fila[k] = v;
  }
}

function delegado(tabla: Tabla) {
  const buscar = (a: { where?: Record<string, unknown> } = {}) => {
    if (tabla === "version") H.wheres.push(a.where);
    return H.datos[tabla].filter((f) => coincide(tabla, f, a.where));
  };
  type Args = { where?: Record<string, unknown>; orderBy?: never; skip?: number; take?: number };
  return {
    findMany: async (a: Args = {}) => {
      const filas = ordenar(buscar(a), a.orderBy).slice(a.skip ?? 0);
      return a.take === undefined ? filas : filas.slice(0, a.take);
    },
    findFirst: async (a: Args = {}) => ordenar(buscar(a), a.orderBy)[0] ?? null,
    findUnique: async (a: Args = {}) => buscar(a)[0] ?? null,
    count: async (a: { where?: Record<string, unknown> } = {}) => buscar(a).length,
    create: async ({ data }: { data: Record<string, unknown> }) => {
      if (tabla === "version" && H.datos.version.some((v) => v.planificacionId === data.planificacionId && v.numero === data.numero)) {
        throw new Error("Unique constraint");
      }
      const porDefecto = tabla === "version" ? { copias: 0, retiradaAt: null, retiradaPorUserId: null } : {};
      const fila = { id: H.nuevoId(tabla), createdAt: new Date(), ...porDefecto, ...data };
      H.datos[tabla].push(fila);
      return fila;
    },
    update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
      const fila = H.datos[tabla].find((f) => f.id === where.id);
      if (!fila) throw new Error(`no existe ${tabla} ${where.id}`);
      aplicar(fila, data);
      return fila;
    },
    updateMany: async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
      const filas = H.datos[tabla].filter((f) => coincide(tabla, f, where));
      for (const f of filas) aplicar(f, data);
      return { count: filas.length };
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
    docentePlanificacion: delegado("plan"),
    docentePlanUnidad: delegado("unidad"),
    docentePlanClase: delegado("clase"),
    docentePlanMaterial: delegado("material"),
    docenteCurso: delegado("curso"),
    docenteBibliotecaVersion: delegado("version"),
    docenteConsigna: delegado("consigna"),
    docenteConsignaMaterial: delegado("enlace"),
    docentePlanDocumento: delegado("documento"),
    docenteDocumentoItem: delegado("item"),
  };
  prisma.$transaction = async (arg: unknown) =>
    typeof arg === "function" ? (arg as (tx: unknown) => unknown)(prisma) : Promise.all(arg as Promise<unknown>[]);
  return { prisma, Prisma: { DbNull: null } };
});
vi.mock("./plan-almacen", () => ({
  almacenPlanConfigurado: () => true,
  urlSubidaMaterial: vi.fn(),
  urlVistaMaterial: H.urlVista,
  tamanoMaterial: vi.fn(),
  copiarMaterial: H.copiar,
  esArchivoInexistente: (e: unknown) => (e as { name?: string })?.name === "NoSuchKey",
  borrarArchivoMaterial: H.borrarArchivo,
}));

const B = await import("./biblioteca-servidor");

const WS = "ws1";
const OTRO = "ws2";
const AUTORA = 7;

/** Una planificación con una unidad y una clase con: un PDF, una imagen, un enlace y una subida sin confirmar. */
function sembrarPlan(workspaceId = WS) {
  const plan = { id: H.nuevoId("plan"), workspaceId, titulo: "Fotografía 4°", materia: "Fotografía", anio: "4°", nivel: "SECUNDARIO", descripcion: "Plan anual", copiadaDeId: null, copiadaDeVersionId: null };
  H.datos.plan.push(plan);
  const unidad = { id: H.nuevoId("unidad"), planificacionId: plan.id, orden: 0, titulo: "Luz", descripcion: null };
  H.datos.unidad.push(unidad);
  const clase = {
    id: H.nuevoId("clase"),
    planificacionId: plan.id,
    unidadId: unidad.id,
    orden: 0,
    titulo: "Luz natural",
    temas: "Hora dorada",
    tarea: "Sacar 5 fotos",
    tpModelo: { titulo: "TP 1", consignas: [{ texto: "Encuadre", peso: 100 }] },
    notasPrivadas: "SECRETO: Juan no entregó",
  };
  H.datos.clase.push(clase);
  const material = (orden: number, extra: Record<string, unknown>) => {
    const m: Record<string, unknown> & { id: string; clave: string | null } = { id: H.nuevoId("mat"), claseId: clase.id, orden, clave: null, nombreArchivo: null, mime: null, tamano: null, url: null, referencia: null, ...extra };
    H.datos.material.push(m);
    return m;
  };
  const pdf = material(0, { tipo: "ARCHIVO", titulo: "Apunte", clave: `registro-docente/plan/${plan.id}/a.pdf`, nombreArchivo: "apunte.pdf", mime: "application/pdf", tamano: 1000 });
  const foto = material(1, { tipo: "ARCHIVO", titulo: "Ejemplo", clave: `registro-docente/plan/${plan.id}/b.jpg`, nombreArchivo: "ejemplo.jpg", mime: "image/jpeg", tamano: 500 });
  const enlace = material(2, { tipo: "ENLACE", titulo: "Video", url: "https://youtu.be/x" });
  const sinConfirmar = material(3, { tipo: "ARCHIVO", titulo: "A medio subir", clave: `registro-docente/plan/${plan.id}/c.pdf`, nombreArchivo: "c.pdf", mime: "application/pdf", tamano: null });
  return { plan, unidad, clase, pdf, foto, enlace, sinConfirmar };
}

const publicar = (planificacionId: string, extra: Partial<Parameters<typeof B.publicarVersion>[2]> = {}) =>
  B.publicarVersion(WS, AUTORA, {
    planificacionId,
    autorNombre: "Belén",
    visibilidad: "PUBLICA",
    descripcion: null,
    archivosConfirmados: [],
    mantenerAnteriores: true,
    ...extra,
  });

const versiones = () => H.datos.version;

beforeEach(() => {
  H.reset();
  H.wheres.length = 0;
  vi.clearAllMocks();
  H.copiar.mockResolvedValue(undefined);
});

describe("publicarVersion", () => {
  it("copia sólo el archivo confirmado y nunca guarda las notas privadas", async () => {
    const s = sembrarPlan();
    const r = await publicar(s.plan.id, { archivosConfirmados: [s.pdf.id, s.sinConfirmar.id] });

    expect(H.copiar).toHaveBeenCalledTimes(1);
    expect(H.copiar).toHaveBeenCalledWith(s.pdf.clave, `registro-docente/biblioteca/${r.id}/1.pdf`);
    const v = versiones()[0];
    expect(v.id).toBe(r.id);
    expect(JSON.stringify(v)).not.toContain("SECRETO");
    const materiales = (v.contenido as { unidades: { clases: { materiales: Record<string, unknown>[] }[] }[] }).unidades[0].clases[0].materiales;
    expect(materiales).toEqual([
      expect.objectContaining({ tipo: "ARCHIVO", clave: `registro-docente/biblioteca/${r.id}/1.pdf`, nombreArchivo: "apunte.pdf", confirmadoPorUserId: AUTORA }),
      { tipo: "REFERENCIA", titulo: "Ejemplo", referencia: "ejemplo.jpg" },
      { tipo: "ENLACE", titulo: "Video", url: "https://youtu.be/x" },
    ]);
    expect(v).toMatchObject({ workspaceId: WS, titulo: "Fotografía 4°", materia: "Fotografía", nivel: "SECUNDARIO", cantidadUnidades: 1, cantidadClases: 1, autorNombre: "Belén" });
    expect(r.token).toMatch(/^[A-Za-z0-9_-]{24}$/);
  });

  it("numera los archivos de la biblioteca en orden de aparición", async () => {
    const s = sembrarPlan();
    const r = await publicar(s.plan.id, { archivosConfirmados: [s.foto.id, s.pdf.id] });
    expect(H.copiar.mock.calls).toEqual([
      [s.pdf.clave, `registro-docente/biblioteca/${r.id}/1.pdf`],
      [s.foto.clave, `registro-docente/biblioteca/${r.id}/2.jpg`],
    ]);
  });

  it("ignora materiales confirmados que no son de esa planificación", async () => {
    const s = sembrarPlan();
    const ajeno = sembrarPlan(OTRO);
    await publicar(s.plan.id, { archivosConfirmados: [ajeno.pdf.id] });
    expect(H.copiar).not.toHaveBeenCalled();
  });

  it("numero sube 1, 2 y sin mantenerAnteriores retira la PUBLICA anterior", async () => {
    const s = sembrarPlan();
    const enlace = await publicar(s.plan.id, { visibilidad: "ENLACE" });
    const v1 = await publicar(s.plan.id);
    const v2 = await publicar(s.plan.id, { mantenerAnteriores: false });
    expect([enlace.numero, v1.numero, v2.numero]).toEqual([1, 2, 3]);
    const por = (id: string) => versiones().find((v) => v.id === id)!;
    expect(por(v1.id).retiradaAt).toBeInstanceOf(Date);
    expect(por(v1.id).retiradaPorUserId).toBe(AUTORA);
    expect(por(enlace.id).retiradaAt ?? null).toBeNull();
    expect(por(v2.id).retiradaAt ?? null).toBeNull();
  });

  it("con mantenerAnteriores la anterior sigue publicada", async () => {
    const s = sembrarPlan();
    const v1 = await publicar(s.plan.id);
    await publicar(s.plan.id, { mantenerAnteriores: true });
    expect(versiones().find((v) => v.id === v1.id)!.retiradaAt ?? null).toBeNull();
  });

  it("sin nombre de autor no publica", async () => {
    const s = sembrarPlan();
    await expect(publicar(s.plan.id, { autorNombre: "  " })).rejects.toThrow("Falta el nombre de autor.");
    expect(versiones()).toHaveLength(0);
  });

  it("una planificación de otro espacio → NO_EXISTE", async () => {
    const s = sembrarPlan(OTRO);
    await expect(publicar(s.plan.id)).rejects.toThrow("NO_EXISTE");
  });

  it("si falla una copia, borra lo ya copiado y no crea la versión", async () => {
    const s = sembrarPlan();
    H.copiar.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("R2 caído"));
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(publicar(s.plan.id, { archivosConfirmados: [s.pdf.id, s.foto.id] })).rejects.toThrow();
    error.mockRestore();
    expect(versiones()).toHaveLength(0);
    expect(H.borrarArchivo).toHaveBeenCalledWith(expect.stringMatching(/^registro-docente\/biblioteca\/.+\/1\.pdf$/));
  });
});

describe("versionesDeMiPlanificacion", () => {
  it("lista las versiones de esa planificación y no ve las de otro espacio", async () => {
    const s = sembrarPlan();
    await publicar(s.plan.id);
    await publicar(s.plan.id, { visibilidad: "ENLACE" });
    const lista = await B.versionesDeMiPlanificacion(WS, s.plan.id);
    expect(lista.map((v) => v.numero)).toEqual([2, 1]);
    expect(lista[0]).toEqual(expect.objectContaining({ visibilidad: "ENLACE", copias: 0, retiradaAt: null }));
    expect(await B.versionesDeMiPlanificacion(OTRO, s.plan.id)).toEqual([]);
  });
});

describe("versionesDeMiEspacio", () => {
  it("incluye las de planificaciones borradas, primero las vigentes y no ve las de otro espacio", async () => {
    const s = sembrarPlan();
    const vieja = await publicar(s.plan.id);
    const enlace = await publicar(s.plan.id, { visibilidad: "ENLACE" });
    const otra = sembrarPlan();
    const deOtra = await publicar(otra.plan.id);
    // Fechas distintas para que el orden sea claro.
    H.datos.version.find((v) => v.id === vieja.id)!.publicadaAt = new Date(2026, 0, 1);
    H.datos.version.find((v) => v.id === enlace.id)!.publicadaAt = new Date(2026, 0, 2);
    H.datos.version.find((v) => v.id === deOtra.id)!.publicadaAt = new Date(2026, 0, 3);
    await B.retirarVersion(WS, { id: AUTORA, globalRole: "USER" }, deOtra.id);
    // La autora borra la planificación: las versiones quedan sin planificación.
    await (await import("@repo/db")).prisma.docentePlanificacion.delete({ where: { id: s.plan.id } });

    const lista = await B.versionesDeMiEspacio(WS);
    expect(lista.map((v) => v.id)).toEqual([enlace.id, vieja.id, deOtra.id]);
    expect(lista[0]).toEqual(expect.objectContaining({ planificacionId: null, visibilidad: "ENLACE", retiradaAt: null, titulo: "Fotografía 4°" }));
    expect(lista[2].retiradaAt).toBeInstanceOf(Date);
    expect(await B.versionesDeMiEspacio(OTRO)).toEqual([]);
  });
});

describe("buscarEnBiblioteca", () => {
  it("sólo devuelve PUBLICA no retiradas, y arma el where con los filtros", async () => {
    const s = sembrarPlan();
    const enlace = await publicar(s.plan.id, { visibilidad: "ENLACE" });
    const vieja = await publicar(s.plan.id);
    const nueva = await publicar(s.plan.id, { mantenerAnteriores: false, descripcion: "Con ejercicios de retrato" });

    const todo = await B.buscarEnBiblioteca({});
    expect(todo.total).toBe(1);
    expect(todo.fichas.map((f) => f.id)).toEqual([nueva.id]);
    expect(todo.fichas.map((f) => f.id)).not.toContain(enlace.id);
    expect(todo.fichas.map((f) => f.id)).not.toContain(vieja.id);
    expect(todo.fichas[0]).toEqual(
      expect.objectContaining({ titulo: "Fotografía 4°", autorNombre: "Belén", numero: 3, cantidadUnidades: 1, cantidadClases: 1, copias: 0 }),
    );
    expect(todo.fichas[0]).not.toHaveProperty("contenido");

    H.wheres.length = 0;
    const filtrado = await B.buscarEnBiblioteca({ materia: "fotografía", anio: "4°", nivel: "SECUNDARIO", texto: "RETRATO" });
    expect(filtrado.fichas.map((f) => f.id)).toEqual([nueva.id]);
    expect(H.wheres[0]).toEqual({
      visibilidad: "PUBLICA",
      retiradaAt: null,
      materia: { equals: "fotografía", mode: "insensitive" },
      anio: "4°",
      nivel: "SECUNDARIO",
      OR: [
        { titulo: { contains: "RETRATO", mode: "insensitive" } },
        { materia: { contains: "RETRATO", mode: "insensitive" } },
        { descripcion: { contains: "RETRATO", mode: "insensitive" } },
      ],
    });
    expect((await B.buscarEnBiblioteca({ texto: "acuarela" })).total).toBe(0);
  });

  it("pagina de a 20, de la más nueva a la más vieja", async () => {
    for (let i = 0; i < 25; i++) {
      H.datos.version.push({ id: `v${i}`, planificacionId: null, workspaceId: WS, numero: 1, titulo: `P${i}`, materia: "M", anio: "1°", nivel: "PRIMARIO", descripcion: null, autorNombre: "A", visibilidad: "PUBLICA", token: `t${i}`, contenido: { unidades: [] }, cantidadUnidades: 0, cantidadClases: 0, copias: 0, publicadaAt: new Date(2026, 0, i + 1), retiradaAt: null });
    }
    const p1 = await B.buscarEnBiblioteca({});
    const p2 = await B.buscarEnBiblioteca({ pagina: 2 });
    expect(p1.total).toBe(25);
    expect(p1.fichas).toHaveLength(20);
    expect(p1.fichas[0].id).toBe("v24");
    expect(p2.fichas.map((f) => f.id)).toEqual(["v4", "v3", "v2", "v1", "v0"]);
  });
});

describe("verVersion", () => {
  it("por id sólo PUBLICA; por token también ENLACE; retiradas → null", async () => {
    const s = sembrarPlan();
    const enlace = await publicar(s.plan.id, { visibilidad: "ENLACE", descripcion: "Para mi colega" });
    expect(await B.verVersion({ id: enlace.id })).toBeNull();
    const porToken = await B.verVersion({ token: enlace.token });
    expect(porToken).toEqual(expect.objectContaining({ id: enlace.id, visibilidad: "ENLACE", descripcion: "Para mi colega" }));
    expect(porToken!.contenido.unidades[0].clases[0].titulo).toBe("Luz natural");

    const publica = await publicar(s.plan.id);
    expect(await B.verVersion({ id: publica.id })).toEqual(expect.objectContaining({ id: publica.id, visibilidad: "PUBLICA" }));
    expect((await B.verVersion({ id: publica.id }))?.esDeMiEspacio).toBe(false);
    expect((await B.verVersion({ id: publica.id }, WS))?.esDeMiEspacio).toBe(true);
    expect((await B.verVersion({ id: publica.id }, OTRO))?.esDeMiEspacio).toBe(false);

    await B.retirarVersion(WS, { id: AUTORA, globalRole: "USER" }, publica.id);
    expect(await B.verVersion({ id: publica.id })).toBeNull();
    expect(await B.verVersion({ token: publica.token })).toBeNull();
  });
});

describe("urlArchivoDeVersion", () => {
  it("firma sólo claves que figuran en el contenido de una versión no retirada", async () => {
    const s = sembrarPlan();
    const v = await publicar(s.plan.id, { archivosConfirmados: [s.pdf.id] });
    const clave = `registro-docente/biblioteca/${v.id}/1.pdf`;
    expect(await B.urlArchivoDeVersion(v.id, clave)).toBe(`https://r2/ver/${clave}`);
    expect(H.urlVista).toHaveBeenCalledWith(clave, "apunte.pdf");
    expect(await B.urlArchivoDeVersion(v.id, s.pdf.clave!)).toBeNull();
    expect(await B.urlArchivoDeVersion(v.id, `registro-docente/biblioteca/${v.id}/2.jpg`)).toBeNull();

    await B.retirarVersion(WS, { id: AUTORA, globalRole: "USER" }, v.id);
    expect(await B.urlArchivoDeVersion(v.id, clave)).toBeNull();
  });
});

describe("copiarVersion", () => {
  it("lee paraTraer ausente como null (versiones viejas) y copia el que existe", async () => {
    const s = sembrarPlan();
    const v = await publicar(s.plan.id);
    const guardada = versiones()[0].contenido as { unidades: { clases: Record<string, unknown>[] }[] };
    expect(guardada.unidades[0].clases[0]).toHaveProperty("paraTraer");
    delete guardada.unidades[0].clases[0].paraTraer;
    const viejo = await B.copiarVersion(OTRO, { id: v.id });
    expect(H.datos.clase.find((c) => c.planificacionId === viejo)!.paraTraer).toBeNull();
    guardada.unidades[0].clases[0].paraTraer = "Tijera";
    const nuevo = await B.copiarVersion(OTRO, { id: v.id });
    expect(H.datos.clase.find((c) => c.planificacionId === nuevo)!.paraTraer).toBe("Tijera");
  });

  it("funciona aunque la autora haya borrado su planificación: copia desde la biblioteca", async () => {
    const s = sembrarPlan();
    const v = await publicar(s.plan.id, { archivosConfirmados: [s.pdf.id] });
    // La autora borra su planificación: la versión queda con planificacionId null.
    borrarEnCascada("plan", H.datos.plan.find((p) => p.id === s.plan.id)!);
    expect(versiones()[0].planificacionId).toBeNull();
    H.copiar.mockClear();

    const nuevoId = await B.copiarVersion(OTRO, { id: v.id });

    const plan = H.datos.plan.find((p) => p.id === nuevoId)!;
    expect(plan).toMatchObject({ workspaceId: OTRO, titulo: "Fotografía 4°", materia: "Fotografía", anio: "4°", nivel: "SECUNDARIO", copiadaDeVersionId: v.id });
    const unidades = H.datos.unidad.filter((u) => u.planificacionId === nuevoId);
    expect(unidades).toEqual([expect.objectContaining({ titulo: "Luz", orden: 0 })]);
    const clases = H.datos.clase.filter((c) => c.planificacionId === nuevoId);
    expect(clases).toEqual([
      expect.objectContaining({ titulo: "Luz natural", temas: "Hora dorada", tarea: "Sacar 5 fotos", notasPrivadas: null, unidadId: unidades[0].id }),
    ]);
    expect(clases[0].tpModelo).toEqual({ titulo: "TP 1", consignas: [{ texto: "Encuadre", peso: 100 }] });

    const materiales = H.datos.material.filter((m) => m.claseId === clases[0].id);
    const archivo = materiales.find((m) => m.tipo === "ARCHIVO")!;
    expect(archivo).toMatchObject({ titulo: "Apunte", nombreArchivo: "apunte.pdf", mime: "application/pdf", tamano: 1000, clave: `registro-docente/plan/${nuevoId}/${archivo.id}.pdf` });
    expect(H.copiar).toHaveBeenCalledTimes(1);
    expect(H.copiar).toHaveBeenCalledWith(`registro-docente/biblioteca/${v.id}/1.pdf`, archivo.clave);
    expect(materiales.map((m) => m.tipo)).toEqual(["ARCHIVO", "REFERENCIA", "ENLACE"]);
    expect(versiones()[0].copias).toBe(1);
  });

  it("por token copia una ENLACE; si falta el archivo en la biblioteca queda como referencia", async () => {
    const s = sembrarPlan();
    const v = await publicar(s.plan.id, { visibilidad: "ENLACE", archivosConfirmados: [s.pdf.id] });
    H.copiar.mockRejectedValueOnce(Object.assign(new Error("no está"), { name: "NoSuchKey" }));
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const nuevoId = await B.copiarVersion(WS, { token: v.token });
    error.mockRestore();
    const clase = H.datos.clase.find((c) => c.planificacionId === nuevoId)!;
    const primero = H.datos.material.filter((m) => m.claseId === clase.id).sort((a, b) => (a.orden as number) - (b.orden as number))[0];
    expect(primero).toMatchObject({ tipo: "REFERENCIA", titulo: "Apunte", referencia: "apunte.pdf", clave: null });
    await expect(B.copiarVersion(WS, { id: v.id })).rejects.toThrow("NO_EXISTE");
    expect(versiones()[0].copias).toBe(1);
  });

  it("si la copia de un archivo falla por otra causa, no deja la planificación a medias", async () => {
    const s = sembrarPlan();
    const v = await publicar(s.plan.id, { archivosConfirmados: [s.pdf.id] });
    const antes = H.datos.plan.length;
    H.copiar.mockRejectedValueOnce(new Error("R2 caído"));
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(B.copiarVersion(WS, { id: v.id })).rejects.toThrow();
    error.mockRestore();
    expect(H.datos.plan).toHaveLength(antes);
    expect(versiones()[0].copias).toBe(0);
  });

  it("una versión retirada → NO_EXISTE", async () => {
    const s = sembrarPlan();
    const v = await publicar(s.plan.id);
    await B.retirarVersion(WS, { id: AUTORA, globalRole: "USER" }, v.id);
    await expect(B.copiarVersion(OTRO, { id: v.id })).rejects.toThrow("NO_EXISTE");
    await expect(B.copiarVersion(OTRO, { token: v.token })).rejects.toThrow("NO_EXISTE");
  });
});

describe("retirarVersion", () => {
  it("otro espacio sin ser superadministrador → NO_PERMITIDO; con SUPER_ADMIN la retira", async () => {
    const s = sembrarPlan();
    const v = await publicar(s.plan.id);
    await expect(B.retirarVersion(OTRO, { id: 99, globalRole: "USER" }, v.id)).rejects.toThrow("NO_PERMITIDO");
    expect(versiones()[0].retiradaAt ?? null).toBeNull();

    await B.retirarVersion(OTRO, { id: 1, globalRole: "SUPER_ADMIN" }, v.id);
    expect(versiones()[0].retiradaAt).toBeInstanceOf(Date);
    expect(versiones()[0].retiradaPorUserId).toBe(1);
  });

  it("la autora retira la suya; una versión que no existe → NO_EXISTE", async () => {
    const s = sembrarPlan();
    const v = await publicar(s.plan.id);
    await B.retirarVersion(WS, { id: AUTORA, globalRole: "USER" }, v.id);
    expect(versiones()[0].retiradaPorUserId).toBe(AUTORA);
    await expect(B.retirarVersion(WS, { id: AUTORA, globalRole: "USER" }, "nada")).rejects.toThrow("NO_EXISTE");
  });
});

describe("biblioteca con el banco de consignas", () => {
  const CAMPOS = {
    opciones: null,
    correcta: null,
    verdadera: null,
    pideJustificacion: false,
    puntosJustificacion: null,
    respuestaJustificacion: null,
    respuestaEsperada: null,
    renglones: 6,
    temas: "",
    archivadaAt: null,
  };

  /** Agrega al plan de `sembrarPlan` material de unidad, tres consignas (dos archivadas) y dos documentos. */
  function sembrarBanco(s: ReturnType<typeof sembrarPlan>) {
    const manual = { id: H.nuevoId("mat"), unidadId: s.unidad.id, claseId: null, orden: 0, tipo: "ARCHIVO", titulo: "Manual", clave: `registro-docente/plan/${s.plan.id}/m.pdf`, nombreArchivo: "manual.pdf", mime: "application/pdf", tamano: 900, url: null, referencia: null };
    H.datos.material.push(manual);
    const base = { planificacionId: s.plan.id, unidadId: s.unidad.id, ...CAMPOS };
    H.datos.consigna.push(
      { ...base, id: "k1", claseId: s.clase.id, tipo: "OPCION_MULTIPLE", enunciado: "¿Qué luz?", opciones: ["Dura", "Suave"], correcta: 1, respuestaEsperada: "La suave", puntaje: 2, orden: 0 },
      { ...base, id: "k2", claseId: null, tipo: "VERDADERO_FALSO", enunciado: "Archivada sin uso", verdadera: true, puntaje: 1, orden: 1, archivadaAt: new Date("2027-01-01") },
      { ...base, id: "k3", claseId: null, tipo: "DESARROLLO", enunciado: "Archivada en uso", puntaje: 4, orden: 2, archivadaAt: new Date("2027-01-01") },
    );
    H.datos.enlace.push(
      { consignaId: "k1", materialId: manual.id, ubicacion: "Página 3", orden: 0 },
      { consignaId: "k1", materialId: s.pdf.id, ubicacion: null, orden: 1 },
      { consignaId: "k1", materialId: s.foto.id, ubicacion: "Abajo", orden: 2 },
      { consignaId: "k1", materialId: s.sinConfirmar.id, ubicacion: null, orden: 3 },
    );
    H.datos.documento.push(
      { id: "d1", planificacionId: s.plan.id, unidadId: s.unidad.id, tipo: "PRUEBA", titulo: "Prueba 1", instrucciones: "Sin celular", versiones: 2, semilla: "semillaoriginal1", orden: 0 },
      { id: "d2", planificacionId: s.plan.id, unidadId: null, tipo: "GUIA", titulo: "Guía general", instrucciones: null, versiones: 1, semilla: "semillaoriginal2", orden: 1 },
    );
    H.datos.item.push(
      { id: "i1", documentoId: "d1", orden: 0, consignaId: "k1", texto: null, puntaje: 3 },
      { id: "i2", documentoId: "d1", orden: 1, consignaId: "k3", texto: null, puntaje: null },
      { id: "i3", documentoId: "d2", orden: 0, consignaId: null, texto: "Leé el manual", puntaje: null },
      { id: "i4", documentoId: "d2", orden: 1, consignaId: "k1", texto: null, puntaje: null },
    );
    return { manual };
  }

  type Contenido = {
    unidades: { materiales?: Record<string, unknown>[]; consignas?: Record<string, unknown>[]; documentos?: Record<string, unknown>[]; clases: Record<string, unknown>[] }[];
    documentosGenerales?: Record<string, unknown>[];
  };

  it("publicarVersion publica material de unidad, consignas con su clave y documentos; el archivo sin confirmar pasa a referencia", async () => {
    const s = sembrarPlan();
    const { manual } = sembrarBanco(s);
    const r = await publicar(s.plan.id, { archivosConfirmados: [s.pdf.id, manual.id] });

    // Los archivos se numeran en orden de aparición: primero el de la unidad, después los de sus clases.
    expect(H.copiar.mock.calls).toEqual([
      [manual.clave, `registro-docente/biblioteca/${r.id}/1.pdf`],
      [s.pdf.clave, `registro-docente/biblioteca/${r.id}/2.pdf`],
    ]);
    const c = versiones()[0].contenido as Contenido;
    const u = c.unidades[0];
    expect(u.materiales).toEqual([expect.objectContaining({ tipo: "ARCHIVO", titulo: "Manual", clave: `registro-docente/biblioteca/${r.id}/1.pdf` })]);
    expect(u.consignas).toEqual([
      expect.objectContaining({
        tipo: "OPCION_MULTIPLE",
        opciones: ["Dura", "Suave"],
        correcta: 1,
        respuestaEsperada: "La suave",
        clase: 0,
        materiales: [
          { ref: { lugar: "unidad", n: 0 }, ubicacion: "Página 3" },
          { ref: { lugar: "clase", clase: 0, n: 0 }, ubicacion: null },
          // La foto no se confirmó como propia: se publica como referencia y el enlace la sigue.
          { ref: { lugar: "clase", clase: 0, n: 1 }, ubicacion: "Abajo" },
        ],
      }),
      expect.objectContaining({ enunciado: "Archivada en uso", clase: null }),
    ]);
    expect(u.clases[0].materiales).toContainEqual({ tipo: "REFERENCIA", titulo: "Ejemplo", referencia: "ejemplo.jpg" });
    expect(u.documentos).toEqual([
      { tipo: "PRUEBA", titulo: "Prueba 1", instrucciones: "Sin celular", versiones: 2, semilla: "semillaoriginal1", items: [{ consigna: 0, puntaje: 3 }, { consigna: 1, puntaje: null }] },
    ]);
    expect(c.documentosGenerales).toEqual([
      { tipo: "GUIA", titulo: "Guía general", instrucciones: null, versiones: 1, semilla: "semillaoriginal2", items: [{ texto: "Leé el manual" }, { unidad: 0, consigna: 0, puntaje: null }] },
    ]);
    const json = JSON.stringify(versiones()[0]);
    expect(json).not.toContain("Archivada sin uso");
    expect(json).not.toContain("SECRETO");
  });

  it("urlArchivoDeVersion firma también el archivo del material de la unidad", async () => {
    const s = sembrarPlan();
    const { manual } = sembrarBanco(s);
    const r = await publicar(s.plan.id, { archivosConfirmados: [manual.id] });
    expect(await B.urlArchivoDeVersion(r.id, `registro-docente/biblioteca/${r.id}/1.pdf`)).toBe(`https://r2/ver/registro-docente/biblioteca/${r.id}/1.pdf`);
  });

  it("copiarVersion de una versión vieja (sin consignas, documentos ni material de unidad) funciona igual que antes", async () => {
    const s = sembrarPlan();
    sembrarBanco(s);
    const v = await publicar(s.plan.id, { archivosConfirmados: [s.pdf.id] });
    const guardada = versiones()[0].contenido as Contenido;
    for (const u of guardada.unidades) {
      delete u.materiales;
      delete u.consignas;
      delete u.documentos;
    }
    delete guardada.documentosGenerales;
    H.copiar.mockClear();

    const nuevoId = await B.copiarVersion(OTRO, { id: v.id });

    const clases = H.datos.clase.filter((c) => c.planificacionId === nuevoId);
    expect(clases).toHaveLength(1);
    expect(H.datos.material.filter((m) => m.claseId === clases[0].id).map((m) => m.tipo)).toEqual(["ARCHIVO", "REFERENCIA", "ENLACE"]);
    expect(H.copiar).toHaveBeenCalledTimes(1);
    expect(H.datos.consigna.filter((c) => c.planificacionId === nuevoId)).toHaveLength(0);
    expect(H.datos.documento.filter((d) => d.planificacionId === nuevoId)).toHaveLength(0);
    expect(versiones()[0].copias).toBe(1);
  });

  it("copiarVersion de un contenido nuevo crea consignas, enlaces y documentos que apuntan a la planificación nueva", async () => {
    const s = sembrarPlan();
    const { manual } = sembrarBanco(s);
    const v = await publicar(s.plan.id, { archivosConfirmados: [manual.id, s.pdf.id] });
    // Un documento publicado sin semilla recibe una nueva.
    delete (versiones()[0].contenido as Contenido).documentosGenerales![0].semilla;
    H.copiar.mockClear();

    const nuevoId = await B.copiarVersion(OTRO, { id: v.id });

    const unidad = H.datos.unidad.find((u) => u.planificacionId === nuevoId)!;
    const clase = H.datos.clase.find((c) => c.planificacionId === nuevoId)!;
    const deUnidad = H.datos.material.filter((m) => m.unidadId === unidad.id);
    expect(deUnidad).toEqual([expect.objectContaining({ tipo: "ARCHIVO", titulo: "Manual", clave: `registro-docente/plan/${nuevoId}/${deUnidad[0].id}.pdf` })]);
    expect(H.copiar).toHaveBeenCalledWith(`registro-docente/biblioteca/${v.id}/1.pdf`, deUnidad[0].clave);
    const deClase = H.datos.material.filter((m) => m.claseId === clase.id).sort((a, b) => (a.orden as number) - (b.orden as number));

    const consignas = H.datos.consigna.filter((c) => c.planificacionId === nuevoId).sort((a, b) => (a.orden as number) - (b.orden as number));
    expect(consignas).toEqual([
      expect.objectContaining({ unidadId: unidad.id, claseId: clase.id, tipo: "OPCION_MULTIPLE", opciones: ["Dura", "Suave"], correcta: 1, respuestaEsperada: "La suave", puntaje: 2, archivadaAt: null }),
      expect.objectContaining({ unidadId: unidad.id, claseId: null, enunciado: "Archivada en uso", archivadaAt: null }),
    ]);
    const [k1, k3] = consignas.map((c) => c.id);
    expect(
      H.datos.enlace
        .filter((e) => e.consignaId === k1)
        .sort((a, b) => (a.orden as number) - (b.orden as number))
        .map((e) => [e.materialId, e.ubicacion]),
    ).toEqual([
      [deUnidad[0].id, "Página 3"],
      [deClase[0].id, null],
      [deClase[1].id, "Abajo"],
    ]);

    const docs = H.datos.documento.filter((d) => d.planificacionId === nuevoId).sort((a, b) => (a.orden as number) - (b.orden as number));
    expect(docs).toEqual([
      expect.objectContaining({ unidadId: unidad.id, tipo: "PRUEBA", titulo: "Prueba 1", instrucciones: "Sin celular", versiones: 2, semilla: "semillaoriginal1" }),
      expect.objectContaining({ unidadId: null, tipo: "GUIA", titulo: "Guía general", semilla: expect.stringMatching(/^[a-z0-9]{16}$/) }),
    ]);
    const items = (id: unknown) =>
      H.datos.item
        .filter((i) => i.documentoId === id)
        .sort((a, b) => (a.orden as number) - (b.orden as number))
        .map((i) => [i.consignaId ?? null, i.texto ?? null, i.puntaje ?? null]);
    expect(items(docs[0].id)).toEqual([
      [k1, null, 3],
      [k3, null, null],
    ]);
    expect(items(docs[1].id)).toEqual([
      [null, "Leé el manual", null],
      [k1, null, null],
    ]);

    // Nada de la copia apunta a filas de la planificación original.
    const originales = new Set([s.plan.id, s.unidad.id, s.clase.id, s.pdf.id, s.foto.id, manual.id, "k1", "k2", "k3", "d1", "d2"]);
    for (const f of [...consignas, ...docs, ...H.datos.enlace.filter((e) => [k1, k3].includes(e.consignaId as string))]) {
      for (const k of ["planificacionId", "unidadId", "claseId", "materialId", "consignaId"]) expect(originales.has(f[k] as string)).toBe(false);
    }
  });

  it("copiarVersion: un enlace o un ítem que apunta a algo que no está en el contenido se descarta sin error", async () => {
    const s = sembrarPlan();
    sembrarBanco(s);
    const v = await publicar(s.plan.id);
    const c = versiones()[0].contenido as Contenido;
    (c.unidades[0].consignas![0].materiales as unknown[]).push({ ref: { lugar: "clase", clase: 9, n: 0 }, ubicacion: null });
    (c.unidades[0].documentos![0].items as unknown[]).push({ consigna: 42, puntaje: null });
    const nuevoId = await B.copiarVersion(OTRO, { id: v.id });
    const k1 = H.datos.consigna.find((x) => x.planificacionId === nuevoId && x.enunciado === "¿Qué luz?")!.id;
    expect(H.datos.enlace.filter((e) => e.consignaId === k1)).toHaveLength(3);
    const doc = H.datos.documento.find((d) => d.planificacionId === nuevoId && d.titulo === "Prueba 1")!;
    expect(H.datos.item.filter((i) => i.documentoId === doc.id)).toHaveLength(2);
  });
});
