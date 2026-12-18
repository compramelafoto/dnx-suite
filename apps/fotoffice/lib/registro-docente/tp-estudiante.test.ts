import { beforeEach, describe, expect, it, vi } from "vitest";

type Fila = Record<string, unknown>;

/** Base simulada en memoria, como la de tp-servidor.test.ts (filtros por relación «hacia arriba»). */
const B = vi.hoisted(() => {
  const datos: Record<string, Fila[]> = {};
  const escrituras: string[] = [];
  let n = 0;
  const RELACIONES: Record<string, Record<string, [string, string]>> = {
    docenteTp: { evaluacion: ["docenteEvaluacion", "evaluacionId"] },
    docenteEvaluacion: { curso: ["docenteCurso", "cursoId"] },
    docenteEntrega: { tp: ["docenteTp", "tpId"], estudiante: ["docenteEstudiante", "estudianteId"] },
    docenteCorreccion: { entrega: ["docenteEntrega", "entregaId"] },
  };
  const esObjeto = (v: unknown): v is Record<string, unknown> =>
    typeof v === "object" && v !== null && !(v instanceof Date) && !Array.isArray(v);
  const relacionado = (tabla: string, f: Fila, campo: string): Fila | null => {
    const [destino, fk] = RELACIONES[tabla]![campo]!;
    return (datos[destino] ?? []).find((x) => x.id === f[fk]) ?? null;
  };
  const cumple = (tabla: string, f: Fila, w: Record<string, unknown> = {}): boolean =>
    Object.entries(w).every(([k, v]) => {
      if (RELACIONES[tabla]?.[k]) {
        const r = relacionado(tabla, f, k);
        return r !== null && cumple(RELACIONES[tabla]![k]![0], r, v as Record<string, unknown>);
      }
      if (esObjeto(v) && "in" in v) return (v.in as unknown[]).includes(f[k]);
      if (esObjeto(v) && "not" in v) return (f[k] ?? null) !== (v.not ?? null);
      if (esObjeto(v)) return cumple(tabla, f, v); // clave compuesta: tpId_estudianteId
      if (v instanceof Date) return f[k] instanceof Date && f[k].getTime() === v.getTime();
      return (f[k] ?? null) === (v ?? null);
    });
  // Copia, como la base de verdad: lo leído no cambia si la fila cambia después.
  const conInclude = (tabla: string, f: Fila, include?: Record<string, unknown>): Fila => {
    if (!include) return { ...f };
    const out = { ...f };
    for (const k of Object.keys(include)) {
      if (!RELACIONES[tabla]?.[k]) throw new Error(`include no simulado: ${tabla}.${k}`);
      out[k] = relacionado(tabla, f, k);
    }
    return out;
  };
  const plano = (w: Record<string, unknown>): Fila =>
    Object.fromEntries(Object.entries(w).flatMap(([k, v]) => (esObjeto(v) ? Object.entries(v) : [[k, v]])));
  const tabla = (nombre: string) => {
    datos[nombre] ??= [];
    const t = () => datos[nombre]!;
    const anota = (op: string) => escrituras.push(`${nombre}.${op}`);
    return {
      findFirst: async (a: { where: Record<string, unknown>; include?: Record<string, unknown> }) => {
        const f = t().find((x) => cumple(nombre, x, a.where));
        return f ? conInclude(nombre, f, a.include) : null;
      },
      findMany: async (a: { where?: Record<string, unknown>; include?: Record<string, unknown> } = {}) =>
        t().filter((x) => cumple(nombre, x, a.where)).map((x) => conInclude(nombre, x, a.include)),
      count: async (a: { where?: Record<string, unknown> } = {}) => t().filter((x) => cumple(nombre, x, a.where)).length,
      create: async (a: { data: Fila }) => {
        // Clave única de la foto, como en la base real.
        if (nombre === "docenteEntregaArchivo" && t().some((x) => x.clave === a.data.clave)) {
          throw Object.assign(new Error("Unique constraint"), { code: "P2002" });
        }
        anota("create");
        const f = { id: `${nombre}-${++n}`, ...a.data };
        t().push(f);
        return f;
      },
      update: async (a: { where: { id: string }; data: Fila }) => {
        anota("update");
        const h = t().find((x) => x.id === a.where.id);
        if (!h) throw new Error(`update sin fila: ${nombre} ${a.where.id}`);
        Object.assign(h, a.data);
        return h;
      },
      updateMany: async (a: { where: Record<string, unknown>; data: Fila }) => {
        anota("updateMany");
        const hits = t().filter((x) => cumple(nombre, x, a.where));
        for (const h of hits) Object.assign(h, a.data);
        return { count: hits.length };
      },
      deleteMany: async (a: { where: Record<string, unknown> }) => {
        anota("deleteMany");
        const antes = t().length;
        datos[nombre] = t().filter((x) => !cumple(nombre, x, a.where));
        return { count: antes - datos[nombre]!.length };
      },
      upsert: async (a: { where: Record<string, unknown>; create: Fila; update: Fila }) => {
        anota("upsert");
        const h = t().find((x) => cumple(nombre, x, a.where));
        if (h) return Object.assign(h, a.update);
        const f = { id: `${nombre}-${++n}`, ...plano(a.where), ...a.create };
        t().push(f);
        return f;
      },
    };
  };
  const prisma = {
    docenteCurso: tabla("docenteCurso"),
    docenteEstudiante: tabla("docenteEstudiante"),
    docenteEvaluacion: tabla("docenteEvaluacion"),
    docenteTp: tabla("docenteTp"),
    docenteTpConsigna: tabla("docenteTpConsigna"),
    docenteEntrega: tabla("docenteEntrega"),
    docenteEntregaArchivo: tabla("docenteEntregaArchivo"),
    docenteCorreccion: tabla("docenteCorreccion"),
    docenteNota: tabla("docenteNota"),
    // Lo del estudiante nunca lee la corrección automática: cualquier uso revienta el test.
    docenteCorreccionIa: new Proxy({}, { get: () => () => { throw new Error("el estudiante no puede leer DocenteCorreccionIa"); } }),
    $transaction: async <T,>(fn: (tx: unknown) => Promise<T>): Promise<T> => fn(prisma),
  };
  class Decimal {
    constructor(private v: number) {}
    toString() {
      return String(this.v);
    }
  }
  /** Lo que hay «en el bucket»: clave → tamaño. */
  const bucket = new Map<string, number>();
  return {
    datos,
    escrituras,
    prisma,
    Decimal,
    bucket,
    vaciar: () => {
      for (const k of Object.keys(datos)) datos[k] = [];
      escrituras.length = 0;
      bucket.clear();
    },
  };
});

vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: B.prisma, Prisma: { Decimal: B.Decimal } }));
vi.mock("./tp-almacen", () => ({
  urlVistaFoto: vi.fn(async (clave: string) => `https://firmada.test/ver/${clave}`),
  urlSubidaFoto: vi.fn(async (clave: string) => `https://firmada.test/subir/${clave}`),
  tamanoFoto: vi.fn(async (clave: string) => B.bucket.get(clave) ?? null),
  borrarFoto: vi.fn(async (clave: string) => {
    B.bucket.delete(clave);
  }),
  leerObjeto: vi.fn(async () => new Uint8Array([1, 2, 3])),
  guardarFotoLimpia: vi.fn(async (clave: string, _tipo: string, bytes: Uint8Array) => {
    B.bucket.set(clave, bytes.length);
  }),
}));
vi.mock("./tp-foto-limpia", () => ({
  limpiarFoto: vi.fn(async () => ({ bytes: new Uint8Array(40), datosToma: { camara: "Nikon D850", iso: 400 } })),
}));
vi.mock("./cuentas-servidor", () => ({
  datosDeLaDocente: vi.fn(async (workspaceId: string, cursoId: string) =>
    B.datos.docenteCurso!.some((c) => c.id === cursoId && c.workspaceId === workspaceId)
      ? { docente: "Prof. Belén", curso: `Curso ${cursoId}`, escuela: "EESO 1" }
      : null,
  ),
  estudiantesDeLaCuenta: vi.fn(async (userId: number) =>
    B.datos
      .docenteEstudiante!.filter((e) => e.userId === userId && e.bajaAt === null)
      .map((e) => ({
        estudianteId: e.id,
        nombre: `${e.nombre} ${e.apellido}`,
        curso: `Curso ${e.cursoId}`,
        escuela: "EESO 1",
        docente: "Prof. Belén",
        cicloLectivo: 2026,
        workspace: { id: e.workspaceId, name: "Espacio" },
      })),
  ),
}));

const almacen = await import("./tp-almacen");
const limpia = await import("./tp-foto-limpia");
const S = await import("./tp-estudiante");

const d = (nombre: string) => B.datos[nombre]!;
const USUARIO = 50;
const OTRO_USUARIO = 51;
const MB = 1024 * 1024;

function sembrar() {
  B.vaciar();
  d("docenteCurso").push({ id: "cur-1", workspaceId: "ws-1" }, { id: "cur-2", workspaceId: "ws-1" });
  const est = (id: string, cursoId: string, userId: number | null, extra: Fila = {}) =>
    d("docenteEstudiante").push({
      id,
      workspaceId: "ws-1",
      cursoId,
      apellido: "Pérez",
      nombre: id,
      dni: "40111222",
      notaPrivada: "secreto",
      reglas: {},
      orden: 1,
      bajaAt: null,
      userId,
      ...extra,
    });
  est("e-yo", "cur-1", USUARIO);
  est("e-compa", "cur-1", OTRO_USUARIO);
  est("e-yo-2", "cur-2", USUARIO);

  d("docenteEvaluacion").push(
    { id: "ev-1", cursoId: "cur-1", titulo: "TP Luz", tipo: "tp", periodo: "T1" },
    { id: "ev-2", cursoId: "cur-1", titulo: "TP borrador", tipo: "tp", periodo: "T1" },
    { id: "ev-3", cursoId: "cur-1", titulo: "TP cerrado", tipo: "tp", periodo: "T1" },
    { id: "ev-4", cursoId: "cur-2", titulo: "TP Color", tipo: "tp", periodo: "T1" },
  );
  d("docenteTp").push(
    { id: "tp-1", evaluacionId: "ev-1", consignaGeneral: "Sacá fotos", entregaHasta: new Date("2026-12-10T00:00:00Z"), codigo: "LUZLUZLU", publicadoAt: new Date(), cerradoAt: null, createdAt: new Date("2026-11-01") },
    { id: "tp-2", evaluacionId: "ev-2", consignaGeneral: null, entregaHasta: null, codigo: "BORRADOR", publicadoAt: null, cerradoAt: null, createdAt: new Date("2026-11-02") },
    { id: "tp-3", evaluacionId: "ev-3", consignaGeneral: null, entregaHasta: null, codigo: "CERRADOO", publicadoAt: new Date(), cerradoAt: new Date(), createdAt: new Date("2026-11-03") },
    { id: "tp-4", evaluacionId: "ev-4", consignaGeneral: null, entregaHasta: null, codigo: "COLORCOL", publicadoAt: new Date(), cerradoAt: null, createdAt: new Date("2026-11-04") },
  );
  d("docenteTpConsigna").push(
    { id: "c2", tpId: "tp-1", orden: 2, texto: "Luz suave", peso: 40, respuestaEsperada: "difusor" },
    { id: "c1", tpId: "tp-1", orden: 1, texto: "Luz dura", peso: 60, respuestaEsperada: "sombras marcadas" },
  );
  d("docenteEntrega");
  d("docenteEntregaArchivo");
  d("docenteCorreccion");
  d("docenteNota");
}

beforeEach(() => {
  sembrar();
  vi.mocked(almacen.borrarFoto).mockClear();
  vi.mocked(almacen.leerObjeto).mockClear();
  vi.mocked(almacen.guardarFotoLimpia).mockClear();
  vi.mocked(limpia.limpiarFoto).mockClear();
});

/** Entrega propia en tp-1 con `fotos` fotos ya confirmadas. */
function entregaConFotos(estado: string, fotos: number, extra: Fila = {}) {
  d("docenteEntrega").push({ id: "en-yo", tpId: "tp-1", estudianteId: "e-yo", estado, entregadaAt: null, tarde: false, reentregaHabilitada: false, ...extra });
  for (let i = 1; i <= fotos; i++) {
    const clave = `registro-docente/tp/tp-1/en-yo/f${i}.jpg`;
    d("docenteEntregaArchivo").push({ id: `f${i}`, entregaId: "en-yo", clave, orden: i, tipo: "image/jpeg", tamano: 100 });
    B.bucket.set(clave, 100);
  }
}

/**
 * La próxima lectura de `tabla.metodo` (después de que se leyó la entrega) corre antes `cambio`:
 * simula que la docente hizo algo entre la lectura y la escritura.
 */
function enElMedio(tabla: "docenteEntregaArchivo", metodo: "findFirst" | "findMany" | "count", cambio: () => void) {
  const t = B.prisma[tabla] as Record<string, (a: unknown) => Promise<unknown>>;
  const real = t[metodo]!;
  vi.spyOn(t, metodo).mockImplementationOnce(async (a: unknown) => {
    cambio();
    return real(a);
  });
}
const aprobarYa = () => () => {
  d("docenteEntrega").find((e) => e.id === "en-yo")!.estado = "APROBADA";
};

/** Pide subir y deja el objeto «en el bucket» como si el navegador lo hubiera subido. */
async function subir(tamano = 500): Promise<string> {
  const r = await S.pedirSubidaFoto("LUZLUZLU", USUARIO, "image/jpeg", tamano);
  if (!r.ok) throw new Error(r.error);
  B.bucket.set(r.clave, tamano);
  return r.clave;
}

