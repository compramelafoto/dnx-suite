import { beforeEach, describe, expect, it, vi } from "vitest";

type Fila = Record<string, unknown>;

/**
 * Base simulada en memoria. Entiende los filtros por relación «hacia arriba» (entrega → tp →
 * evaluación → curso) para que el filtro por espacio de trabajo se pruebe de verdad.
 */
const B = vi.hoisted(() => {
  const datos: Record<string, Fila[]> = {};
  const escrituras: string[] = [];
  let n = 0;
  // Como @updatedAt: cada escritura deja una marca nueva y distinta.
  let reloj = Date.UTC(2027, 0, 1);
  const marca = (data: Fila): Fila => ("updatedAt" in data ? data : { ...data, updatedAt: new Date(++reloj) });
  const RELACIONES: Record<string, Record<string, [string, string]>> = {
    docenteTp: { evaluacion: ["docenteEvaluacion", "evaluacionId"] },
    docenteEvaluacion: { curso: ["docenteCurso", "cursoId"] },
    docenteEntrega: { tp: ["docenteTp", "tpId"], estudiante: ["docenteEstudiante", "estudianteId"] },
    docenteCorreccion: { entrega: ["docenteEntrega", "entregaId"] },
    docenteCorreccionIa: { entrega: ["docenteEntrega", "entregaId"] },
  };
  /** Relaciones 1-a-1 «hacia el hijo» (sólo para include/select). */
  const INVERSAS: Record<string, Record<string, [string, string]>> = {
    docenteEntrega: { correccion: ["docenteCorreccion", "entregaId"], correccionIa: ["docenteCorreccionIa", "entregaId"] },
    docenteTp: { ia: ["docenteTpIa", "tpId"] },
  };
  /** Las tablas de la corrección automática: con `sinTablasIa`, tiran P2021 como la base sin migrar. */
  const TABLAS_IA = new Set(["docenteCorreccionIa", "docenteTpIa"]);
  const estado = { sinTablasIa: false };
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
      if (esObjeto(v)) return cumple(tabla, f, v); // clave compuesta: evaluacionId_estudianteId
      if (v instanceof Date) return f[k] instanceof Date && f[k].getTime() === v.getTime();
      return (f[k] ?? null) === (v ?? null);
    });
  // Copia, como la base de verdad: lo leído no cambia si la fila cambia después.
  const conInclude = (tabla: string, f: Fila, include?: Record<string, unknown>): Fila => {
    if (!include) return { ...f };
    const out = { ...f };
    for (const [k, v] of Object.entries(include)) {
      const inversa = INVERSAS[tabla]?.[k];
      if (inversa) {
        const h = (datos[inversa[0]] ?? []).find((x) => x[inversa[1]] === f.id);
        out[k] = h ? { ...h } : null;
        continue;
      }
      if (!RELACIONES[tabla]?.[k]) throw new Error(`include no simulado: ${tabla}.${k}`);
      const r = relacionado(tabla, f, k);
      const destino = RELACIONES[tabla]![k]![0];
      const sub = esObjeto(v) ? (esObjeto(v.include) ? v.include : esObjeto(v.select) ? relacionesDe(destino, v.select) : undefined) : undefined;
      out[k] = r && sub ? conInclude(destino, r, sub) : r;
    }
    return out;
  };
  const plano = (w: Record<string, unknown>): Fila =>
    Object.fromEntries(Object.entries(w).flatMap(([k, v]) => (esObjeto(v) ? Object.entries(v) : [[k, v]])));
  /** Con `select`, alcanza con traer las relaciones pedidas (los campos sobran). */
  const relacionesDe = (tabla: string, select?: Record<string, unknown>) =>
    select
      ? Object.fromEntries(Object.entries(select).filter(([k]) => RELACIONES[tabla]?.[k] || INVERSAS[tabla]?.[k]))
      : undefined;
  const tabla = (nombre: string) => {
    datos[nombre] ??= [];
    const t = () => {
      if (estado.sinTablasIa && TABLAS_IA.has(nombre)) throw Object.assign(new Error("La tabla no existe"), { code: "P2021" });
      return datos[nombre]!;
    };
    const anota = (op: string) => escrituras.push(`${nombre}.${op}`);
    return {
      findFirst: async (a: { where: Record<string, unknown>; include?: Record<string, unknown>; select?: Record<string, unknown>; orderBy?: Record<string, "asc" | "desc"> }) => {
        const [campo, sentido] = Object.entries(a.orderBy ?? {})[0] ?? [];
        const candidatas = t().filter((x) => cumple(nombre, x, a.where));
        if (campo) candidatas.sort((p, q) => ((p[campo] as Date).getTime() - (q[campo] as Date).getTime()) * (sentido === "desc" ? -1 : 1));
        const f = candidatas[0];
        return f ? conInclude(nombre, f, a.include ?? relacionesDe(nombre, a.select)) : null;
      },
      findUnique: async (a: { where: Record<string, unknown>; include?: Record<string, unknown>; select?: Record<string, unknown> }) => {
        const f = t().find((x) => cumple(nombre, x, a.where));
        return f ? conInclude(nombre, f, a.include ?? relacionesDe(nombre, a.select)) : null;
      },
      findMany: async (a: { where?: Record<string, unknown>; include?: Record<string, unknown>; select?: Record<string, unknown> } = {}) =>
        t().filter((x) => cumple(nombre, x, a.where)).map((x) => conInclude(nombre, x, a.include ?? relacionesDe(nombre, a.select))),
      count: async (a: { where?: Record<string, unknown> } = {}) => t().filter((x) => cumple(nombre, x, a.where)).length,
      create: async (a: { data: Fila }) => {
        anota("create");
        const f = marca({ id: `${nombre}-${++n}`, ...a.data });
        t().push(f);
        return f;
      },
      createMany: async (a: { data: Fila[] }) => {
        anota("createMany");
        for (const d of a.data) t().push({ id: `${nombre}-${++n}`, ...d });
        return { count: a.data.length };
      },
      update: async (a: { where: Record<string, unknown>; data: Fila }) => {
        anota("update");
        const h = t().find((x) => cumple(nombre, x, a.where));
        if (!h) throw new Error(`update sin fila: ${nombre} ${JSON.stringify(a.where)}`);
        Object.assign(h, marca(a.data));
        return h;
      },
      updateMany: async (a: { where: Record<string, unknown>; data: Fila }) => {
        anota("updateMany");
        const hits = t().filter((x) => cumple(nombre, x, a.where));
        for (const h of hits) Object.assign(h, marca(a.data));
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
        if (h) return Object.assign(h, marca(a.update));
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
    docenteNota: tabla("docenteNota"),
    docenteTp: tabla("docenteTp"),
    docenteTpConsigna: tabla("docenteTpConsigna"),
    docenteEntrega: tabla("docenteEntrega"),
    docenteEntregaArchivo: tabla("docenteEntregaArchivo"),
    docenteCorreccion: tabla("docenteCorreccion"),
    docenteCorreccionIa: tabla("docenteCorreccionIa"),
    docenteTpIa: tabla("docenteTpIa"),
    // Sin atomicidad real: alcanza para ver qué se escribe.
    $transaction: async <T,>(fn: (tx: unknown) => Promise<T>): Promise<T> => fn(prisma),
  };
  class Decimal {
    constructor(private v: number) {}
    toString() {
      return String(this.v);
    }
  }
  return {
    datos,
    escrituras,
    prisma,
    Decimal,
    estado,
    vaciar: () => {
      for (const k of Object.keys(datos)) datos[k] = [];
      escrituras.length = 0;
      estado.sinTablasIa = false;
    },
  };
});

vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: B.prisma, Prisma: { Decimal: B.Decimal } }));
vi.mock("./tp-almacen", () => ({ urlVistaFoto: vi.fn(async (clave: string) => `https://firmada.test/${clave}`) }));
vi.mock("./tp", async (orig) => {
  const real = await orig<typeof import("./tp")>();
  return { ...real, generarCodigoTp: vi.fn(real.generarCodigoTp) };
});
vi.mock("./servidor", async (orig) => {
  const real = await orig<typeof import("./servidor")>();
  const { resolverReglas } = await import("./reglas");
  return {
    ...real,
    // Curso con el modelo santa-fe (enteros, 1 a 10) sin pasar por la base.
    obtenerCurso: vi.fn(async (workspaceId: string, id: string) => {
      const c = B.datos.docenteCurso!.find((x) => x.id === id && x.workspaceId === workspaceId);
      if (!c) return null;
      const cadena = { modelo: "santa-fe-secundaria", escuela: {}, curso: c.reglas ?? {} };
      return { ...c, cadena, reglas: resolverReglas(cadena) };
    }),
  };
});

const { generarCodigoTp } = await import("./tp");
const Srv = await import("./servidor");
const S = await import("./tp-servidor");

/** La próxima vez que se lean las reglas del curso (entre la lectura y la escritura), corre `cambio`. */
function enElMedio(cambio: () => void) {
  const real = vi.mocked(Srv.obtenerCurso).getMockImplementation()!;
  vi.mocked(Srv.obtenerCurso).mockImplementationOnce(async (w, id) => {
    cambio();
    return real(w, id);
  });
}

const d = (nombre: string) => B.datos[nombre]!;
const num = (v: unknown) => (v === null || v === undefined ? null : Number(String(v)));

function sembrar() {
  B.vaciar();
  d("docenteCurso").push(
    { id: "cur-1", workspaceId: "ws-1", reglas: {} },
    { id: "cur-9", workspaceId: "ws-2", reglas: {} },
  );
  const est = (id: string, cursoId: string, workspaceId: string, apellido: string, nombre: string, extra: Fila = {}) =>
    d("docenteEstudiante").push({ id, workspaceId, cursoId, apellido, nombre, orden: 1, reglas: {}, bajaAt: null, ...extra });
  est("e-zeta", "cur-1", "ws-1", "Zárate", "Ana");
  est("e-alba", "cur-1", "ws-1", "Alba", "Bruno");
  est("e-alba2", "cur-1", "ws-1", "Alba", "Ana");
  est("e-baja", "cur-1", "ws-1", "Baja", "Carla", { bajaAt: new Date("2026-06-01") });
  est("e-ajeno", "cur-9", "ws-2", "Ajeno", "Otro");

  d("docenteEvaluacion").push(
    { id: "ev-1", cursoId: "cur-1", titulo: "TP Luz", tipo: "tp", periodo: "T1", fecha: null, notaMaxima: 10 },
    { id: "ev-9", cursoId: "cur-9", titulo: "TP ajeno", tipo: "tp", periodo: "T1", fecha: null, notaMaxima: 10 },
  );
  d("docenteTp").push(
    { id: "tp-1", evaluacionId: "ev-1", consignaGeneral: null, entregaHasta: new Date("2026-12-10T00:00:00Z"), codigo: "AAAAAAAA", publicadoAt: new Date(), cerradoAt: null, createdAt: new Date() },
    { id: "tp-9", evaluacionId: "ev-9", consignaGeneral: null, entregaHasta: null, codigo: "ZZZZZZZZ", publicadoAt: null, cerradoAt: null, createdAt: new Date() },
  );
  d("docenteTpConsigna").push(
    { id: "c1", tpId: "tp-1", orden: 1, texto: "Luz dura", peso: 60, respuestaEsperada: null },
    { id: "c2", tpId: "tp-1", orden: 2, texto: "Luz suave", peso: 40, respuestaEsperada: null },
    { id: "c9", tpId: "tp-9", orden: 1, texto: "Ajena", peso: 100, respuestaEsperada: null },
  );
  d("docenteEntrega").push(
    { id: "en-zeta", tpId: "tp-1", estudianteId: "e-zeta", estado: "ENTREGADA", entregadaAt: new Date("2026-12-11T12:00:00Z"), tarde: true, reentregaHabilitada: false, updatedAt: new Date("2026-12-11T12:00:00Z") },
    { id: "en-alba2", tpId: "tp-1", estudianteId: "e-alba2", estado: "ENTREGADA", entregadaAt: new Date("2026-12-09T12:00:00Z"), tarde: false, reentregaHabilitada: false, updatedAt: new Date("2026-12-09T12:00:00Z") },
    { id: "en-ajena", tpId: "tp-9", estudianteId: "e-ajeno", estado: "ENTREGADA", entregadaAt: new Date(), tarde: false, reentregaHabilitada: false },
  );
  d("docenteEntregaArchivo").push(
    { id: "a2", entregaId: "en-zeta", clave: "registro-docente/tp/tp-1/en-zeta/a2.jpg", orden: 2, tipo: "image/jpeg", tamano: 10 },
    { id: "a1", entregaId: "en-zeta", clave: "registro-docente/tp/tp-1/en-zeta/a1.jpg", orden: 1, tipo: "image/jpeg", tamano: 10 },
  );
  d("docenteCorreccion");
  d("docenteNota");
}

beforeEach(() => {
  sembrar();
  vi.mocked(generarCodigoTp).mockClear();
});

const datosTp = (consignas: { id?: string; texto: string; peso: number; respuestaEsperada?: string | null }[]): Parameters<typeof S.crearTp>[2] => ({
  titulo: "TP Composición",
  tipo: "ESCRITO",
  periodo: "T2",
  consignaGeneral: "Sacá fotos",
  entregaHasta: "2026-12-20",
  consignas: consignas.map((c) => ({ respuestaEsperada: null, ...c })),
});

