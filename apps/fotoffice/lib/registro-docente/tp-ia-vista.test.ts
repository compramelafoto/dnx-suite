import { beforeEach, describe, expect, it, vi } from "vitest";

type Fila = Record<string, unknown>;

/**
 * Base simulada en memoria, del estilo de `tp-ia-servidor.test.ts`: filtros por relación (hacia el
 * padre y hacia el hijo), `in`, `not`, `select`/`include` anidados con `orderBy`. Las tablas de
 * `faltan` tiran P2021, como la base sin la migración aplicada.
 */
const B = vi.hoisted(() => {
  const datos: Record<string, Fila[]> = {};
  const faltan = new Set<string>();
  let n = 0;
  type Rel = [destino: string, fk: string, lado: "padre" | "hijo" | "hijos"];
  const RELACIONES: Record<string, Record<string, Rel>> = {
    docenteCorreccionIa: { entrega: ["docenteEntrega", "entregaId", "padre"] },
    docenteEntrega: { tp: ["docenteTp", "tpId", "padre"] },
    docenteTp: { evaluacion: ["docenteEvaluacion", "evaluacionId", "padre"], ia: ["docenteTpIa", "tpId", "hijo"] },
    docenteTpIa: { tp: ["docenteTp", "tpId", "padre"] },
    docenteMaterial: { tp: ["docenteTp", "tpId", "padre"] },
    docenteEvaluacion: { curso: ["docenteCurso", "cursoId", "padre"] },
  };
  const P2021 = () => Object.assign(new Error("La tabla no existe"), { code: "P2021" });
  const filas = (t: string) => {
    if (faltan.has(t)) throw P2021();
    return (datos[t] ??= []);
  };
  const esObjeto = (v: unknown): v is Record<string, unknown> =>
    typeof v === "object" && v !== null && !(v instanceof Date) && !Array.isArray(v);
  const relacion = (tabla: string, f: Fila, campo: string): Fila | Fila[] | null => {
    const [destino, fk, lado] = RELACIONES[tabla]![campo]!;
    if (lado === "padre") return filas(destino).find((x) => x.id === f[fk]) ?? null;
    if (lado === "hijo") return filas(destino).find((x) => x[fk] === f.id) ?? null;
    return filas(destino).filter((x) => x[fk] === f.id);
  };
  const valor = (x: unknown) => (x instanceof Date ? x.getTime() : x);
  const cumple = (tabla: string, f: Fila, w: Record<string, unknown> = {}): boolean =>
    Object.entries(w).every(([k, v]) => {
      if (RELACIONES[tabla]?.[k]) {
        const r = relacion(tabla, f, k);
        return r !== null && !Array.isArray(r) && cumple(RELACIONES[tabla]![k]![0], r, v as Record<string, unknown>);
      }
      if (esObjeto(v) && "in" in v) return (v.in as unknown[]).includes(f[k]);
      if (esObjeto(v) && "not" in v) return (f[k] ?? null) !== (v.not ?? null);
      if (esObjeto(v)) return cumple(tabla, f, v);
      if (v instanceof Date) return f[k] instanceof Date && f[k].getTime() === v.getTime();
      return (f[k] ?? null) === (v ?? null);
    });
  const ordenar = (lista: Fila[], orderBy?: Record<string, "asc" | "desc">) => {
    if (!orderBy) return lista;
    const [campo, dir] = Object.entries(orderBy)[0]!;
    return [...lista].sort((a, b) => {
      const d = (valor(a[campo]) as number) - (valor(b[campo]) as number);
      return dir === "asc" ? d : -d;
    });
  };
  type Forma = { select?: Record<string, unknown>; include?: Record<string, unknown>; orderBy?: Record<string, "asc" | "desc"> };
  const proyectar = (tabla: string, f: Fila, forma: Forma): Fila => {
    const pedidos = forma.select ?? forma.include;
    const out: Fila = forma.select ? {} : { ...f };
    for (const [k, v] of Object.entries(pedidos ?? {})) {
      if (!v) continue;
      if (!RELACIONES[tabla]?.[k]) {
        if (!forma.select) throw new Error(`include no simulado: ${tabla}.${k}`);
        out[k] = f[k];
        continue;
      }
      const destino = RELACIONES[tabla]![k]![0];
      const sub: Forma = esObjeto(v) ? (v as Forma) : {};
      const r = relacion(tabla, f, k);
      if (Array.isArray(r)) out[k] = ordenar(r, sub.orderBy).map((x) => proyectar(destino, x, sub));
      else out[k] = r ? proyectar(destino, r, sub) : null;
    }
    return out;
  };
  const aplicar = (f: Fila, data: Fila) => {
    Object.assign(f, data);
    f.updatedAt = new Date(Date.now() + ++n);
    return f;
  };
  const plano = (w: Record<string, unknown>): Fila =>
    Object.fromEntries(Object.entries(w).flatMap(([k, v]) => (esObjeto(v) ? Object.entries(v) : [[k, v]])));
  const tabla = (nombre: string) => ({
    findUnique: async (a: Forma & { where: Record<string, unknown> }) => {
      const f = filas(nombre).find((x) => cumple(nombre, x, a.where));
      return f ? proyectar(nombre, f, a) : null;
    },
    findFirst: async (a: Forma & { where: Record<string, unknown> }) => {
      const f = filas(nombre).find((x) => cumple(nombre, x, a.where));
      return f ? proyectar(nombre, f, a) : null;
    },
    findMany: async (a: Forma & { where?: Record<string, unknown> } = {}) =>
      ordenar(
        filas(nombre).filter((x) => cumple(nombre, x, a.where)),
        a.orderBy,
      ).map((x) => proyectar(nombre, x, a)),
    updateMany: async (a: { where: Record<string, unknown>; data: Fila }) => {
      const hits = filas(nombre).filter((x) => cumple(nombre, x, a.where));
      for (const h of hits) aplicar(h, a.data);
      return { count: hits.length };
    },
    create: async (a: { data: Fila }) => {
      if (filas(nombre).some((x) => x.clave !== undefined && x.clave === a.data.clave)) {
        throw Object.assign(new Error("Único"), { code: "P2002" });
      }
      const f = aplicar({ id: `${nombre}-${++n}` }, a.data);
      filas(nombre).push(f);
      return f;
    },
    deleteMany: async (a: { where: Record<string, unknown> }) => {
      const antes = filas(nombre).length;
      datos[nombre] = filas(nombre).filter((x) => !cumple(nombre, x, a.where));
      return { count: antes - datos[nombre]!.length };
    },
    upsert: async (a: { where: Record<string, unknown>; create: Fila; update: Fila }) => {
      const h = filas(nombre).find((x) => cumple(nombre, x, a.where));
      if (h) return aplicar(h, a.update);
      const f = aplicar({ id: `${nombre}-${++n}`, ...plano(a.where) }, a.create);
      filas(nombre).push(f);
      return f;
    },
  });
  const prisma = {
    docenteCorreccionIa: tabla("docenteCorreccionIa"),
    docenteEntrega: tabla("docenteEntrega"),
    docenteTp: tabla("docenteTp"),
    docenteTpIa: tabla("docenteTpIa"),
    docenteMaterial: tabla("docenteMaterial"),
  };
  return {
    datos,
    faltan,
    prisma,
    vaciar: () => {
      for (const k of Object.keys(datos)) datos[k] = [];
      faltan.clear();
    },
  };
});

vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: B.prisma, Prisma: {} }));

const V = await import("./tp-ia-vista");
const { MAX_MATERIALES_TP } = await import("./tp-ia");

const d = (t: string) => (B.datos[t] ??= []);
const ENTREGADA_AT = new Date("2027-04-10T12:00:00Z");

function propuesta(estados: Record<string, "BIEN" | "MAL" | "INCOMPLETA" | "SIN_RESPUESTA">, extra: Fila = {}) {
  return {
    consignas: Object.entries(estados).map(([consignaId, estado]) => ({
      consignaId,
      transcripcion: "texto",
      dudosas: [],
      estado,
      puntaje: estado === "BIEN" ? 10 : 2,
      comentario: "c",
      cita: null,
      respuestaEsperadaUsada: "r",
      origenRespuesta: "DOCENTE",
    })),
    fueraDelApunte: [{ id: "f1", consignaId: "c1", texto: "Dato extra", veredicto: "CORRECTA", fuente: null }],
    alertas: [{ consignaId: "c1", tipo: "LECTURA", texto: "No se lee bien" }],
    devolucion: "Buen trabajo",
    ...extra,
  };
}

function sembrar() {
  B.vaciar();
  d("docenteCurso").push({ id: "cur-1", workspaceId: "ws-1" }, { id: "cur-9", workspaceId: "ws-2" });
  d("docenteEvaluacion").push({ id: "ev-1", cursoId: "cur-1" }, { id: "ev-9", cursoId: "cur-9" });
  d("docenteTp").push({ id: "tp-1", evaluacionId: "ev-1" }, { id: "tp-9", evaluacionId: "ev-9" });
  for (let i = 1; i <= 5; i++) {
    d("docenteEntrega").push({ id: `en-${i}`, tpId: "tp-1", estado: "ENTREGADA", entregadaAt: ENTREGADA_AT });
  }
  d("docenteEntrega").push({ id: "en-9", tpId: "tp-9", estado: "ENTREGADA", entregadaAt: ENTREGADA_AT });
}