describe("verTp", () => {
  it("un TP sin publicar no existe", async () => {
    expect(await S.verTp("BORRADOR", USUARIO)).toEqual({ estado: "NO_EXISTE" });
    expect(await S.verTp("NOHAYNAD", USUARIO)).toEqual({ estado: "NO_EXISTE" });
  });

  it("una cuenta sin vincular al curso del TP: NO_ES_DE_TU_CURSO", async () => {
    expect(await S.verTp("LUZLUZLU", 999)).toEqual({ estado: "NO_ES_DE_TU_CURSO" });
  });

  it("un estudiante dado de baja no ve el TP", async () => {
    d("docenteEstudiante").find((e) => e.id === "e-yo")!.bajaAt = new Date("2026-06-01");
    expect(await S.verTp("LUZLUZLU", USUARIO)).toEqual({ estado: "NO_ES_DE_TU_CURSO" });
  });

  it("muestra el TP con consignas en orden y sin la respuesta esperada", async () => {
    const v = await S.verTp("LUZLUZLU", USUARIO);
    if (v.estado !== "OK") throw new Error(v.estado);
    expect(v.tp).toEqual({
      codigo: "LUZLUZLU",
      tipo: "ESCRITO",
      titulo: "TP Luz",
      consignaGeneral: "Sacá fotos",
      entregaHasta: "2026-12-10",
      cerrado: false,
      curso: "Curso cur-1",
      docente: "Prof. Belén",
      consignas: [
        { texto: "Luz dura", peso: 60 },
        { texto: "Luz suave", peso: 40 },
      ],
    });
    expect(v.entrega).toBeNull();
    expect(v.correccion).toBeNull();
    const texto = JSON.stringify(v);
    for (const prohibido of ["sombras marcadas", "difusor", "40111222", "secreto"]) expect(texto).not.toContain(prohibido);
  });

  it("muestra la entrega propia con fotos firmadas en orden, no la de un compañero", async () => {
    entregaConFotos("BORRADOR", 2);
    d("docenteEntregaArchivo").reverse();
    d("docenteEntrega").push({ id: "en-compa", tpId: "tp-1", estudianteId: "e-compa", estado: "ENTREGADA", entregadaAt: new Date(), tarde: false, reentregaHabilitada: false });
    const v = await S.verTp("LUZLUZLU", USUARIO);
    if (v.estado !== "OK") throw new Error(v.estado);
    expect(v.entrega?.id).toBe("en-yo");
    expect(v.entrega?.fotos).toEqual([
      { id: "f1", orden: 1, url: "https://firmada.test/ver/registro-docente/tp/tp-1/en-yo/f1.jpg", epigrafe: null, datosToma: null, datosTomaAlumno: null },
      { id: "f2", orden: 2, url: "https://firmada.test/ver/registro-docente/tp/tp-1/en-yo/f2.jpg", epigrafe: null, datosToma: null, datosTomaAlumno: null },
    ]);
  });

  it("con una corrección guardada pero sin aprobar no devuelve nota", async () => {
    entregaConFotos("ENTREGADA", 1);
    d("docenteCorreccion").push({ id: "co", entregaId: "en-yo", puntajes: { c1: { puntaje: 8, comentario: "bien" } }, notaSugerida: new B.Decimal(8), notaFinal: null, devolucion: "Muy bien", aprobadaAt: null });
    const v = await S.verTp("LUZLUZLU", USUARIO);
    if (v.estado !== "OK") throw new Error(v.estado);
    expect(v.correccion).toBeNull();
    expect(JSON.stringify(v)).not.toContain("Muy bien");
  });

  it("con reentrega habilitada (vuelve a BORRADOR) tampoco muestra la corrección vieja", async () => {
    entregaConFotos("BORRADOR", 1, { reentregaHabilitada: true });
    d("docenteCorreccion").push({ id: "co", entregaId: "en-yo", puntajes: {}, notaSugerida: new B.Decimal(8), notaFinal: null, devolucion: "x", aprobadaAt: new Date() });
    const v = await S.verTp("LUZLUZLU", USUARIO);
    if (v.estado !== "OK") throw new Error(v.estado);
    expect(v.correccion).toBeNull();
    expect(v.entrega?.reentregaHabilitada).toBe(true);
  });

  it("sin aprobar no devuelve nota ni corrección aunque la planilla ya tenga una", async () => {
    entregaConFotos("ENTREGADA", 1);
    d("docenteCorreccion").push({ id: "co", entregaId: "en-yo", puntajes: { c1: { puntaje: 8, comentario: "bien" } }, notaSugerida: new B.Decimal(8), notaFinal: null, devolucion: "Muy bien", aprobadaAt: null });
    d("docenteNota").push({ id: "n", evaluacionId: "ev-1", estudianteId: "e-yo", valor: new B.Decimal(8) });
    const v = await S.verTp("LUZLUZLU", USUARIO);
    if (v.estado !== "OK") throw new Error(v.estado);
    expect(v.correccion).toBeNull();
    expect(JSON.stringify(v)).not.toContain("Muy bien");
  });

  it("con una propuesta de la corrección automática sin aprobar no devuelve nota, comentarios ni devolución", async () => {
    entregaConFotos("ENTREGADA", 1);
    (B.datos.docenteCorreccionIa ??= []).push({
      id: "ia",
      entregaId: "en-yo",
      estado: "PROPUESTA",
      notaIa: new B.Decimal(9),
      propuesta: { consignas: [{ consignaId: "c1", puntaje: 9, comentario: "Comentario de la propuesta" }], devolucion: "Devolución de la propuesta" },
    });
    const v = await S.verTp("LUZLUZLU", USUARIO);
    if (v.estado !== "OK") throw new Error(v.estado);
    expect(v.correccion).toBeNull();
    const texto = JSON.stringify(v);
    expect(texto).not.toContain("de la propuesta");
    expect(texto).not.toContain("notaIa");
  });

  it("APROBADA pero con la corrección sin aprobadaAt: tampoco devuelve nota ni corrección", async () => {
    entregaConFotos("APROBADA", 1);
    d("docenteCorreccion").push({ id: "co", entregaId: "en-yo", puntajes: { c1: { puntaje: 8, comentario: "bien" } }, notaSugerida: new B.Decimal(8), notaFinal: null, devolucion: "Muy bien", aprobadaAt: null });
    d("docenteNota").push({ id: "n", evaluacionId: "ev-1", estudianteId: "e-yo", valor: new B.Decimal(8) });
    const v = await S.verTp("LUZLUZLU", USUARIO);
    if (v.estado !== "OK") throw new Error(v.estado);
    expect(v.correccion).toBeNull();
    expect(JSON.stringify(v)).not.toContain("Muy bien");
    const t = (await S.tpsDeLaCuenta(USUARIO))[0]!.tps.find((x) => x.codigo === "LUZLUZLU")!;
    expect(t.nota).toBeNull();
  });

  it("aprobada: nota de la planilla, devolución y puntaje por consigna", async () => {
    entregaConFotos("APROBADA", 1);
    d("docenteNota").push({ id: "n", evaluacionId: "ev-1", estudianteId: "e-yo", valor: new B.Decimal(7.8) });
    d("docenteCorreccion").push({
      id: "co",
      entregaId: "en-yo",
      puntajes: { c1: { puntaje: 9, comentario: "Bien las sombras" }, c2: { puntaje: 6, comentario: null } },
      notaSugerida: new B.Decimal(7.8),
      notaFinal: null,
      devolucion: "Buen trabajo",
      aprobadaAt: new Date(),
    });
    const v = await S.verTp("LUZLUZLU", USUARIO);
    if (v.estado !== "OK") throw new Error(v.estado);
    expect(v.correccion).toEqual({
      notaFinal: 7.8,
      devolucion: "Buen trabajo",
      porConsigna: [
        { texto: "Luz dura", puntaje: 9, comentario: "Bien las sombras" },
        { texto: "Luz suave", puntaje: 6, comentario: null },
      ],
    });
    // La docente la cambió en la planilla después de aprobar: manda la planilla.
    d("docenteNota")[0]!.valor = new B.Decimal(9);
    const v2 = await S.verTp("LUZLUZLU", USUARIO);
    if (v2.estado !== "OK") throw new Error(v2.estado);
    expect(v2.correccion?.notaFinal).toBe(9);
    expect(v2.correccion?.porConsigna[0]).toEqual({ texto: "Luz dura", puntaje: 9, comentario: "Bien las sombras" });
  });
});