describe("crearTp", () => {
  it("crea la evaluación tipo tp, el TP con código y las consignas en orden", async () => {
    const id = await S.crearTp("ws-1", "cur-1", datosTp([{ texto: "Regla de tercios", peso: 70 }, { texto: "Encuadre", peso: 30 }]));
    const tp = d("docenteTp").find((t) => t.id === id)!;
    const ev = d("docenteEvaluacion").find((e) => e.id === tp.evaluacionId)!;
    expect(ev).toMatchObject({ cursoId: "cur-1", tipo: "tp", periodo: "T2", titulo: "TP Composición" });
    expect((ev.fecha as Date).toISOString()).toBe("2026-12-20T00:00:00.000Z");
    expect(tp.codigo).toMatch(/^[A-Z0-9]{8}$/);
    const cs = d("docenteTpConsigna").filter((c) => c.tpId === id);
    expect(cs.map((c) => [c.orden, c.texto, c.peso])).toEqual([[1, "Regla de tercios", 70], [2, "Encuadre", 30]]);
  });

  it("la evaluación toma la nota máxima del curso", async () => {
    d("docenteCurso").find((c) => c.id === "cur-1")!.reglas = { notaMaxima: 20 };
    const id = await S.crearTp("ws-1", "cur-1", datosTp([{ texto: "a", peso: 100 }]));
    const tp = d("docenteTp").find((t) => t.id === id)!;
    expect(num(d("docenteEvaluacion").find((e) => e.id === tp.evaluacionId)!.notaMaxima)).toBe(20);
  });

  it("con pesos que no suman 100 lanza y no escribe", async () => {
    await expect(S.crearTp("ws-1", "cur-1", datosTp([{ texto: "a", peso: 50 }, { texto: "b", peso: 40 }]))).rejects.toThrow(/sumar 100/);
    expect(B.escrituras).toEqual([]);
  });

  it("si el código choca con otro TP, reintenta con otro", async () => {
    vi.mocked(generarCodigoTp).mockReturnValueOnce("AAAAAAAA").mockReturnValueOnce("BBBBBBBB");
    const id = await S.crearTp("ws-1", "cur-1", datosTp([{ texto: "a", peso: 100 }]));
    expect(d("docenteTp").find((t) => t.id === id)!.codigo).toBe("BBBBBBBB");
    expect(generarCodigoTp).toHaveBeenCalledTimes(2);
  });

  it("en un curso de otro espacio no encuentra nada y no escribe", async () => {
    await expect(S.crearTp("ws-1", "cur-9", datosTp([{ texto: "a", peso: 100 }]))).rejects.toThrow("NO_EXISTE");
    expect(B.escrituras).toEqual([]);
  });
});

describe("tipo del TP", () => {
  const sinEntregas = () => {
    B.datos.docenteEntrega = d("docenteEntrega").filter((e) => e.tpId !== "tp-1");
  };

  it("crearTp guarda el tipo", async () => {
    const id = await S.crearTp("ws-1", "cur-1", { ...datosTp([{ texto: "a", peso: 100 }]), tipo: "FOTOGRAFIA" });
    expect(d("docenteTp").find((t) => t.id === id)).toMatchObject({ tipo: "FOTOGRAFIA" });
  });

  it("editarTp cambia el tipo si el TP no tiene entregas", async () => {
    sinEntregas();
    await S.editarTp("ws-1", "tp-1", { ...datosTp([{ id: "c1", texto: "Luz dura", peso: 60 }, { id: "c2", texto: "Luz suave", peso: 40 }]), tipo: "FOTOGRAFIA" });
    expect(d("docenteTp").find((t) => t.id === "tp-1")).toMatchObject({ tipo: "FOTOGRAFIA" });
  });

  it("editarTp con entregas deja el tipo que había y no da error", async () => {
    await S.editarTp("ws-1", "tp-1", { ...datosTp([{ id: "c1", texto: "Luz dura", peso: 60 }, { id: "c2", texto: "Luz suave", peso: 40 }]), tipo: "FOTOGRAFIA" });
    const tp = d("docenteTp").find((t) => t.id === "tp-1")!;
    expect(tp.tipo ?? "ESCRITO").toBe("ESCRITO");
    // Lo demás sí se guardó.
    expect(d("docenteEvaluacion").find((e) => e.id === "ev-1")).toMatchObject({ titulo: "TP Composición" });
  });

  it("editarTp devuelve el tipo que quedó en el TP, no el del formulario", async () => {
    const datos = { ...datosTp([{ id: "c1", texto: "Luz dura", peso: 60 }, { id: "c2", texto: "Luz suave", peso: 40 }]), tipo: "FOTOGRAFIA" as const };
    // Con entregas: el formulario pide FOTOGRAFIA pero queda ESCRITO.
    expect(await S.editarTp("ws-1", "tp-1", datos)).toBe("ESCRITO");
    sinEntregas();
    expect(await S.editarTp("ws-1", "tp-1", datos)).toBe("FOTOGRAFIA");
  });

  it("editarTp cuenta las entregas dentro de la transacción (una que llega justo antes no deja cambiar el tipo)", async () => {
    sinEntregas();
    const real = B.prisma.$transaction;
    const espia = vi.spyOn(B.prisma, "$transaction").mockImplementationOnce(async (fn) => {
      // Un estudiante crea su entrega entre las lecturas previas y la transacción.
      d("docenteEntrega").push({ id: "en-justo", tpId: "tp-1", estudianteId: "est-1", estado: "BORRADOR" });
      return real(fn);
    });
    try {
      const tipo = await S.editarTp("ws-1", "tp-1", { ...datosTp([{ id: "c1", texto: "Luz dura", peso: 60 }, { id: "c2", texto: "Luz suave", peso: 40 }]), tipo: "FOTOGRAFIA" });
      expect(tipo).toBe("ESCRITO");
      expect(d("docenteTp").find((t) => t.id === "tp-1")!.tipo ?? "ESCRITO").toBe("ESCRITO");
    } finally {
      espia.mockRestore();
    }
  });

  it("ultimoTipoTp: el del TP más reciente del espacio, o ESCRITO", async () => {
    expect(await S.ultimoTipoTp("ws-1")).toBe("ESCRITO");
    d("docenteTp").find((t) => t.id === "tp-1")!.createdAt = new Date("2026-01-01");
    const nuevo = await S.crearTp("ws-1", "cur-1", { ...datosTp([{ texto: "a", peso: 100 }]), tipo: "FOTOGRAFIA" });
    d("docenteTp").find((t) => t.id === nuevo)!.createdAt = new Date("2026-06-01");
    expect(await S.ultimoTipoTp("ws-1")).toBe("FOTOGRAFIA");
    // Los de otro espacio no cuentan.
    d("docenteTp").find((t) => t.id === "tp-9")!.tipo = "FOTOGRAFIA";
    d("docenteTp").find((t) => t.id === "tp-9")!.createdAt = new Date("2027-01-01");
    d("docenteTp").find((t) => t.id === nuevo)!.tipo = "ESCRITO";
    expect(await S.ultimoTipoTp("ws-1")).toBe("ESCRITO");
  });

  it("entregaParaCorregir trae el tipo del TP y, de cada foto, epígrafe y datos de toma", async () => {
    d("docenteTp").find((t) => t.id === "tp-1")!.tipo = "FOTOGRAFIA";
    Object.assign(d("docenteEntregaArchivo").find((a) => a.id === "a1")!, {
      epigrafe: "Contraluz",
      datosToma: { tiempo: "1/250 s", iso: 400 },
      datosTomaAlumno: { diafragma: "f/2,8", raro: "x" },
    });
    const r = await S.entregaParaCorregir("ws-1", "en-zeta");
    expect(r.tp.tipo).toBe("FOTOGRAFIA");
    expect(r.fotos[0]).toMatchObject({ epigrafe: "Contraluz", datosToma: { tiempo: "1/250 s", iso: 400 }, datosTomaAlumno: { diafragma: "f/2,8" } });
    expect(r.fotos[1]).toMatchObject({ epigrafe: null, datosToma: null, datosTomaAlumno: null });
  });

  it("un TP sin la columna tipo (datos viejos) es ESCRITO", async () => {
    const r = await S.entregaParaCorregir("ws-1", "en-zeta");
    expect(r.tp.tipo).toBe("ESCRITO");
  });
});