const filaIa = (entregaId: string, extra: Fila = {}) =>
  d("docenteCorreccionIa").push({
    id: `ia-${entregaId}`,
    entregaId,
    estado: "PROPUESTA",
    error: null,
    versionEntrega: ENTREGADA_AT,
    propuesta: propuesta({ c1: "BIEN", c2: "BIEN", c3: "BIEN" }),
    notaIa: 7.6,
    costoUsd: 0.04,
    generadaAt: new Date("2027-04-10T12:05:00Z"),
    decisionesFuera: {},
    ...extra,
  });

beforeEach(() => {
  sembrar();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("iaDeTp", () => {
  it("con 5 propuestas y 4 con la consigna 3 MAL, la marca como falla común", async () => {
    for (let i = 1; i <= 5; i++) {
      filaIa(`en-${i}`, { propuesta: propuesta({ c1: "BIEN", c2: "BIEN", c3: i <= 4 ? "MAL" : "BIEN" }) });
    }
    const r = await V.iaDeTp("tp-1");
    expect(r?.fallaComun).toEqual(["c3"]);
    expect(r?.porEntrega.get("en-1")).toEqual({ estado: "PROPUESTA", alertas: 1, notaIa: 7.6, detenidaPorTope: false });
    expect(r?.porEntrega.has("en-9")).toBe(false);
    expect(r?.costoUsd).toBeCloseTo(0.2);
  });

  it("suma el costo de «Sugerir respuestas» del TP", async () => {
    filaIa("en-1");
    d("docenteTpIa").push({ id: "x", tpId: "tp-1", costoSugerirUsd: 0.5 });
    expect((await V.iaDeTp("tp-1"))?.costoUsd).toBeCloseTo(0.54);
  });

  it("una propuesta de una entrega anterior no cuenta para la falla común ni muestra nota", async () => {
    for (let i = 1; i <= 5; i++) {
      filaIa(`en-${i}`, { propuesta: propuesta({ c3: "MAL" }), versionEntrega: i === 1 ? new Date("2027-01-01") : ENTREGADA_AT });
    }
    const r = await V.iaDeTp("tp-1");
    expect(r?.fallaComun).toEqual([]); // quedan 4: menos que el mínimo de 5
    expect(r?.porEntrega.has("en-1")).toBe(false);
  });

  it("dice si el TP usa la corrección automática y qué entregas se detuvieron por el tope", async () => {
    filaIa("en-1", { estado: "PENDIENTE", costoUsd: 0.6 });
    filaIa("en-2", { estado: "PENDIENTE", costoUsd: 0.6, pedidaPorDocente: true });
    expect((await V.iaDeTp("tp-1"))?.corregirConIa).toBe(false);
    d("docenteTpIa").push({ id: "x", tpId: "tp-1", corregirConIa: true, costoSugerirUsd: 0 });
    const r = await V.iaDeTp("tp-1");
    expect(r?.corregirConIa).toBe(true);
    expect(r?.porEntrega.get("en-1")?.detenidaPorTope).toBe(true);
    expect(r?.porEntrega.get("en-2")?.detenidaPorTope).toBe(false);
  });

  it("sin la tabla (P2021) devuelve null", async () => {
    B.faltan.add("docenteCorreccionIa");
    expect(await V.iaDeTp("tp-1")).toBeNull();
  });
});

describe("iaDeEntrega", () => {
  it("devuelve la propuesta, la nota, las decisiones y vigente", async () => {
    filaIa("en-1", { decisionesFuera: { f1: "SUMA", f2: "OTRA" } });
    const v = await V.iaDeEntrega("en-1");
    expect(v).toMatchObject({
      estado: "PROPUESTA",
      error: null,
      notaIa: 7.6,
      generadaAt: "2027-04-10T12:05:00.000Z",
      decisionesFuera: { f1: "SUMA" },
      costoUsd: 0.04,
      vigente: true,
    });
    expect(v?.propuesta?.devolucion).toBe("Buen trabajo");
  });

  it("vigente: false si la entrega se volvió a entregar después de la propuesta", async () => {
    filaIa("en-1");
    d("docenteEntrega").find((e) => e.id === "en-1")!.entregadaAt = new Date("2027-04-11T09:00:00Z");
    expect((await V.iaDeEntrega("en-1"))?.vigente).toBe(false);
  });

  it("dice si el TP la usa y si se detuvo por el tope", async () => {
    filaIa("en-1", { estado: "PENDIENTE", costoUsd: 0.5 });
    expect(await V.iaDeEntrega("en-1")).toMatchObject({ tpConIa: false, detenidaPorTope: true });
    d("docenteTpIa").push({ id: "x", tpId: "tp-1", corregirConIa: true, costoSugerirUsd: 0 });
    d("docenteCorreccionIa")[0]!.pedidaPorDocente = true;
    expect(await V.iaDeEntrega("en-1")).toMatchObject({ tpConIa: true, detenidaPorTope: false });
  });

  it("sin fila o sin la tabla devuelve null", async () => {
    expect(await V.iaDeEntrega("en-1")).toBeNull();
    B.faltan.add("docenteCorreccionIa");
    expect(await V.iaDeEntrega("en-1")).toBeNull();
  });
});

describe("guardarDecisionesFuera", () => {
  it("guarda sólo decisiones válidas sobre ids de la propuesta", async () => {
    filaIa("en-1");
    await V.guardarDecisionesFuera("en-1", { f1: "RESTA", inventado: "SUMA" });
    expect(d("docenteCorreccionIa")[0]!.decisionesFuera).toEqual({ f1: "RESTA" });
  });

  it("sin la tabla no lanza", async () => {
    B.faltan.add("docenteCorreccionIa");
    await expect(V.guardarDecisionesFuera("en-1", { f1: "SUMA" })).resolves.toBeUndefined();
  });
});

describe("ajustes del TP", () => {
  it("guardarAjustesIaTp de otro espacio devuelve error y no escribe", async () => {
    const r = await V.guardarAjustesIaTp("ws-1", "tp-9", 7, { corregirConIa: true, expectativas: "x", criterios: {} });
    expect(r).toMatchObject({ ok: false });
    expect(d("docenteTpIa")).toEqual([]);
  });

  it("guarda, toma la docente de quien guarda y no la cambia después", async () => {
    expect(
      await V.guardarAjustesIaTp("ws-1", "tp-1", 7, {
        corregirConIa: true,
        expectativas: "  Que comprendan la luz.  ",
        criterios: { ortografiaBaja: true, inventado: true },
      }),
    ).toEqual({ ok: true });
    await V.guardarAjustesIaTp("ws-1", "tp-1", 8, { corregirConIa: false, expectativas: " ", criterios: {} });
    const a = await V.ajustesIaDeTp("ws-1", "tp-1");
    expect(a).toMatchObject({ corregirConIa: false, expectativas: null, criterios: {}, docenteUserId: 7, costoSugerirUsd: 0, materiales: [] });
  });

  it("los criterios guardados sólo tienen claves conocidas", async () => {
    await V.guardarAjustesIaTp("ws-1", "tp-1", 7, { corregirConIa: true, expectativas: null, criterios: { ortografiaBaja: true, inventado: true } });
    expect((await V.ajustesIaDeTp("ws-1", "tp-1"))?.criterios).toEqual({ ortografiaBaja: true });
  });

  it("un TP de fotografía guarda y lee los criterios de fotografía, con su tipo", async () => {
    d("docenteTp").find((t) => t.id === "tp-1")!.tipo = "FOTOGRAFIA";
    await V.guardarAjustesIaTp("ws-1", "tp-1", 7, {
      corregirConIa: true,
      expectativas: null,
      criterios: { edicion: true, ortografiaBaja: true, inventado: true },
    });
    const a = await V.ajustesIaDeTp("ws-1", "tp-1");
    expect(a?.tipo).toBe("FOTOGRAFIA");
    expect(a?.criterios).toEqual({ edicion: true });
  });

  it("sin fila devuelve los valores por defecto; sin la tabla, null", async () => {
    expect(await V.ajustesIaDeTp("ws-1", "tp-1")).toEqual({
      tipo: "ESCRITO",
      corregirConIa: false,
      expectativas: null,
      criterios: {},
      docenteUserId: null,
      costoSugerirUsd: 0,
      materiales: [],
    });
    expect(await V.ajustesIaDeTp("ws-2", "tp-1")).toBeNull();
    B.faltan.add("docenteTpIa");
    expect(await V.ajustesIaDeTp("ws-1", "tp-1")).toBeNull();
    expect(await V.guardarAjustesIaTp("ws-1", "tp-1", 7, { corregirConIa: true, expectativas: null, criterios: {} })).toMatchObject({ ok: false });
  });
});

describe("material del TP", () => {
  const clave = (id: string) => `registro-docente/tp/tp-1/material/${id}.pdf`;
  const material = (id: string, extra: Fila = {}) => ({ titulo: `Cuadernillo ${id}`, clave: clave(id), tipo: "application/pdf", tamano: 1000, paginas: 10, ...extra });

  it("crea en orden y lista sólo los del espacio", async () => {
    const r1 = await V.crearMaterial("ws-1", "tp-1", material("m1"));
    const r2 = await V.crearMaterial("ws-1", "tp-1", material("m2"));
    expect(r1).toMatchObject({ ok: true });
    expect(r2).toMatchObject({ ok: true });
    expect((await V.materialesDeTp("ws-1", "tp-1")).map((m) => [m.titulo, m.orden])).toEqual([["Cuadernillo m1", 1], ["Cuadernillo m2", 2]]);
    expect(await V.materialesDeTp("ws-2", "tp-1")).toEqual([]);
  });

  it("en un TP de otro espacio o con una clave de otro TP, error y no escribe", async () => {
    expect(await V.crearMaterial("ws-2", "tp-1", material("m1"))).toMatchObject({ ok: false });
    expect(await V.crearMaterial("ws-1", "tp-1", material("m1", { clave: "registro-docente/tp/tp-9/material/m1.pdf" }))).toMatchObject({ ok: false });
    expect(d("docenteMaterial")).toEqual([]);
  });

  it("frena al pasar el tope de archivos, de páginas o de peso", async () => {
    for (let i = 0; i < MAX_MATERIALES_TP; i++) await V.crearMaterial("ws-1", "tp-1", material(`m${i}`));
    expect(await V.crearMaterial("ws-1", "tp-1", material("otro"))).toMatchObject({ ok: false });
    B.vaciar();
    sembrar();
    await V.crearMaterial("ws-1", "tp-1", material("a", { paginas: 95 }));
    expect(await V.crearMaterial("ws-1", "tp-1", material("b", { paginas: 6 }))).toMatchObject({ ok: false });
    expect(await V.crearMaterial("ws-1", "tp-1", material("c", { tamano: 15 * 1024 * 1024, paginas: 1 }))).toMatchObject({ ok: false });
    expect(d("docenteMaterial")).toHaveLength(1);
  });

  it("borrar de otro espacio no borra; del propio devuelve la clave", async () => {
    const r = await V.crearMaterial("ws-1", "tp-1", material("m1"));
    if (!r.ok) throw new Error(r.error);
    expect(await V.borrarMaterialDeTp("ws-2", "tp-1", r.material.id)).toMatchObject({ ok: false });
    expect(d("docenteMaterial")).toHaveLength(1);
    expect(await V.borrarMaterialDeTp("ws-1", "tp-1", r.material.id)).toEqual({ ok: true, clave: clave("m1") });
    expect(d("docenteMaterial")).toEqual([]);
  });

  it("ajustesIaDeTp incluye los materiales en orden", async () => {
    await V.crearMaterial("ws-1", "tp-1", material("m1"));
    expect((await V.ajustesIaDeTp("ws-1", "tp-1"))?.materiales.map((m) => m.clave)).toEqual([clave("m1")]);
  });
});