describe("pedirSubidaFoto", () => {
  it("una cuenta que no es del curso no puede subir y no se escribe nada", async () => {
    const r = await S.pedirSubidaFoto("LUZLUZLU", 999, "image/jpeg", 500);
    expect(r.ok).toBe(false);
    expect(B.escrituras).toEqual([]);
  });

  it("un TP sin publicar no deja subir", async () => {
    expect((await S.pedirSubidaFoto("BORRADOR", USUARIO, "image/jpeg", 500)).ok).toBe(false);
    expect(B.escrituras).toEqual([]);
  });

  it("crea la entrega en BORRADOR y devuelve una clave de SU entrega y el enlace firmado", async () => {
    const r = await S.pedirSubidaFoto("LUZLUZLU", USUARIO, "image/png", 500);
    if (!r.ok) throw new Error(r.error);
    const entrega = d("docenteEntrega").find((e) => e.estudianteId === "e-yo")!;
    expect(entrega).toMatchObject({ tpId: "tp-1", estado: "BORRADOR" });
    expect(r.clave).toMatch(new RegExp(`^registro-docente/tp/tp-1/${entrega.id}/[^/]+\\.png$`));
    expect(r.url).toBe(`https://firmada.test/subir/${r.clave}`);
    expect(almacen.urlSubidaFoto).toHaveBeenCalledWith(r.clave, "image/png", 500);
  });

  it("rechaza tipos y tamaños no permitidos", async () => {
    expect((await S.pedirSubidaFoto("LUZLUZLU", USUARIO, "application/pdf", 500)).ok).toBe(false);
    expect((await S.pedirSubidaFoto("LUZLUZLU", USUARIO, "image/jpeg", 9 * MB)).ok).toBe(false);
    expect((await S.pedirSubidaFoto("LUZLUZLU", USUARIO, "image/jpeg", 0)).ok).toBe(false);
    expect(B.escrituras).toEqual([]);
  });

  it("con una entrega APROBADA no deja subir", async () => {
    entregaConFotos("APROBADA", 1);
    const r = await S.pedirSubidaFoto("LUZLUZLU", USUARIO, "image/jpeg", 500);
    expect(r).toMatchObject({ ok: false });
    expect(B.escrituras).toEqual([]);
  });

  it("con la reentrega habilitada sí deja subir", async () => {
    entregaConFotos("BORRADOR", 1, { reentregaHabilitada: true });
    expect((await S.pedirSubidaFoto("LUZLUZLU", USUARIO, "image/jpeg", 500)).ok).toBe(true);
  });

  it("un TP cerrado se ve pero no deja subir", async () => {
    const v = await S.verTp("CERRADOO", USUARIO);
    expect(v.estado === "OK" && v.tp.cerrado).toBe(true);
    expect((await S.pedirSubidaFoto("CERRADOO", USUARIO, "image/jpeg", 500)).ok).toBe(false);
    expect(B.escrituras).toEqual([]);
  });

  it("con 12 fotos no deja pedir otra", async () => {
    entregaConFotos("BORRADOR", 12);
    expect((await S.pedirSubidaFoto("LUZLUZLU", USUARIO, "image/jpeg", 500)).ok).toBe(false);
  });
});

describe("confirmarFoto", () => {
  it("guarda la foto con el tamaño real medido y orden al final", async () => {
    entregaConFotos("BORRADOR", 1);
    const clave = await subir(700);
    expect(await S.confirmarFoto("LUZLUZLU", USUARIO, clave)).toEqual({ ok: true });
    const fila = d("docenteEntregaArchivo").find((a) => a.clave === clave)!;
    expect(fila).toMatchObject({ entregaId: "en-yo", orden: 2, tipo: "image/jpeg", tamano: 700 });
  });

  it("una clave de otra entrega se rechaza y no se escribe nada", async () => {
    entregaConFotos("BORRADOR", 0);
    d("docenteEntrega").push({ id: "en-compa", tpId: "tp-1", estudianteId: "e-compa", estado: "BORRADOR", entregadaAt: null, tarde: false, reentregaHabilitada: false });
    const ajena = "registro-docente/tp/tp-1/en-compa/x.jpg";
    B.bucket.set(ajena, 100);
    const r = await S.confirmarFoto("LUZLUZLU", USUARIO, ajena);
    expect(r).toMatchObject({ ok: false });
    expect(B.escrituras).toEqual([]);
    expect(almacen.borrarFoto).not.toHaveBeenCalled();
  });

  it("si la foto no llegó al almacén, error y no escribe", async () => {
    entregaConFotos("BORRADOR", 0);
    const r = await S.confirmarFoto("LUZLUZLU", USUARIO, "registro-docente/tp/tp-1/en-yo/nada.jpg");
    expect(r).toMatchObject({ ok: false });
    expect(B.escrituras).toEqual([]);
  });

  it("si pesa más de lo permitido, la borra y devuelve error", async () => {
    entregaConFotos("BORRADOR", 0);
    const clave = "registro-docente/tp/tp-1/en-yo/grande.jpg";
    B.bucket.set(clave, 9 * MB);
    expect(await S.confirmarFoto("LUZLUZLU", USUARIO, clave)).toMatchObject({ ok: false });
    expect(almacen.borrarFoto).toHaveBeenCalledWith(clave);
    expect(d("docenteEntregaArchivo")).toEqual([]);
  });

  it("en una entrega ENTREGADA, agregar una foto la vuelve a BORRADOR", async () => {
    entregaConFotos("ENTREGADA", 1, { entregadaAt: new Date() });
    const clave = await subir();
    expect((await S.confirmarFoto("LUZLUZLU", USUARIO, clave)).ok).toBe(true);
    expect(d("docenteEntrega")[0]!.estado).toBe("BORRADOR");
  });

  it("confirmar dos veces la misma foto no la duplica", async () => {
    entregaConFotos("BORRADOR", 0);
    const clave = await subir();
    await S.confirmarFoto("LUZLUZLU", USUARIO, clave);
    expect((await S.confirmarFoto("LUZLUZLU", USUARIO, clave)).ok).toBe(true);
    expect(d("docenteEntregaArchivo")).toHaveLength(1);
  });

  it("si la docente la aprueba entre la lectura y la escritura, no guarda la foto ni toca la entrega", async () => {
    entregaConFotos("ENTREGADA", 1);
    const clave = "registro-docente/tp/tp-1/en-yo/nueva.jpg";
    B.bucket.set(clave, 100);
    enElMedio("docenteEntregaArchivo", "findFirst", aprobarYa());
    expect(await S.confirmarFoto("LUZLUZLU", USUARIO, clave)).toEqual({ ok: false, error: expect.stringContaining("ya está corregido") });
    expect(d("docenteEntrega")[0]!.estado).toBe("APROBADA");
    expect(d("docenteEntregaArchivo").map((a) => a.id)).toEqual(["f1"]);
    expect(almacen.borrarFoto).toHaveBeenCalledWith(clave);
  });

  it("si otra confirmación de la misma foto ganó la carrera (clave única), devuelve ok", async () => {
    entregaConFotos("BORRADOR", 0);
    const clave = await subir();
    const crear = vi.spyOn(B.prisma.docenteEntregaArchivo, "create").mockRejectedValueOnce(Object.assign(new Error("Unique constraint"), { code: "P2002" }));
    expect(await S.confirmarFoto("LUZLUZLU", USUARIO, clave)).toEqual({ ok: true });
    crear.mockRestore();
  });

  it("con la entrega APROBADA no deja confirmar", async () => {
    entregaConFotos("APROBADA", 0);
    const clave = "registro-docente/tp/tp-1/en-yo/n.jpg";
    B.bucket.set(clave, 100);
    expect(await S.confirmarFoto("LUZLUZLU", USUARIO, clave)).toMatchObject({ ok: false });
    expect(B.escrituras).toEqual([]);
  });
});