describe("editarTp", () => {
  it("actualiza las que traen id, crea las nuevas y borra las que se sacaron", async () => {
    await S.editarTp("ws-1", "tp-1", datosTp([{ id: "c2", texto: "Luz suave editada", peso: 50 }, { texto: "Nueva", peso: 50 }]));
    const cs = d("docenteTpConsigna").filter((c) => c.tpId === "tp-1").sort((a, b) => (a.orden as number) - (b.orden as number));
    expect(cs.map((c) => [c.orden, c.texto, c.peso])).toEqual([[1, "Luz suave editada", 50], [2, "Nueva", 50]]);
    expect(cs[0]!.id).toBe("c2");
    expect(d("docenteEvaluacion").find((e) => e.id === "ev-1")).toMatchObject({ titulo: "TP Composición", periodo: "T2" });
  });

  it("con una corrección aprobada no deja cambiar pesos: TIENE_CORRECCIONES", async () => {
    d("docenteCorreccion").push({ id: "co", entregaId: "en-zeta", puntajes: {}, aprobadaAt: new Date() });
    await expect(
      S.editarTp("ws-1", "tp-1", datosTp([{ id: "c1", texto: "Luz dura", peso: 50 }, { id: "c2", texto: "Luz suave", peso: 50 }])),
    ).rejects.toThrow("TIENE_CORRECCIONES");
    await expect(S.editarTp("ws-1", "tp-1", datosTp([{ id: "c1", texto: "Luz dura", peso: 100 }]))).rejects.toThrow("TIENE_CORRECCIONES");
    expect(B.escrituras).toEqual([]);
  });

  it("con una corrección aprobada sí deja corregir textos", async () => {
    d("docenteCorreccion").push({ id: "co", entregaId: "en-zeta", puntajes: {}, aprobadaAt: new Date() });
    await S.editarTp("ws-1", "tp-1", datosTp([{ id: "c1", texto: "Luz dura (bien)", peso: 60 }, { id: "c2", texto: "Luz suave", peso: 40 }]));
    expect(d("docenteTpConsigna").find((c) => c.id === "c1")!.texto).toBe("Luz dura (bien)");
  });

  it("un id de consigna de otro TP no la toca: se crea como nueva", async () => {
    await S.editarTp("ws-1", "tp-1", datosTp([{ id: "c9", texto: "Intrusa", peso: 100 }]));
    expect(d("docenteTpConsigna").find((c) => c.id === "c9")!.texto).toBe("Ajena");
    expect(d("docenteTpConsigna").filter((c) => c.tpId === "tp-1").map((c) => c.texto)).toEqual(["Intrusa"]);
  });

  it("un TP publicado no puede quedar sin consignas", async () => {
    await expect(S.editarTp("ws-1", "tp-1", datosTp([]))).rejects.toThrow(/al menos una consigna/);
    expect(B.escrituras).toEqual([]);
    // Sin publicar, sí (queda como borrador).
    d("docenteTp").find((t) => t.id === "tp-1")!.publicadoAt = null;
    await S.editarTp("ws-1", "tp-1", datosTp([]));
    expect(d("docenteTpConsigna").filter((c) => c.tpId === "tp-1")).toEqual([]);
  });

  it("un TP de otro espacio no se encuentra y no se escribe", async () => {
    await expect(S.editarTp("ws-1", "tp-9", datosTp([{ texto: "a", peso: 100 }]))).rejects.toThrow("NO_EXISTE");
    expect(B.escrituras).toEqual([]);
  });
});

describe("publicar, cerrar y reabrir", () => {
  it("publicar exige al menos una consigna", async () => {
    d("docenteTp").push({ id: "tp-vacio", evaluacionId: "ev-1b", codigo: "CCCCCCCC", publicadoAt: null, cerradoAt: null });
    d("docenteEvaluacion").push({ id: "ev-1b", cursoId: "cur-1", titulo: "x", tipo: "tp", periodo: "T1" });
    await expect(S.publicarTp("ws-1", "tp-vacio")).rejects.toThrow(/al menos una consigna/);
    expect(d("docenteTp").find((t) => t.id === "tp-vacio")!.publicadoAt).toBeNull();
  });

  it("publica, cierra y reabre; en otro espacio no encuentra", async () => {
    d("docenteTp").find((t) => t.id === "tp-1")!.publicadoAt = null;
    await S.publicarTp("ws-1", "tp-1");
    expect(d("docenteTp").find((t) => t.id === "tp-1")!.publicadoAt).toBeInstanceOf(Date);
    await S.cerrarTp("ws-1", "tp-1");
    expect(d("docenteTp").find((t) => t.id === "tp-1")!.cerradoAt).toBeInstanceOf(Date);
    await S.reabrirTp("ws-1", "tp-1");
    expect(d("docenteTp").find((t) => t.id === "tp-1")!.cerradoAt).toBeNull();
    await expect(S.cerrarTp("ws-1", "tp-9")).rejects.toThrow("NO_EXISTE");
    expect(d("docenteTp").find((t) => t.id === "tp-9")!.cerradoAt).toBeNull();
  });
});