describe("confirmarFoto en un TP de fotografía", () => {
  const ponerFotografia = () => {
    d("docenteTp").find((t) => t.id === "tp-1")!.tipo = "FOTOGRAFIA";
  };

  it("limpia SIEMPRE el archivo, lo reemplaza y guarda los datos de toma y el tamaño nuevo", async () => {
    ponerFotografia();
    entregaConFotos("BORRADOR", 0);
    const clave = await subir(700);
    expect(await S.confirmarFoto("LUZLUZLU", USUARIO, clave)).toEqual({ ok: true });
    expect(almacen.leerObjeto).toHaveBeenCalledWith(clave);
    expect(limpia.limpiarFoto).toHaveBeenCalledWith(expect.any(Uint8Array), "image/jpeg");
    // La versión limpia va a una clave NUEVA y la subida original se borra.
    expect(almacen.guardarFotoLimpia).toHaveBeenCalledWith(expect.not.stringMatching(clave), "image/jpeg", expect.any(Uint8Array));
    expect(almacen.borrarFoto).toHaveBeenCalledWith(clave);
    expect(B.bucket.has(clave)).toBe(false);
    const filas = d("docenteEntregaArchivo");
    expect(filas).toHaveLength(1);
    const fila = filas[0]!;
    expect(fila.clave).not.toBe(clave);
    expect(fila.clave).toMatch(/^registro-docente\/tp\/tp-1\/en-yo\/.+\.jpg$/);
    expect(B.bucket.has(fila.clave as string)).toBe(true);
    expect(fila).toMatchObject({ tamano: 40, datosToma: { camara: "Nikon D850", iso: 400 } });
    // Reintentar con la clave original ya no encuentra el objeto: «no llegó», sin fila nueva.
    expect(await S.confirmarFoto("LUZLUZLU", USUARIO, clave)).toMatchObject({ ok: false });
    expect(d("docenteEntregaArchivo")).toHaveLength(1);
  });

  it("si la limpieza falla, borra la foto y devuelve el error, sin guardar nada", async () => {
    ponerFotografia();
    entregaConFotos("BORRADOR", 0);
    const clave = await subir(700);
    vi.mocked(limpia.limpiarFoto).mockRejectedValueOnce(new Error("sharp"));
    const r = await S.confirmarFoto("LUZLUZLU", USUARIO, clave);
    expect(r).toEqual({ ok: false, error: "No pudimos leer esa foto. Probá exportarla de nuevo a JPG." });
    expect(almacen.borrarFoto).toHaveBeenCalledWith(clave);
    expect(almacen.guardarFotoLimpia).not.toHaveBeenCalled();
    expect(d("docenteEntregaArchivo")).toEqual([]);
  });

  it("dos confirmaciones a la vez no dejan una fila duplicada", async () => {
    ponerFotografia();
    entregaConFotos("BORRADOR", 0);
    const clave = await subir(700);
    const [x, y] = await Promise.all([S.confirmarFoto("LUZLUZLU", USUARIO, clave), S.confirmarFoto("LUZLUZLU", USUARIO, clave)]);
    expect([x.ok, y.ok].filter(Boolean).length).toBeGreaterThanOrEqual(1);
    expect(d("docenteEntregaArchivo")).toHaveLength(1);
  });

  it("un TP escrito no lee el objeto ni lo reemplaza, y no guarda datos de toma", async () => {
    entregaConFotos("BORRADOR", 0);
    const clave = await subir(700);
    expect(await S.confirmarFoto("LUZLUZLU", USUARIO, clave)).toEqual({ ok: true });
    expect(almacen.leerObjeto).not.toHaveBeenCalled();
    expect(almacen.guardarFotoLimpia).not.toHaveBeenCalled();
    expect(limpia.limpiarFoto).not.toHaveBeenCalled();
    const fila = d("docenteEntregaArchivo").find((a) => a.clave === clave)!;
    expect(fila.tamano).toBe(700);
    expect(fila.datosToma ?? null).toBeNull();
  });

  it("pedirSubidaFoto firma el PUT bajo el prefijo de subidas (con vencimiento en R2)", async () => {
    ponerFotografia();
    const r = await S.pedirSubidaFoto("LUZLUZLU", USUARIO, "image/jpeg", 500);
    if (!r.ok) throw new Error(r.error);
    const entrega = d("docenteEntrega").find((e) => e.estudianteId === "e-yo")!;
    expect(r.clave.startsWith("registro-docente/tp-subidas/")).toBe(true);
    expect(r.clave).toMatch(new RegExp(`^registro-docente/tp-subidas/tp-1/${entrega.id}/[^/]+\\.jpg$`));
    expect(almacen.urlSubidaFoto).toHaveBeenCalledWith(r.clave, "image/jpeg", 500);
  });

  it("la versión limpia NO queda bajo el prefijo de subidas, y la subida se borra", async () => {
    ponerFotografia();
    entregaConFotos("BORRADOR", 0);
    const clave = await subir(700);
    expect(await S.confirmarFoto("LUZLUZLU", USUARIO, clave)).toEqual({ ok: true });
    const fila = d("docenteEntregaArchivo")[0]!;
    expect((fila.clave as string).startsWith("registro-docente/tp-subidas/")).toBe(false);
    expect(fila.clave).toMatch(/^registro-docente\/tp\/tp-1\/en-yo\/l-[0-9a-f]{32}\.jpg$/);
    expect(almacen.borrarFoto).toHaveBeenCalledWith(clave);
  });

  it("confirmarFoto rechaza una clave fuera del prefijo de subidas, aunque sea de SU entrega", async () => {
    ponerFotografia();
    entregaConFotos("BORRADOR", 0);
    const normal = "registro-docente/tp/tp-1/en-yo/a-mano.jpg";
    B.bucket.set(normal, 100);
    B.escrituras.length = 0;
    expect(await S.confirmarFoto("LUZLUZLU", USUARIO, normal)).toEqual({ ok: false, error: "Esa foto no es de tu entrega." });
    expect(B.escrituras).toEqual([]);
    expect(almacen.leerObjeto).not.toHaveBeenCalled();
    expect(almacen.borrarFoto).not.toHaveBeenCalled();
  });

  it("confirmarFoto rechaza una subida de otra entrega", async () => {
    ponerFotografia();
    entregaConFotos("BORRADOR", 0);
    d("docenteEntrega").push({ id: "en-compa", tpId: "tp-1", estudianteId: "e-compa", estado: "BORRADOR", entregadaAt: null, tarde: false, reentregaHabilitada: false });
    const ajena = "registro-docente/tp-subidas/tp-1/en-compa/x.jpg";
    B.bucket.set(ajena, 100);
    B.escrituras.length = 0;
    expect(await S.confirmarFoto("LUZLUZLU", USUARIO, ajena)).toMatchObject({ ok: false });
    expect(B.escrituras).toEqual([]);
  });

  it("un TP escrito sigue firmando y confirmando con la clave de siempre", async () => {
    entregaConFotos("BORRADOR", 0);
    const clave = await subir(700);
    expect(clave).toMatch(/^registro-docente\/tp\/tp-1\/en-yo\/[^/]+\.jpg$/);
    expect(await S.confirmarFoto("LUZLUZLU", USUARIO, clave)).toEqual({ ok: true });
    expect(d("docenteEntregaArchivo")[0]!.clave).toBe(clave);
    // Y una subida del prefijo de fotografía no le sirve.
    const subida = "registro-docente/tp-subidas/tp-1/en-yo/x.jpg";
    B.bucket.set(subida, 100);
    expect(await S.confirmarFoto("LUZLUZLU", USUARIO, subida)).toMatchObject({ ok: false });
  });

  it("verTp muestra tipo, epígrafe y datos de toma de cada foto", async () => {
    ponerFotografia();
    entregaConFotos("BORRADOR", 1);
    Object.assign(d("docenteEntregaArchivo")[0]!, { epigrafe: "Mi foto", datosToma: { iso: 100 }, datosTomaAlumno: { tiempo: "1/60" } });
    const v = await S.verTp("LUZLUZLU", USUARIO);
    if (v.estado !== "OK") throw new Error(v.estado);
    expect(v.tp.tipo).toBe("FOTOGRAFIA");
    expect(v.entrega?.fotos[0]).toMatchObject({ epigrafe: "Mi foto", datosToma: { iso: 100 }, datosTomaAlumno: { tiempo: "1/60" } });
  });
});