describe("tpsDelCurso", () => {
  it("cuenta entregadas, por corregir, aprobadas y faltan (sin las bajas)", async () => {
    d("docenteEntrega").find((e) => e.id === "en-alba2")!.estado = "APROBADA";
    const tps = await S.tpsDelCurso("ws-1", "cur-1");
    expect(tps).toHaveLength(1);
    expect(tps[0]).toMatchObject({ id: "tp-1", titulo: "TP Luz", entregadas: 2, porCorregir: 1, aprobadas: 1, faltan: 1 });
    await expect(S.tpsDelCurso("ws-1", "cur-9")).rejects.toThrow("NO_EXISTE");
  });
});

describe("bandejaTp", () => {
  it("lista a todos los estudiantes por apellido, también a quien no entregó, sin las bajas", async () => {
    const b = await S.bandejaTp("ws-1", "tp-1");
    expect(b.filas.map((f) => f.estudiante.id)).toEqual(["e-alba2", "e-alba", "e-zeta"]);
    expect(b.filas[1]!.entrega).toBeNull();
    expect(b.filas[2]!.entrega).toMatchObject({ id: "en-zeta", estado: "ENTREGADA", tarde: true, fotos: 2 });
    expect(b.filas[2]!.nota).toBeNull();
    expect(b.consignas.map((c) => c.id)).toEqual(["c1", "c2"]);
  });

  it("muestra la nota de la planilla de la corrección aprobada", async () => {
    d("docenteEntrega").find((e) => e.id === "en-alba2")!.estado = "APROBADA";
    d("docenteCorreccion").push({ id: "co", entregaId: "en-alba2", puntajes: {}, notaSugerida: 7, notaFinal: 8, aprobadaAt: new Date() });
    d("docenteNota").push({ id: "n", evaluacionId: "ev-1", estudianteId: "e-alba2", valor: 8 });
    const b = await S.bandejaTp("ws-1", "tp-1");
    expect(b.filas[0]!.nota).toBe(8);
  });

  it("si la docente cambia la nota en la planilla, la bandeja muestra la de la planilla", async () => {
    const puntajes = { c1: { puntaje: "8", comentario: "" }, c2: { puntaje: "8", comentario: "" } };
    await S.guardarCorreccion("ws-1", "en-zeta", { puntajes, notaFinal: "9", devolucion: "" }, 7, true);
    expect(await Srv.guardarCelda("ws-1", "ev-1", "e-zeta", "6")).toEqual({ ok: true });
    const b = await S.bandejaTp("ws-1", "tp-1");
    expect(b.filas.find((f) => f.estudiante.id === "e-zeta")!.nota).toBe(6);
  });

  it("sin aprobar no muestra nota aunque haya una en la planilla", async () => {
    d("docenteNota").push({ id: "n", evaluacionId: "ev-1", estudianteId: "e-zeta", valor: 5 });
    const b = await S.bandejaTp("ws-1", "tp-1");
    expect(b.filas.find((f) => f.estudiante.id === "e-zeta")!.nota).toBeNull();
  });

  it("un TP de otro espacio no se encuentra", async () => {
    await expect(S.bandejaTp("ws-1", "tp-9")).rejects.toThrow("NO_EXISTE");
  });
});

describe("entregaParaCorregir", () => {
  it("trae fotos firmadas en orden, consignas y la siguiente por corregir", async () => {
    const r = await S.entregaParaCorregir("ws-1", "en-alba2");
    expect(r.siguienteId).toBe("en-zeta");
    expect(r.correccion).toBeNull();
    const z = await S.entregaParaCorregir("ws-1", "en-zeta");
    expect(z.fotos.map((f) => f.url)).toEqual([
      "https://firmada.test/registro-docente/tp/tp-1/en-zeta/a1.jpg",
      "https://firmada.test/registro-docente/tp/tp-1/en-zeta/a2.jpg",
    ]);
    expect(z.consignas.map((c) => c.id)).toEqual(["c1", "c2"]);
    // Vuelve a empezar desde la primera por apellido.
    expect(z.siguienteId).toBe("en-alba2");
  });

  it("sin otra por corregir, siguienteId es null", async () => {
    d("docenteEntrega").find((e) => e.id === "en-alba2")!.estado = "APROBADA";
    const z = await S.entregaParaCorregir("ws-1", "en-zeta");
    expect(z.siguienteId).toBeNull();
  });

  it("una entrega de otro espacio no se encuentra", async () => {
    await expect(S.entregaParaCorregir("ws-1", "en-ajena")).rejects.toThrow("NO_EXISTE");
  });
});