describe("verTp lee los datos de toma guardados con el lector, no con un cast", () => {
  it("deja afuera claves que no son datos de toma (GPS, serie) y tipos equivocados", async () => {
    d("docenteTp").find((t) => t.id === "tp-1")!.tipo = "FOTOGRAFIA";
    entregaConFotos("BORRADOR", 2);
    Object.assign(d("docenteEntregaArchivo")[0]!, {
      datosToma: { iso: 100, tiempo: "1/60 s", latitud: "-32,9", BodySerialNumber: "123", camara: 7 },
      datosTomaAlumno: { tiempo: "1/60", otro: "x" },
    });
    Object.assign(d("docenteEntregaArchivo")[1]!, { datosToma: "no es un objeto", datosTomaAlumno: [1, 2] });
    const v = await S.verTp("LUZLUZLU", USUARIO);
    if (v.estado !== "OK") throw new Error(v.estado);
    expect(v.entrega?.fotos[0]!.datosToma).toEqual({ iso: 100, tiempo: "1/60 s" });
    expect(v.entrega?.fotos[0]!.datosTomaAlumno).toEqual({ tiempo: "1/60" });
    expect(v.entrega?.fotos[1]!.datosToma).toBeNull();
    expect(v.entrega?.fotos[1]!.datosTomaAlumno).toBeNull();
  });
});

describe("guardarDatosFoto", () => {
  beforeEach(() => {
    d("docenteTp").find((t) => t.id === "tp-1")!.tipo = "FOTOGRAFIA";
  });

  it("en un TP escrito devuelve un error claro y no escribe", async () => {
    d("docenteTp").find((t) => t.id === "tp-1")!.tipo = "ESCRITO";
    entregaConFotos("BORRADOR", 1);
    B.escrituras.length = 0;
    const r = await S.guardarDatosFoto("LUZLUZLU", USUARIO, "f1", { epigrafe: "hola", datosTomaAlumno: { tiempo: "1/60" } });
    expect(r).toEqual({ ok: false, error: "Este trabajo práctico no es de fotografía: sus fotos no llevan epígrafe ni datos de toma." });
    expect(B.escrituras).toEqual([]);
  });

  it("un epígrafe larguísimo se recorta sin fallar", async () => {
    entregaConFotos("BORRADOR", 1);
    const r = await S.guardarDatosFoto("LUZLUZLU", USUARIO, "f1", { epigrafe: `  ${"y".repeat(100_000)}`, datosTomaAlumno: null });
    expect(r).toEqual({ ok: true });
    expect(d("docenteEntregaArchivo")[0]!.epigrafe).toBe("y".repeat(200));
  });

  it("recorta el epígrafe a 200 y guarda los datos del alumno validados", async () => {
    entregaConFotos("BORRADOR", 1);
    const r = await S.guardarDatosFoto("LUZLUZLU", USUARIO, "f1", { epigrafe: "x".repeat(300), datosTomaAlumno: { tiempo: "1/60", iso: "x".repeat(50), otro: "no" } });
    expect(r).toEqual({ ok: true });
    const fila = d("docenteEntregaArchivo")[0]!;
    expect((fila.epigrafe as string).length).toBe(200);
    expect(fila.datosTomaAlumno).toEqual({ tiempo: "1/60", iso: "x".repeat(20) });
  });

  it("epígrafe vacío o null queda null", async () => {
    entregaConFotos("BORRADOR", 1);
    await S.guardarDatosFoto("LUZLUZLU", USUARIO, "f1", { epigrafe: "   ", datosTomaAlumno: null });
    expect(d("docenteEntregaArchivo")[0]!.epigrafe).toBeNull();
  });

  it("rechaza un archivo de otra entrega y no escribe", async () => {
    entregaConFotos("BORRADOR", 1);
    d("docenteEntrega").push({ id: "en-compa", tpId: "tp-1", estudianteId: "e-compa", estado: "BORRADOR", entregadaAt: null, tarde: false, reentregaHabilitada: false });
    d("docenteEntregaArchivo").push({ id: "ajena", entregaId: "en-compa", clave: "registro-docente/tp/tp-1/en-compa/x.jpg", orden: 1, tipo: "image/jpeg", tamano: 1 });
    B.escrituras.length = 0;
    const r = await S.guardarDatosFoto("LUZLUZLU", USUARIO, "ajena", { epigrafe: "hola", datosTomaAlumno: null });
    expect(r).toMatchObject({ ok: false });
    expect(B.escrituras).toEqual([]);
    expect(d("docenteEntregaArchivo").find((a) => a.id === "ajena")!.epigrafe ?? null).toBeNull();
  });

  it("en una entrega enviada no la devuelve a borrador y pide volver a corregirla", async () => {
    entregaConFotos("ENTREGADA", 1);
    const en = d("docenteEntrega").find((e) => e.id === "en-yo")!;
    en.updatedAt = new Date("2026-01-01T00:00:00Z");
    const r = await S.guardarDatosFoto("LUZLUZLU", USUARIO, "f1", { epigrafe: "Bici a 1/1000", datosTomaAlumno: null });
    expect(r).toEqual({ ok: true, entregaIdACorregir: "en-yo" });
    expect(en.estado).toBe("ENTREGADA");
    // Se mueve la marca de modificación: la docente no aprueba la versión que tenía abierta.
    expect((en.updatedAt as Date).getTime()).toBeGreaterThan(new Date("2026-01-01T00:00:00Z").getTime());
    expect(d("docenteEntregaArchivo")[0]!.epigrafe).toBe("Bici a 1/1000");
  });

  it("en borrador queda en borrador y no pide corregir", async () => {
    entregaConFotos("BORRADOR", 1);
    expect(await S.guardarDatosFoto("LUZLUZLU", USUARIO, "f1", { epigrafe: "hola", datosTomaAlumno: null })).toEqual({ ok: true });
    expect(d("docenteEntrega").find((e) => e.id === "en-yo")!.estado).toBe("BORRADOR");
  });

  it("en una entrega aprobada no deja cambiar", async () => {
    entregaConFotos("APROBADA", 1);
    expect(await S.guardarDatosFoto("LUZLUZLU", USUARIO, "f1", { epigrafe: "hola", datosTomaAlumno: null })).toMatchObject({ ok: false });
  });
});

describe("quitarFoto", () => {
  it("borra la fila y el archivo, y renumera el orden", async () => {
    entregaConFotos("BORRADOR", 3);
    expect(await S.quitarFoto("LUZLUZLU", USUARIO, "f2")).toEqual({ ok: true });
    expect(almacen.borrarFoto).toHaveBeenCalledWith("registro-docente/tp/tp-1/en-yo/f2.jpg");
    const quedan = d("docenteEntregaArchivo").map((a) => [a.id, a.orden]);
    expect(quedan).toEqual([["f1", 1], ["f3", 2]]);
  });

  it("una foto de otra entrega no se encuentra y no se borra", async () => {
    entregaConFotos("BORRADOR", 1);
    d("docenteEntregaArchivo").push({ id: "ajena", entregaId: "en-compa", clave: "registro-docente/tp/tp-1/en-compa/a.jpg", orden: 1, tipo: "image/jpeg", tamano: 1 });
    expect(await S.quitarFoto("LUZLUZLU", USUARIO, "ajena")).toMatchObject({ ok: false });
    expect(B.escrituras).toEqual([]);
    expect(almacen.borrarFoto).not.toHaveBeenCalled();
  });

  it("en una entrega ENTREGADA, quitar una foto la vuelve a BORRADOR", async () => {
    entregaConFotos("ENTREGADA", 2);
    await S.quitarFoto("LUZLUZLU", USUARIO, "f1");
    expect(d("docenteEntrega")[0]!.estado).toBe("BORRADOR");
  });

  it("si la docente la aprueba entre la lectura y la escritura, no quita nada", async () => {
    entregaConFotos("ENTREGADA", 2);
    enElMedio("docenteEntregaArchivo", "findFirst", aprobarYa());
    expect(await S.quitarFoto("LUZLUZLU", USUARIO, "f1")).toMatchObject({ ok: false });
    expect(d("docenteEntrega")[0]!.estado).toBe("APROBADA");
    expect(d("docenteEntregaArchivo").map((a) => a.id)).toEqual(["f1", "f2"]);
    expect(almacen.borrarFoto).not.toHaveBeenCalled();
  });
});

describe("ordenarFotos", () => {
  it("guarda el orden nuevo", async () => {
    entregaConFotos("BORRADOR", 3);
    expect(await S.ordenarFotos("LUZLUZLU", USUARIO, ["f3", "f1", "f2"])).toEqual({ ok: true });
    const orden = Object.fromEntries(d("docenteEntregaArchivo").map((a) => [a.id, a.orden]));
    expect(orden).toEqual({ f3: 1, f1: 2, f2: 3 });
  });

  it("exige exactamente las fotos de la entrega", async () => {
    entregaConFotos("BORRADOR", 3);
    expect((await S.ordenarFotos("LUZLUZLU", USUARIO, ["f1", "f2"])).ok).toBe(false);
    expect((await S.ordenarFotos("LUZLUZLU", USUARIO, ["f1", "f2", "f2"])).ok).toBe(false);
    expect((await S.ordenarFotos("LUZLUZLU", USUARIO, ["f1", "f2", "otra"])).ok).toBe(false);
    expect(B.escrituras).toEqual([]);
  });

  it("en una entrega ENTREGADA, reordenar la vuelve a BORRADOR", async () => {
    entregaConFotos("ENTREGADA", 2);
    await S.ordenarFotos("LUZLUZLU", USUARIO, ["f2", "f1"]);
    expect(d("docenteEntrega")[0]!.estado).toBe("BORRADOR");
  });

  it("si la docente la aprueba entre la lectura y la escritura, devuelve error y la deja aprobada", async () => {
    entregaConFotos("ENTREGADA", 2);
    enElMedio("docenteEntregaArchivo", "findMany", aprobarYa());
    expect(await S.ordenarFotos("LUZLUZLU", USUARIO, ["f2", "f1"])).toMatchObject({ ok: false });
    expect(d("docenteEntrega")[0]!.estado).toBe("APROBADA");
  });
});