describe("guardarCorreccion", () => {
  const puntajes = { c1: { puntaje: "8", comentario: " Bien " }, c2: { puntaje: "5,5", comentario: "" }, c9: { puntaje: "1", comentario: "" } };

  it("guarda la sugerida ponderada con las reglas del estudiante, sin aprobar", async () => {
    const r = await S.guardarCorreccion("ws-1", "en-zeta", { puntajes, notaFinal: "", devolucion: "" }, 7, false);
    expect(r).toEqual({ ok: true });
    const co = d("docenteCorreccion").find((c) => c.entregaId === "en-zeta")!;
    // 0,6 × 8 + 0,4 × 5,5 = 7 → entero.
    expect(num(co.notaSugerida)).toBe(7);
    expect(co.notaFinal).toBeNull();
    expect(co.aprobadaAt ?? null).toBeNull();
    expect(co.puntajes).toEqual({ c1: { puntaje: 8, comentario: "Bien" }, c2: { puntaje: 5.5, comentario: null } });
    expect(d("docenteNota")).toEqual([]);
    expect(d("docenteEntrega").find((e) => e.id === "en-zeta")!.estado).toBe("ENTREGADA");
  });

  it("con aprobar=true pasa a APROBADA y hace upsert en DocenteNota con entregaTarde", async () => {
    const r = await S.guardarCorreccion("ws-1", "en-zeta", { puntajes, notaFinal: "9", devolucion: " Muy bien " }, 7, true);
    expect(r).toEqual({ ok: true });
    const en = d("docenteEntrega").find((e) => e.id === "en-zeta")!;
    expect(en).toMatchObject({ estado: "APROBADA", reentregaHabilitada: false });
    const co = d("docenteCorreccion").find((c) => c.entregaId === "en-zeta")!;
    expect(co.aprobadaAt).toBeInstanceOf(Date);
    expect(co.aprobadaPorUserId).toBe(7);
    expect(num(co.notaFinal)).toBe(9);
    const notas = d("docenteNota");
    expect(notas).toHaveLength(1);
    expect(notas[0]).toMatchObject({ evaluacionId: "ev-1", estudianteId: "e-zeta", entregaTarde: true, devolucion: "Muy bien", especial: null });
    expect(num(notas[0]!.valor)).toBe(9);
  });

  it("sin nota final, la nota es la sugerida", async () => {
    await S.guardarCorreccion("ws-1", "en-zeta", { puntajes, notaFinal: " ", devolucion: "" }, 7, true);
    expect(num(d("docenteNota")[0]!.valor)).toBe(7);
  });

  it("aprobar sin nota final ni sugerida devuelve error y no escribe", async () => {
    const r = await S.guardarCorreccion("ws-1", "en-zeta", { puntajes: { c1: { puntaje: "8", comentario: "" } }, notaFinal: "", devolucion: "" }, 7, true);
    expect(r.ok).toBe(false);
    expect(B.escrituras).toEqual([]);
  });

  it("puntaje o nota final fuera de rango devuelven error", async () => {
    const malo = await S.guardarCorreccion("ws-1", "en-zeta", { puntajes: { c1: { puntaje: "11", comentario: "" } }, notaFinal: "", devolucion: "" }, 7, false);
    expect(malo.ok).toBe(false);
    const fuera = await S.guardarCorreccion("ws-1", "en-zeta", { puntajes, notaFinal: "0", devolucion: "" }, 7, true);
    expect(fuera.ok).toBe(false);
    const letras = await S.guardarCorreccion("ws-1", "en-zeta", { puntajes, notaFinal: "ocho", devolucion: "" }, 7, true);
    expect(letras.ok).toBe(false);
    expect(B.escrituras).toEqual([]);
  });

  it("acepta nota final con coma decimal si el curso usa decimales", async () => {
    d("docenteCurso").find((c) => c.id === "cur-1")!.reglas = { decimales: true };
    const r = await S.guardarCorreccion("ws-1", "en-zeta", { puntajes, notaFinal: "8,5", devolucion: "" }, 7, true);
    expect(r).toEqual({ ok: true });
    expect(num(d("docenteNota")[0]!.valor)).toBe(8.5);
  });

  it("en un curso de notas enteras, una nota final con decimales devuelve error", async () => {
    const r = await S.guardarCorreccion("ws-1", "en-zeta", { puntajes, notaFinal: "8,5", devolucion: "" }, 7, true);
    expect(r).toEqual({ ok: false, error: "Este curso usa notas enteras." });
    expect(B.escrituras).toEqual([]);
  });

  it("con un entregaId de otro espacio no encuentra nada y no escribe", async () => {
    await expect(
      S.guardarCorreccion("ws-1", "en-ajena", { puntajes: { c9: { puntaje: "10", comentario: "" } }, notaFinal: "10", devolucion: "" }, 7, true),
    ).rejects.toThrow("NO_EXISTE");
    expect(B.escrituras).toEqual([]);
  });

  it("ya aprobada, guardar sin aprobar devuelve error y no escribe", async () => {
    await S.guardarCorreccion("ws-1", "en-zeta", { puntajes, notaFinal: "9", devolucion: "" }, 7, true);
    B.escrituras.length = 0;
    const r = await S.guardarCorreccion("ws-1", "en-zeta", { puntajes, notaFinal: "4", devolucion: "" }, 7, false);
    expect(r).toEqual({ ok: false, error: "Esta corrección ya está aprobada. Para cambiarla, tocá «Aprobar» de nuevo." });
    expect(B.escrituras).toEqual([]);
    expect(num(d("docenteCorreccion")[0]!.notaFinal)).toBe(9);
    expect(num(d("docenteNota")[0]!.valor)).toBe(9);
  });

  it("ya aprobada, volver a aprobar actualiza corrección y planilla juntas", async () => {
    await S.guardarCorreccion("ws-1", "en-zeta", { puntajes, notaFinal: "9", devolucion: "" }, 7, true);
    const r = await S.guardarCorreccion("ws-1", "en-zeta", { puntajes, notaFinal: "6", devolucion: "Revisado" }, 8, true);
    expect(r).toEqual({ ok: true });
    const co = d("docenteCorreccion");
    expect(co).toHaveLength(1);
    expect(num(co[0]!.notaFinal)).toBe(6);
    expect(co[0]!.aprobadaPorUserId).toBe(8);
    const notas = d("docenteNota");
    expect(notas).toHaveLength(1);
    expect(num(notas[0]!.valor)).toBe(6);
    expect(notas[0]!.devolucion).toBe("Revisado");
    const b = await S.bandejaTp("ws-1", "tp-1");
    expect(b.filas.find((f) => f.estudiante.id === "e-zeta")!.nota).toBe(6);
  });

  it("reentregada y sin volver a aprobar, guardar sin aprobar también devuelve error", async () => {
    await S.guardarCorreccion("ws-1", "en-zeta", { puntajes, notaFinal: "9", devolucion: "" }, 7, true);
    await S.habilitarReentrega("ws-1", "en-zeta");
    // El estudiante volvió a entregar.
    Object.assign(d("docenteEntrega").find((e) => e.id === "en-zeta")!, { estado: "ENTREGADA", updatedAt: new Date("2026-12-14T10:00:00Z") });
    B.escrituras.length = 0;
    const r = await S.guardarCorreccion("ws-1", "en-zeta", { puntajes, notaFinal: "4", devolucion: "" }, 7, false);
    expect(r).toEqual({ ok: false, error: "Esta corrección ya está aprobada. Para cambiarla, tocá «Aprobar» de nuevo." });
    expect(B.escrituras).toEqual([]);
  });

  it("si el estudiante cambia la entrega mientras se corrige, no se aprueba ni se escribe nada", async () => {
    enElMedio(() => {
      // Entre la lectura y la escritura: quitó una foto (BORRADOR) y volvió a entregar.
      Object.assign(d("docenteEntrega").find((e) => e.id === "en-zeta")!, { estado: "ENTREGADA", updatedAt: new Date("2026-12-14T10:00:00Z") });
    });
    const r = await S.guardarCorreccion("ws-1", "en-zeta", { puntajes, notaFinal: "9", devolucion: "" }, 7, true);
    expect(r).toEqual({ ok: false, error: "La entrega cambió mientras corregías. Volvé a cargarla." });
    expect(d("docenteEntrega").find((e) => e.id === "en-zeta")!.estado).toBe("ENTREGADA");
    expect(d("docenteCorreccion")).toEqual([]);
    expect(d("docenteNota")).toEqual([]);
  });

  it("si el estudiante la vuelve a BORRADOR mientras se corrige, tampoco se aprueba", async () => {
    enElMedio(() => {
      Object.assign(d("docenteEntrega").find((e) => e.id === "en-zeta")!, { estado: "BORRADOR" });
    });
    const r = await S.guardarCorreccion("ws-1", "en-zeta", { puntajes, notaFinal: "9", devolucion: "" }, 7, true);
    expect(r).toEqual({ ok: false, error: "La entrega cambió mientras corregías. Volvé a cargarla." });
    expect(d("docenteEntrega").find((e) => e.id === "en-zeta")!.estado).toBe("BORRADOR");
    expect(d("docenteCorreccion")).toEqual([]);
    expect(d("docenteNota")).toEqual([]);
  });

  it("si el estudiante la cambió después de que la docente la abrió, no guarda ni aprueba", async () => {
    const vista = await S.entregaParaCorregir("ws-1", "en-zeta");
    // Con la pantalla abierta, el estudiante quita una foto y vuelve a entregar.
    await B.prisma.docenteEntrega.update({ where: { id: "en-zeta" }, data: { estado: "BORRADOR" } });
    await B.prisma.docenteEntrega.update({ where: { id: "en-zeta" }, data: { estado: "ENTREGADA" } });
    B.escrituras.length = 0;
    const error = { ok: false, error: "La entrega cambió mientras corregías. Volvé a cargarla." };
    expect(await S.guardarCorreccion("ws-1", "en-zeta", { puntajes, notaFinal: "9", devolucion: "" }, 7, true, vista.entrega.version)).toEqual(error);
    expect(await S.guardarCorreccion("ws-1", "en-zeta", { puntajes, notaFinal: "9", devolucion: "" }, 7, false, vista.entrega.version)).toEqual(error);
    expect(B.escrituras).toEqual([]);
    expect(d("docenteCorreccion")).toEqual([]);
    expect(d("docenteNota")).toEqual([]);
    // Recargada, con la marca nueva, sí.
    const nueva = await S.entregaParaCorregir("ws-1", "en-zeta");
    expect(await S.guardarCorreccion("ws-1", "en-zeta", { puntajes, notaFinal: "9", devolucion: "" }, 7, true, nueva.entrega.version)).toEqual({ ok: true });
  });

  it("«Guardar» en una pestaña mientras otra aprueba: no pisa la aprobación", async () => {
    enElMedio(() => {
      d("docenteCorreccion").push({ id: "co", entregaId: "en-zeta", puntajes: {}, notaFinal: 9, devolucion: null, aprobadaAt: new Date() });
    });
    const r = await S.guardarCorreccion("ws-1", "en-zeta", { puntajes, notaFinal: "4", devolucion: "" }, 7, false);
    expect(r).toEqual({ ok: false, error: "Esta corrección ya está aprobada. Para cambiarla, tocá «Aprobar» de nuevo." });
    expect(d("docenteCorreccion")).toHaveLength(1);
    expect(d("docenteCorreccion")[0]!.notaFinal).toBe(9);
  });

  it("una entrega en borrador no se puede corregir", async () => {
    d("docenteEntrega").find((e) => e.id === "en-zeta")!.estado = "BORRADOR";
    const r = await S.guardarCorreccion("ws-1", "en-zeta", { puntajes, notaFinal: "", devolucion: "" }, 7, true);
    expect(r.ok).toBe(false);
    expect(B.escrituras).toEqual([]);
  });
});

describe("habilitarReentrega", () => {
  it("sólo desde APROBADA: vuelve a BORRADOR y conserva corrección y nota", async () => {
    await expect(S.habilitarReentrega("ws-1", "en-zeta")).rejects.toThrow("NO_APROBADA");
    await S.guardarCorreccion("ws-1", "en-zeta", { puntajes: { c1: { puntaje: "8", comentario: "" }, c2: { puntaje: "8", comentario: "" } }, notaFinal: "", devolucion: "" }, 7, true);
    await S.habilitarReentrega("ws-1", "en-zeta");
    expect(d("docenteEntrega").find((e) => e.id === "en-zeta")).toMatchObject({ estado: "BORRADOR", reentregaHabilitada: true });
    expect(d("docenteCorreccion")).toHaveLength(1);
    expect(d("docenteNota")).toHaveLength(1);
  });

  it("una entrega de otro espacio no se encuentra", async () => {
    d("docenteEntrega").find((e) => e.id === "en-ajena")!.estado = "APROBADA";
    await expect(S.habilitarReentrega("ws-1", "en-ajena")).rejects.toThrow("NO_EXISTE");
    expect(d("docenteEntrega").find((e) => e.id === "en-ajena")!.estado).toBe("APROBADA");
  });
});

describe("cancelarReentrega", () => {
  const puntajes = { c1: { puntaje: "8", comentario: "" }, c2: { puntaje: "8", comentario: "" } };

  it("con la reentrega habilitada y sin volver a entregar, vuelve a APROBADA con la misma nota", async () => {
    await S.guardarCorreccion("ws-1", "en-zeta", { puntajes, notaFinal: "", devolucion: "" }, 7, true);
    await S.habilitarReentrega("ws-1", "en-zeta");
    await S.cancelarReentrega("ws-1", "en-zeta");
    expect(d("docenteEntrega").find((e) => e.id === "en-zeta")).toMatchObject({ estado: "APROBADA", reentregaHabilitada: false });
    expect(num(d("docenteNota")[0]!.valor)).toBe(8);
  });

  it("si no hay reentrega habilitada, o ya volvió a entregar, lanza SIN_REENTREGA y no escribe", async () => {
    await expect(S.cancelarReentrega("ws-1", "en-zeta")).rejects.toThrow("SIN_REENTREGA");
    await S.guardarCorreccion("ws-1", "en-zeta", { puntajes, notaFinal: "", devolucion: "" }, 7, true);
    await expect(S.cancelarReentrega("ws-1", "en-zeta")).rejects.toThrow("SIN_REENTREGA");
    await S.habilitarReentrega("ws-1", "en-zeta");
    d("docenteEntrega").find((e) => e.id === "en-zeta")!.estado = "ENTREGADA";
    B.escrituras.length = 0;
    await expect(S.cancelarReentrega("ws-1", "en-zeta")).rejects.toThrow("SIN_REENTREGA");
    expect(B.escrituras).toEqual([]);
  });

  it("una entrega de otro espacio no se encuentra", async () => {
    Object.assign(d("docenteEntrega").find((e) => e.id === "en-ajena")!, { estado: "BORRADOR", reentregaHabilitada: true });
    await expect(S.cancelarReentrega("ws-1", "en-ajena")).rejects.toThrow("NO_EXISTE");
    expect(d("docenteEntrega").find((e) => e.id === "en-ajena")!.estado).toBe("BORRADOR");
  });
});