describe("entregar", () => {
  it("sin fotos devuelve error", async () => {
    expect(await S.entregar("LUZLUZLU", USUARIO)).toMatchObject({ ok: false });
    entregaConFotos("BORRADOR", 0);
    expect(await S.entregar("LUZLUZLU", USUARIO)).toMatchObject({ ok: false });
    expect(B.escrituras).toEqual([]);
  });

  it("pone ENTREGADA con fecha, tarde según la fecha límite y apaga la reentrega", async () => {
    entregaConFotos("BORRADOR", 1, { reentregaHabilitada: true });
    expect(await S.entregar("LUZLUZLU", USUARIO)).toEqual({ ok: true, entregaId: "en-yo", recienEntregada: true });
    const e = d("docenteEntrega")[0]!;
    expect(e.estado).toBe("ENTREGADA");
    expect(e.entregadaAt).toBeInstanceOf(Date);
    // tp-1 venció el 10/12/2026 y hoy es después.
    expect(e.tarde).toBe(new Date() > new Date("2026-12-11T02:59:59.999Z"));
    expect(e.reentregaHabilitada).toBe(false);
  });

  it("un TP cerrado no deja entregar", async () => {
    d("docenteEntrega").push({ id: "en-c", tpId: "tp-3", estudianteId: "e-yo", estado: "BORRADOR", entregadaAt: null, tarde: false, reentregaHabilitada: false });
    d("docenteEntregaArchivo").push({ id: "fc", entregaId: "en-c", clave: "registro-docente/tp/tp-3/en-c/fc.jpg", orden: 1, tipo: "image/jpeg", tamano: 1 });
    expect(await S.entregar("CERRADOO", USUARIO)).toMatchObject({ ok: false });
    expect(B.escrituras).toEqual([]);
  });

  it("si la docente la aprueba entre la lectura y la escritura, no la pisa", async () => {
    entregaConFotos("BORRADOR", 1);
    enElMedio("docenteEntregaArchivo", "count", aprobarYa());
    expect(await S.entregar("LUZLUZLU", USUARIO)).toMatchObject({ ok: false });
    expect(d("docenteEntrega")[0]).toMatchObject({ estado: "APROBADA", entregadaAt: null });
  });

  it("dos «Entregar» a la vez: el segundo también devuelve ok", async () => {
    entregaConFotos("BORRADOR", 1);
    enElMedio("docenteEntregaArchivo", "count", () => {
      d("docenteEntrega")[0]!.estado = "ENTREGADA";
    });
    // La otra pulsación es la que la entregó (y la manda a corregir).
    expect(await S.entregar("LUZLUZLU", USUARIO)).toEqual({ ok: true, entregaId: "en-yo", recienEntregada: false });
  });

  it("el segundo toque de «Entregar» devuelve recienEntregada: false", async () => {
    entregaConFotos("BORRADOR", 1);
    expect(await S.entregar("LUZLUZLU", USUARIO)).toMatchObject({ ok: true, recienEntregada: true });
    expect(await S.entregar("LUZLUZLU", USUARIO)).toEqual({ ok: true, entregaId: "en-yo", recienEntregada: false });
  });

  it("una entrega APROBADA no se vuelve a entregar", async () => {
    entregaConFotos("APROBADA", 1);
    expect(await S.entregar("LUZLUZLU", USUARIO)).toMatchObject({ ok: false });
    expect(B.escrituras).toEqual([]);
  });
});

describe("tpsDeLaCuenta", () => {
  it("agrupa por curso, sólo TP publicados, con el estado para el estudiante", async () => {
    entregaConFotos("BORRADOR", 1);
    const r = await S.tpsDeLaCuenta(USUARIO);
    expect(r.map((g) => [g.estudianteId, g.cursoId])).toEqual([["e-yo", "cur-1"], ["e-yo-2", "cur-2"]]);
    const cur1 = r[0]!.tps;
    expect(cur1.map((t) => t.codigo).sort()).toEqual(["CERRADOO", "LUZLUZLU"]);
    expect(cur1.find((t) => t.codigo === "LUZLUZLU")).toEqual({ codigo: "LUZLUZLU", titulo: "TP Luz", entregaHasta: "2026-12-10", estadoParaEstudiante: "BORRADOR", nota: null });
    expect(cur1.find((t) => t.codigo === "CERRADOO")!.estadoParaEstudiante).toBe("CERRADO_SIN_ENTREGA");
    expect(r[1]!.tps).toEqual([{ codigo: "COLORCOL", titulo: "TP Color", entregaHasta: null, estadoParaEstudiante: "PENDIENTE", nota: null }]);
  });

  it("entrega sin fotos es PENDIENTE; ENTREGADA es ENTREGADO", async () => {
    entregaConFotos("BORRADOR", 0);
    expect((await S.tpsDeLaCuenta(USUARIO))[0]!.tps.find((t) => t.codigo === "LUZLUZLU")!.estadoParaEstudiante).toBe("PENDIENTE");
    d("docenteEntrega")[0]!.estado = "ENTREGADA";
    expect((await S.tpsDeLaCuenta(USUARIO))[0]!.tps.find((t) => t.codigo === "LUZLUZLU")!.estadoParaEstudiante).toBe("ENTREGADO");
  });

  it("APROBADA es CORREGIDO con la nota de la planilla; sin aprobar no hay nota", async () => {
    entregaConFotos("APROBADA", 1);
    d("docenteCorreccion").push({ id: "co", entregaId: "en-yo", puntajes: {}, notaSugerida: new B.Decimal(7), notaFinal: new B.Decimal(8), devolucion: null, aprobadaAt: new Date() });
    // La docente la cambió en la planilla después de aprobar.
    d("docenteNota").push({ id: "n", evaluacionId: "ev-1", estudianteId: "e-yo", valor: new B.Decimal(6) });
    const t = (await S.tpsDeLaCuenta(USUARIO))[0]!.tps.find((x) => x.codigo === "LUZLUZLU")!;
    expect(t).toMatchObject({ estadoParaEstudiante: "CORREGIDO", nota: 6 });
    d("docenteEntrega")[0]!.estado = "ENTREGADA";
    const t2 = (await S.tpsDeLaCuenta(USUARIO))[0]!.tps.find((x) => x.codigo === "LUZLUZLU")!;
    expect(t2).toMatchObject({ estadoParaEstudiante: "ENTREGADO", nota: null });
  });

  it("una cuenta sin cursos no tiene TP", async () => {
    expect(await S.tpsDeLaCuenta(999)).toEqual([]);
  });
});

describe("privacidad: lo del estudiante no lee la corrección automática", () => {
  it("tp-estudiante.ts no menciona docenteCorreccionIa ni importa módulos tp-ia", async () => {
    const { readFileSync } = await import("node:fs");
    const fuente = readFileSync(new URL("./tp-estudiante.ts", import.meta.url), "utf8");
    expect(fuente).not.toMatch(/correccionIa/i);
    expect(fuente).not.toMatch(/from\s+["'][^"']*tp-ia/);
  });
});