describe("con la corrección automática", () => {
  const puntajes = { c1: { puntaje: "8", comentario: "Bien" }, c2: { puntaje: "6", comentario: "" } };
  const ENTREGADA_ZETA = new Date("2026-12-11T12:00:00Z");
  const propuesta = {
    consignas: [
      { consignaId: "c1", transcripcion: "t1", dudosas: [], estado: "BIEN", puntaje: 8, comentario: "Bien", cita: null, respuestaEsperadaUsada: "r", origenRespuesta: "DOCENTE" },
      { consignaId: "c2", transcripcion: "t2", dudosas: [], estado: "MAL", puntaje: 6, comentario: "", cita: null, respuestaEsperadaUsada: "r", origenRespuesta: "DOCENTE" },
    ],
    fueraDelApunte: [{ id: "f1", consignaId: "c1", texto: "Dato extra", veredicto: "CORRECTA", fuente: null }],
    alertas: [{ consignaId: null, tipo: "LECTURA", texto: "Letra difícil" }],
    devolucion: "Buen trabajo",
  };
  const sembrarIa = (extra: Fila = {}) =>
    d("docenteCorreccionIa").push({
      id: "ia-zeta",
      entregaId: "en-zeta",
      estado: "PROPUESTA",
      error: null,
      versionEntrega: ENTREGADA_ZETA,
      propuesta,
      notaIa: 7,
      costoUsd: 0.04,
      generadaAt: new Date("2026-12-11T12:05:00Z"),
      decisionesFuera: {},
      diferencia: null,
      ...extra,
    });

  describe("sin las tablas de la etapa 3 (P2021)", () => {
    beforeEach(() => {
      B.estado.sinTablasIa = true;
      vi.spyOn(console, "warn").mockImplementation(() => {});
      vi.spyOn(console, "error").mockImplementation(() => {});
    });

    it("bandejaTp funciona como en la etapa 2", async () => {
      const b = await S.bandejaTp("ws-1", "tp-1");
      expect(b.iaTp).toBeNull();
      expect(b.filas.map((f) => f.ia)).toEqual([null, null, null]);
      expect(b.filas[2]!.entrega).toMatchObject({ id: "en-zeta", fotos: 2 });
    });

    it("entregaParaCorregir funciona con ia: null y sin falla común", async () => {
      const z = await S.entregaParaCorregir("ws-1", "en-zeta");
      expect(z.ia).toBeNull();
      expect(z.fallaComun).toEqual([]);
      expect(z.fotos).toHaveLength(2);
    });

    it("guardarCorreccion aprueba igual, con decisiones incluidas", async () => {
      const r = await S.guardarCorreccion("ws-1", "en-zeta", { puntajes, notaFinal: "", devolucion: "", decisionesFuera: { f1: "SUMA" } }, 7, true);
      expect(r).toEqual({ ok: true });
      expect(d("docenteEntrega").find((e) => e.id === "en-zeta")!.estado).toBe("APROBADA");
      expect(d("docenteNota")).toHaveLength(1);
    });
  });

  it("bandejaTp suma el resumen por fila y el del TP", async () => {
    sembrarIa();
    const b = await S.bandejaTp("ws-1", "tp-1");
    expect(b.filas.find((f) => f.entrega?.id === "en-zeta")!.ia).toEqual({ estado: "PROPUESTA", alertas: 1, notaIa: 7, detenidaPorTope: false });
    expect(b.filas.find((f) => f.estudiante.id === "e-alba2")!.ia).toBeNull();
    expect(b.iaTp).toEqual({ fallaComun: [], costoUsd: 0.04, corregirConIa: false });
  });

  it("entregaParaCorregir trae la propuesta vigente y el último guardado de la docente", async () => {
    sembrarIa();
    await S.guardarCorreccion("ws-1", "en-zeta", { puntajes, notaFinal: "", devolucion: "" }, 7, false);
    const z = await S.entregaParaCorregir("ws-1", "en-zeta");
    expect(z.ia).toMatchObject({ estado: "PROPUESTA", notaIa: 7, vigente: true });
    expect(z.ia?.propuesta?.devolucion).toBe("Buen trabajo");
    expect(z.correccion?.updatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it("aprobar con una propuesta guardada deja la diferencia (sin cambios) y las decisiones", async () => {
    sembrarIa();
    const r = await S.guardarCorreccion(
      "ws-1",
      "en-zeta",
      { puntajes, notaFinal: "", devolucion: "Buen trabajo", decisionesFuera: { f1: "SUMA" } },
      7,
      true,
    );
    expect(r).toEqual({ ok: true });
    const ia = d("docenteCorreccionIa")[0]!;
    expect(ia.decisionesFuera).toEqual({ f1: "SUMA" });
    // 0,6 × 8 + 0,4 × 6 = 7,2 → 7, igual a la propuesta.
    expect(ia.diferencia).toMatchObject({ sinCambios: true, difNota: 0 });
  });

  it("aprobar cambiando un puntaje deja la diferencia con cambios", async () => {
    sembrarIa();
    const otros = { c1: { puntaje: "9", comentario: "Bien" }, c2: { puntaje: "6", comentario: "" } };
    await S.guardarCorreccion("ws-1", "en-zeta", { puntajes: otros, notaFinal: "", devolucion: "Buen trabajo" }, 7, true);
    expect(d("docenteCorreccionIa")[0]!.diferencia).toMatchObject({ sinCambios: false, consignas: { c1: { difPuntaje: 1 } } });
  });

  it("guardar sin aprobar guarda las decisiones pero no la diferencia", async () => {
    sembrarIa();
    await S.guardarCorreccion("ws-1", "en-zeta", { puntajes, notaFinal: "", devolucion: "", decisionesFuera: { f1: "RESTA" } }, 7, false);
    const ia = d("docenteCorreccionIa")[0]!;
    expect(ia.decisionesFuera).toEqual({ f1: "RESTA" });
    expect(ia.diferencia).toBeNull();
  });

  it("si la corrección no se guarda, tampoco las decisiones (R10)", async () => {
    sembrarIa();
    const r = await S.guardarCorreccion(
      "ws-1",
      "en-zeta",
      { puntajes: { c1: { puntaje: "11", comentario: "" } }, notaFinal: "", devolucion: "", decisionesFuera: { f1: "SUMA" } },
      7,
      false,
    );
    expect(r.ok).toBe(false);
    expect(d("docenteCorreccionIa")[0]!.decisionesFuera).toEqual({});
  });
});
