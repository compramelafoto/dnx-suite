import { beforeEach, describe, expect, it, vi } from "vitest";

type Fila = Record<string, unknown>;

/**
 * Base simulada en memoria, como la de `tp-servidor.test.ts`. Entiende los filtros por relación
 * (corrección → entrega → tp → evaluación → curso), `orderBy` de un campo y `take`.
 */
const B = vi.hoisted(() => {
  const datos: Record<string, Fila[]> = {};
  let n = 0;
  const DB_NULL = { __dbNull: true };
  const RELACIONES: Record<string, Record<string, [string, string, "padre" | "hijo"]>> = {
    docenteCorreccion: { entrega: ["docenteEntrega", "entregaId", "padre"] },
    docenteEntrega: {
      tp: ["docenteTp", "tpId", "padre"],
      estudiante: ["docenteEstudiante", "estudianteId", "padre"],
      correccionIa: ["docenteCorreccionIa", "entregaId", "hijo"],
      correccion: ["docenteCorreccion", "entregaId", "hijo"],
    },
    docenteTp: { evaluacion: ["docenteEvaluacion", "evaluacionId", "padre"] },
    docenteEvaluacion: { curso: ["docenteCurso", "cursoId", "padre"] },
  };
  const HIJOS: Record<string, Record<string, [string, string]>> = {
    docenteTp: { consignas: ["docenteTpConsigna", "tpId"] },
    docenteEntrega: { archivos: ["docenteEntregaArchivo", "entregaId"] },
  };
  const esObjeto = (v: unknown): v is Record<string, unknown> =>
    typeof v === "object" && v !== null && !(v instanceof Date) && !Array.isArray(v);
  const relacionado = (tabla: string, f: Fila, campo: string): Fila | null => {
    const [destino, fk, lado] = RELACIONES[tabla]![campo]!;
    if (lado === "padre") return (datos[destino] ?? []).find((x) => x.id === f[fk]) ?? null;
    return (datos[destino] ?? []).find((x) => x[fk] === f.id) ?? null;
  };
  const cumple = (tabla: string, f: Fila, w: Record<string, unknown> = {}): boolean =>
    Object.entries(w).every(([k, v]) => {
      if (RELACIONES[tabla]?.[k]) {
        const r = relacionado(tabla, f, k);
        return r !== null && cumple(RELACIONES[tabla]![k]![0], r, v as Record<string, unknown>);
      }
      if (esObjeto(v) && "in" in v) return (v.in as unknown[]).includes(f[k]);
      if (esObjeto(v) && "not" in v) {
        if (v.not === DB_NULL) return f[k] !== null && f[k] !== undefined;
        return (f[k] ?? null) !== (v.not ?? null);
      }
      if (esObjeto(v)) return cumple(tabla, f, v); // clave compuesta
      if (v instanceof Date) return f[k] instanceof Date && f[k].getTime() === v.getTime();
      return (f[k] ?? null) === (v ?? null);
    });
  const conInclude = (tabla: string, f: Fila, include?: Record<string, unknown>): Fila => {
    if (!include) return { ...f };
    const out = { ...f };
    for (const [k, v] of Object.entries(include)) {
      if (HIJOS[tabla]?.[k]) {
        const [destino, fk] = HIJOS[tabla]![k]!;
        out[k] = (datos[destino] ?? []).filter((x) => x[fk] === f.id).map((x) => ({ ...x }));
        continue;
      }
      if (!RELACIONES[tabla]?.[k]) throw new Error(`include no simulado: ${tabla}.${k}`);
      const r = relacionado(tabla, f, k);
      out[k] = r && esObjeto(v) && esObjeto(v.include) ? conInclude(RELACIONES[tabla]![k]![0], r, v.include) : r ? { ...r } : null;
    }
    return out;
  };
  const elegir = (f: Fila, select?: Record<string, boolean>): Fila =>
    select ? Object.fromEntries(Object.keys(select).map((k) => [k, f[k]])) : f;
  const plano = (w: Record<string, unknown>): Fila =>
    Object.fromEntries(Object.entries(w).flatMap(([k, v]) => (esObjeto(v) ? Object.entries(v) : [[k, v]])));
  const ordenar = (filas: Fila[], orderBy?: Record<string, "asc" | "desc">): Fila[] => {
    if (!orderBy) return filas;
    const [campo, dir] = Object.entries(orderBy)[0]!;
    const val = (x: Fila) => (x[campo] instanceof Date ? (x[campo] as Date).getTime() : (x[campo] as number));
    return [...filas].sort((a, b) => (dir === "asc" ? val(a) - val(b) : val(b) - val(a)));
  };
  const tabla = (nombre: string) => {
    datos[nombre] ??= [];
    const t = () => datos[nombre]!;
    return {
      findUnique: async (a: { where: Record<string, unknown>; include?: Record<string, unknown> }) => {
        const f = t().find((x) => cumple(nombre, x, a.where));
        return f ? conInclude(nombre, f, a.include) : null;
      },
      findFirst: async (a: { where: Record<string, unknown>; include?: Record<string, unknown> }) => {
        const f = t().find((x) => cumple(nombre, x, a.where));
        return f ? conInclude(nombre, f, a.include) : null;
      },
      findMany: async (
        a: {
          where?: Record<string, unknown>;
          include?: Record<string, unknown>;
          select?: Record<string, boolean>;
          orderBy?: Record<string, "asc" | "desc">;
          take?: number;
        } = {},
      ) =>
        ordenar(
          t().filter((x) => cumple(nombre, x, a.where)),
          a.orderBy,
        )
          .slice(0, a.take ?? Infinity)
          .map((x) => elegir(conInclude(nombre, x, a.include), a.select)),
      count: async (a: { where?: Record<string, unknown> } = {}) => t().filter((x) => cumple(nombre, x, a.where)).length,
      create: async (a: { data: Fila }) => {
        const f = { id: `${nombre}-${++n}`, createdAt: new Date(Date.UTC(2027, 0, 1) + n), ...a.data };
        t().push(f);
        return f;
      },
      update: async (a: { where: Record<string, unknown>; data: Fila }) => {
        const h = t().find((x) => cumple(nombre, x, a.where));
        if (!h) throw new Error(`update sin fila: ${nombre}`);
        return Object.assign(h, a.data);
      },
      updateMany: async (a: { where: Record<string, unknown>; data: Fila }) => {
        const hits = t().filter((x) => cumple(nombre, x, a.where));
        for (const h of hits) Object.assign(h, a.data);
        return { count: hits.length };
      },
      deleteMany: async (a: { where: Record<string, unknown> }) => {
        const antes = t().length;
        datos[nombre] = t().filter((x) => !cumple(nombre, x, a.where));
        return { count: antes - datos[nombre]!.length };
      },
      upsert: async (a: { where: Record<string, unknown>; create: Fila; update: Fila }) => {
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
    docenteCorreccionIa: tabla("docenteCorreccionIa"),
    docentePreferenciaIa: tabla("docentePreferenciaIa"),
    docenteReglaIa: tabla("docenteReglaIa"),
  };
  class Decimal {
    constructor(private v: number) {}
    toString() {
      return String(this.v);
    }
  }
  return {
    datos,
    prisma,
    Decimal,
    DB_NULL,
    vaciar: () => {
      for (const k of Object.keys(datos)) datos[k] = [];
    },
  };
});

vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: B.prisma, Prisma: { Decimal: B.Decimal, DbNull: B.DB_NULL } }));

import {
  agregarRegla,
  ocultarNombre,
  borrarRegla,
  diferenciaConIa,
  editarRegla,
  ejemplosPara,
  elegirEjemplos,
  guardarPreferencias,
  preferenciasDe,
  reglasDe,
  registrarDiferencia,
  similitud,
  textoDeFotosEjemplo,
  type CandidatoEjemplo,
} from "./tp-ia-aprendizaje";
import {
  CRITERIOS_GENERALES_FOTO_POR_DEFECTO,
  CRITERIOS_GENERALES_POR_DEFECTO,
  MAX_CARACTERES_RESPUESTA_EJEMPLO,
  MAX_REGLAS,
  resolverCriterios,
  resolverCriteriosDe,
} from "./tp-ia";
import type { PropuestaIa } from "./tp-ia-respuesta";

beforeEach(() => B.vaciar());

// ── Puras ────────────────────────────────────────────────────────────────

describe("similitud", () => {
  it("compara palabras de 4 letras o más, sin tildes ni mayúsculas", () => {
    expect(similitud("La Revolución de Mayo", "revolucion mayo")).toBe(1);
    expect(similitud("¿Qué causó la Revolución?", "Causas de la guerra")).toBe(0);
    expect(similitud("", "")).toBe(0);
    expect(similitud("causas revolución mayo", "causas revolución francesa")).toBeCloseTo(2 / 4);
  });
});

describe("ocultarNombre", () => {
  it("palabra entera, sin importar mayúsculas ni tildes; ignora partes de menos de 3 letras", () => {
    const est = { nombre: "María José", apellido: "De la Fuente" };
    expect(ocultarNombre("Bien, maria jose. FUENTE: el de la clase. Mariano no.", est)).toBe(
      "Bien, [nombre] [nombre]. [nombre]: el de la clase. Mariano no.",
    );
  });
});

describe("elegirEjemplos", () => {
  const cand = (consignaId: string, consignaTexto: string, dia: number, respuesta = `resp ${consignaId} ${dia}`): CandidatoEjemplo => ({
    consignaId,
    consignaTexto,
    respuesta,
    puntaje: 7,
    comentario: "Bien",
    aprobadaAt: new Date(Date.UTC(2027, 2, dia)),
  });

  it("primero dos de la misma consigna (las más nuevas) y completa con parecidas", () => {
    const objetivo = [
      { consignaId: "c1", texto: "Explicá las causas de la Revolución de Mayo" },
      { consignaId: "c2", texto: "Describí el cabildo abierto de 1810" },
    ];
    const misma = [cand("c1", "Explicá las causas de la Revolución de Mayo", 1), cand("c1", "x", 5), cand("c1", "x", 3)];
    const parecidas = [1, 2, 3, 4, 5].map((d) => cand(`p${d}`, "Describí el cabildo abierto del 22 de mayo de 1810", d));
    const r = elegirEjemplos([...parecidas, ...misma], objetivo);
    expect(r.map((e) => e.respuesta)).toEqual(["resp c1 5", "resp c1 3", "resp p5 5", "resp p4 4"]);
  });

  it("una candidata con similitud menor a 0,2 no entra", () => {
    const r = elegirEjemplos([cand("otra", "La fotosíntesis de las plantas verdes", 1)], [
      { consignaId: "c1", texto: "Explicá las causas de la Revolución de Mayo" },
    ]);
    expect(r).toEqual([]);
  });

  it("recorta la respuesta a 600 caracteres y el comentario a 300", () => {
    const larga = { ...cand("c1", "x", 1, "a".repeat(900)), comentario: "b".repeat(500) };
    const [e] = elegirEjemplos([larga], [{ consignaId: "c1", texto: "y" }]);
    expect(e!.respuesta).toHaveLength(600);
    expect(e!.comentario).toHaveLength(300);
  });

  it("no pasa de 8 en total", () => {
    const objetivo = [1, 2, 3, 4, 5].map((i) => ({ consignaId: `c${i}`, texto: `t${i}` }));
    const todos = objetivo.flatMap((o) => [cand(o.consignaId, "x", 1), cand(o.consignaId, "x", 2), cand(o.consignaId, "x", 3)]);
    expect(elegirEjemplos(todos, objetivo)).toHaveLength(8);
  });
});

const propuesta: PropuestaIa = {
  consignas: [
    { consignaId: "c1", transcripcion: "t1", dudosas: [], estado: "BIEN", puntaje: 8, comentario: "Muy bien explicado.", cita: null, respuestaEsperadaUsada: "r", origenRespuesta: "DOCENTE" },
    { consignaId: "c2", transcripcion: "t2", dudosas: [], estado: "INCOMPLETA", puntaje: 6.5, comentario: "Falta una causa.", cita: null, respuestaEsperadaUsada: "r", origenRespuesta: "MATERIAL" },
  ],
  fueraDelApunte: [],
  alertas: [],
  devolucion: "Buen trabajo, revisá la consigna 2.",
};

describe("diferenciaConIa", () => {
  const igual = {
    puntajes: { c1: { puntaje: 8, comentario: "Muy bien explicado." }, c2: { puntaje: 6.5, comentario: "Falta una causa." } },
    nota: 7.25,
    devolucion: "Buen trabajo, revisá la consigna 2.",
  };

  it("aprobada igual a la propuesta: sin cambios", () => {
    const d = diferenciaConIa(propuesta, 7.25, igual);
    expect(d.sinCambios).toBe(true);
    expect(d.difNota).toBe(0);
    expect(d.devolucionReescrita).toBe(false);
    expect(d.consignas.c1).toEqual({ difPuntaje: 0, comentarioCambiado: false });
  });

  it("la docente sube 1 punto la consigna 2", () => {
    const d = diferenciaConIa(propuesta, 7.25, { ...igual, puntajes: { ...igual.puntajes, c2: { puntaje: 7.5, comentario: "Falta una causa." } }, nota: 7.75 });
    expect(d.consignas.c2!.difPuntaje).toBe(1);
    expect(d.difNota).toBe(0.5);
    expect(d.sinCambios).toBe(false);
  });

  it("un espacio de más en la devolución no cuenta como reescrita", () => {
    const d = diferenciaConIa(propuesta, 7.25, { ...igual, devolucion: "  Buen trabajo,  revisá la consigna 2. " });
    expect(d.devolucionReescrita).toBe(false);
    expect(d.sinCambios).toBe(true);
  });

  it("comentario cambiado o puntaje borrado cuentan como cambio", () => {
    const d = diferenciaConIa(propuesta, 7.25, { ...igual, puntajes: { c1: { puntaje: null, comentario: "Otra cosa." }, c2: igual.puntajes.c2 } });
    expect(d.consignas.c1).toEqual({ difPuntaje: null, comentarioCambiado: true });
    expect(d.sinCambios).toBe(false);
  });
});

// ── Servidor ─────────────────────────────────────────────────────────────

let seq = 0;
function sembrarCorreccion(o: {
  workspaceId: string;
  materia: string;
  aprobadaPor: number;
  dia: number;
  conPropuesta?: boolean;
  aprobada?: boolean;
  /** La propuesta se hizo sobre una entrega anterior (antes de volver a entregar). */
  vieja?: boolean;
  comentario?: string;
}) {
  const id = `x${++seq}`;
  B.datos.docenteCurso!.push({ id: `curso-${id}`, workspaceId: o.workspaceId, materia: o.materia });
  B.datos.docenteEstudiante!.push({
    id: `est-${id}`,
    workspaceId: o.workspaceId,
    cursoId: `curso-${id}`,
    apellido: "Zabaleta",
    nombre: "Martina",
    dni: "45123987",
    notaPrivada: "Situación familiar delicada",
  });
  B.datos.docenteEvaluacion!.push({ id: `ev-${id}`, cursoId: `curso-${id}` });
  // Como en la base: la columna `tipo` es NOT NULL con valor por defecto ESCRITO.
  B.datos.docenteTp!.push({ id: `tp-${id}`, evaluacionId: `ev-${id}`, tipo: "ESCRITO" });
  B.datos.docenteTpConsigna!.push({ id: `c1-${id}`, tpId: `tp-${id}`, orden: 1, texto: "Explicá las causas de la Revolución de Mayo", peso: 100 });
  const entregadaAt = new Date(Date.UTC(2027, 1, o.dia, 12));
  B.datos.docenteEntrega!.push({ id: `ent-${id}`, tpId: `tp-${id}`, estudianteId: `est-${id}`, entregadaAt });
  B.datos.docenteCorreccion!.push({
    id: `cor-${id}`,
    entregaId: `ent-${id}`,
    puntajes: { [`c1-${id}`]: { puntaje: 9, comentario: o.comentario ?? `Comentario de ${id}` } },
    notaSugerida: new B.Decimal(9),
    notaFinal: null,
    devolucion: "Bien",
    aprobadaAt: o.aprobada === false ? null : new Date(Date.UTC(2027, 2, o.dia)),
    aprobadaPorUserId: o.aprobada === false ? null : o.aprobadaPor,
  });
  B.datos.docenteCorreccionIa!.push({
    id: `ia-${id}`,
    entregaId: `ent-${id}`,
    estado: "PROPUESTA",
    notaIa: new B.Decimal(8),
    versionEntrega: o.vieja ? new Date(entregadaAt.getTime() - 86_400_000) : new Date(entregadaAt),
    propuesta:
      o.conPropuesta === false
        ? null
        : {
            ...propuesta,
            consignas: [{ ...propuesta.consignas[0]!, consignaId: `c1-${id}`, transcripcion: `Transcripción de ${id}: [nombre] dijo…` }],
          },
  });
  return id;
}

describe("ejemplosPara", () => {
  it("sólo las correcciones de esa docente, en su espacio y su materia; nunca la excluida ni datos del estudiante", async () => {
    const propia1 = sembrarCorreccion({ workspaceId: "w1", materia: "Historia", aprobadaPor: 1, dia: 1 });
    const propia2 = sembrarCorreccion({ workspaceId: "w1", materia: "Historia", aprobadaPor: 1, dia: 2 });
    const excluida = sembrarCorreccion({ workspaceId: "w1", materia: "Historia", aprobadaPor: 1, dia: 3 });
    const deOtra = sembrarCorreccion({ workspaceId: "w1", materia: "Historia", aprobadaPor: 2, dia: 4 });
    const otraMateria = sembrarCorreccion({ workspaceId: "w1", materia: "Geografía", aprobadaPor: 1, dia: 5 });
    const otroEspacio = sembrarCorreccion({ workspaceId: "w2", materia: "Historia", aprobadaPor: 1, dia: 6 });
    const sinPropuesta = sembrarCorreccion({ workspaceId: "w1", materia: "Historia", aprobadaPor: 1, dia: 7, conPropuesta: false });
    const sinAprobar = sembrarCorreccion({ workspaceId: "w1", materia: "Historia", aprobadaPor: 1, dia: 8, aprobada: false });

    const r = await ejemplosPara({
      workspaceId: "w1",
      docenteUserId: 1,
      materia: "Historia",
      excluirEntregaId: `ent-${excluida}`,
      objetivo: [{ consignaId: "nueva", texto: "Explicá las causas de la Revolución de Mayo" }],
    });

    const texto = JSON.stringify(r);
    expect(r.map((e) => e.respuesta).sort()).toEqual([`Transcripción de ${propia1}: [nombre] dijo…`, `Transcripción de ${propia2}: [nombre] dijo…`].sort());
    for (const otro of [excluida, deOtra, otraMateria, otroEspacio, sinPropuesta, sinAprobar]) expect(texto).not.toContain(`de ${otro}`);
    expect(r[0]).toMatchObject({ puntaje: 9, consignaTexto: "Explicá las causas de la Revolución de Mayo" });
    expect(r.find((e) => e.respuesta.includes(propia2))!.comentario).toBe(`Comentario de ${propia2}`);
    expect(texto).not.toContain("Zabaleta");
    expect(texto).not.toContain("Martina");
    expect(texto).not.toContain("45123987");
    expect(texto).not.toContain("Situación familiar");
    expect(texto).not.toMatch(/ent-|est-|cor-|ia-x/);
  });

  it("una propuesta de una entrega anterior (antes de volver a entregar) no se usa", async () => {
    const vieja = sembrarCorreccion({ workspaceId: "w1", materia: "Historia", aprobadaPor: 1, dia: 1, vieja: true });
    const vigente = sembrarCorreccion({ workspaceId: "w1", materia: "Historia", aprobadaPor: 1, dia: 2 });
    const r = await ejemplosPara({ workspaceId: "w1", docenteUserId: 1, materia: "Historia", excluirEntregaId: "nada", objetivo: [{ consignaId: "n", texto: "Explicá las causas de la Revolución de Mayo" }] });
    expect(r.map((e) => e.respuesta)).toEqual([`Transcripción de ${vigente}: [nombre] dijo…`]);
    expect(JSON.stringify(r)).not.toContain(`de ${vieja}`);
  });

  it("el nombre del estudiante en el comentario de la docente se cambia por [nombre]", async () => {
    sembrarCorreccion({ workspaceId: "w1", materia: "Historia", aprobadaPor: 1, dia: 1, comentario: "Muy bien, MARTÍNA. Zabaléta explicó bien; martinamente no cuenta." });
    const [e] = await ejemplosPara({ workspaceId: "w1", docenteUserId: 1, materia: "Historia", excluirEntregaId: "nada", objetivo: [{ consignaId: "n", texto: "Explicá las causas de la Revolución de Mayo" }] });
    expect(e!.comentario).toBe("Muy bien, [nombre]. [nombre] explicó bien; martinamente no cuenta.");
  });

  it("un ejemplo sin puntaje aprobado en esa consigna no se usa", async () => {
    const id = sembrarCorreccion({ workspaceId: "w1", materia: "Historia", aprobadaPor: 1, dia: 1 });
    B.datos.docenteCorreccion![0]!.puntajes = { [`c1-${id}`]: { puntaje: null, comentario: "x" } };
    const r = await ejemplosPara({ workspaceId: "w1", docenteUserId: 1, materia: "Historia", excluirEntregaId: "nada", objetivo: [{ consignaId: `c1-${id}`, texto: "y" }] });
    expect(r).toEqual([]);
  });
});

/** Una corrección aprobada de un TP de fotografía: la propuesta no trae transcripción. */
function sembrarCorreccionFoto(o: { workspaceId: string; materia: string; aprobadaPor: number; dia: number; fotos?: Fila[] }) {
  const id = sembrarCorreccion(o);
  B.datos.docenteTp!.find((x) => x.id === `tp-${id}`)!.tipo = "FOTOGRAFIA";
  const ia = B.datos.docenteCorreccionIa!.find((x) => x.id === `ia-${id}`)!;
  const p = ia.propuesta as PropuestaIa;
  ia.propuesta = { ...p, consignas: p.consignas.map((c) => ({ ...c, transcripcion: "" })) };
  const fotos = o.fotos ?? [
    {
      epigrafe: "Retrato de Martina al sol",
      datosToma: { tiempo: "1/250 s", diafragma: "f/8", iso: 200, focal: "50 mm", camara: "Canon EOS R6", latitud: "-32,9" },
      datosTomaAlumno: null,
    },
    { epigrafe: null, datosToma: null, datosTomaAlumno: { tiempo: "1/15", diafragma: "f/22" } },
  ];
  fotos.forEach((f, i) => B.datos.docenteEntregaArchivo!.push({ id: `arch-${id}-${i}`, entregaId: `ent-${id}`, orden: i + 1, clave: `k-${id}-${i}`, ...f }));
  return id;
}

describe("ejemplosPara: TP de fotografía", () => {
  const objetivo = [{ consignaId: "n", texto: "Explicá las causas de la Revolución de Mayo" }];

  it("con FOTOGRAFIA filtra por tipo y espacio, sin materia", async () => {
    const espia = vi.spyOn(B.prisma.docenteCorreccion, "findMany");
    try {
      await ejemplosPara({ workspaceId: "w1", docenteUserId: 1, materia: "Taller", excluirEntregaId: "nada", objetivo, tipo: "FOTOGRAFIA" });
      const where = espia.mock.calls[0]![0]!.where as { entrega: { tp: unknown } };
      expect(where.entrega.tp).toEqual({ tipo: "FOTOGRAFIA", evaluacion: { curso: { workspaceId: "w1" } } });
    } finally {
      espia.mockRestore();
    }
  });

  it("sin tipo (o ESCRITO) filtra espacio y materia, y sólo TP escritos", async () => {
    const espia = vi.spyOn(B.prisma.docenteCorreccion, "findMany");
    try {
      await ejemplosPara({ workspaceId: "w1", docenteUserId: 1, materia: "Historia", excluirEntregaId: "nada", objetivo });
      const args = espia.mock.calls[0]![0]!;
      expect((args.where as { entrega: { tp: unknown } }).entrega.tp).toEqual({ tipo: "ESCRITO", evaluacion: { curso: { workspaceId: "w1", materia: "Historia" } } });
      expect(JSON.stringify(args.include)).not.toContain("archivos");
    } finally {
      espia.mockRestore();
    }
  });

  it("el modo escrito nunca toma una propuesta de fotografía de la misma materia", async () => {
    const escrito = sembrarCorreccion({ workspaceId: "w1", materia: "Historia", aprobadaPor: 1, dia: 1 });
    const foto = sembrarCorreccionFoto({ workspaceId: "w1", materia: "Historia", aprobadaPor: 1, dia: 2 });
    // Aunque la propuesta de fotografía trajera texto en la transcripción, no tiene que entrar.
    const ia = B.datos.docenteCorreccionIa!.find((x) => x.id === `ia-${foto}`)!;
    const p = ia.propuesta as PropuestaIa;
    ia.propuesta = { ...p, consignas: p.consignas.map((c) => ({ ...c, transcripcion: `Transcripción de ${foto}` })) };
    for (const tipo of [undefined, "ESCRITO" as const]) {
      const r = await ejemplosPara({ workspaceId: "w1", docenteUserId: 1, materia: "Historia", excluirEntregaId: "nada", objetivo, tipo });
      const texto = JSON.stringify(r);
      expect(texto).toContain(`de ${escrito}`);
      expect(texto).not.toContain(`de ${foto}`);
    }
  });

  it("la respuesta es el texto de las fotos (epígrafes y datos de toma), sin el nombre ni el GPS", async () => {
    const foto = sembrarCorreccionFoto({ workspaceId: "w1", materia: "Taller A", aprobadaPor: 1, dia: 1 });
    const escrito = sembrarCorreccion({ workspaceId: "w1", materia: "Historia", aprobadaPor: 1, dia: 2 });
    const otroEspacio = sembrarCorreccionFoto({ workspaceId: "w2", materia: "Taller A", aprobadaPor: 1, dia: 3 });

    const r = await ejemplosPara({ workspaceId: "w1", docenteUserId: 1, materia: "Otra materia", excluirEntregaId: "nada", objetivo, tipo: "FOTOGRAFIA" });
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ puntaje: 9, comentario: `Comentario de ${foto}` });
    const { respuesta } = r[0]!;
    expect(respuesta).toContain("Foto 1");
    expect(respuesta).toContain("«Retrato de [nombre] al sol»");
    expect(respuesta).toContain("1/250 s");
    expect(respuesta).toContain("f/8");
    expect(respuesta).toContain("Foto 2");
    expect(respuesta).toContain("1/15");
    const texto = JSON.stringify(r);
    for (const prohibido of ["Martina", "-32,9", `de ${escrito}`, `de ${otroEspacio}`]) expect(texto).not.toContain(prohibido);
  });

  it("el texto de las fotos se recorta al largo máximo de un ejemplo", async () => {
    const fotos = Array.from({ length: 12 }, (_, i) => ({
      epigrafe: `Epígrafe largo número ${i} `.repeat(8),
      datosToma: { tiempo: "1/250 s", diafragma: "f/8", iso: 200 },
      datosTomaAlumno: null,
    }));
    sembrarCorreccionFoto({ workspaceId: "w1", materia: "Taller", aprobadaPor: 1, dia: 1, fotos });
    const [e] = await ejemplosPara({ workspaceId: "w1", docenteUserId: 1, materia: "Taller", excluirEntregaId: "nada", objetivo, tipo: "FOTOGRAFIA" });
    expect(e!.respuesta.length).toBeLessThanOrEqual(MAX_CARACTERES_RESPUESTA_EJEMPLO);
  });
});

describe("ejemplosPara: primero tapar el nombre, después recortar", () => {
  it("si el corte cae en medio del nombre, no queda un pedazo del nombre a la vista", async () => {
    // Relleno para que «Martina» empiece 3 caracteres antes del corte: recortar primero dejaría «Mar…».
    const armar = (relleno: number) => [{ epigrafe: `${"x".repeat(relleno)} Martina`, datosToma: null, datosTomaAlumno: null }];
    const inicio = (relleno: number) => textoDeFotosEjemplo(armar(relleno)).indexOf("Martina");
    const corte = MAX_CARACTERES_RESPUESTA_EJEMPLO - 1;
    let relleno = 1;
    while (inicio(relleno) < corte - 3) relleno++;
    expect(inicio(relleno)).toBe(corte - 3);
    sembrarCorreccionFoto({ workspaceId: "w1", materia: "Taller", aprobadaPor: 1, dia: 1, fotos: armar(relleno) });
    const objetivo = [{ consignaId: "n", texto: "Explicá las causas de la Revolución de Mayo" }];
    const [e] = await ejemplosPara({ workspaceId: "w1", docenteUserId: 1, materia: "Taller", excluirEntregaId: "nada", objetivo, tipo: "FOTOGRAFIA" });
    expect(e!.respuesta.length).toBeLessThanOrEqual(MAX_CARACTERES_RESPUESTA_EJEMPLO);
    expect(e!.respuesta).not.toMatch(/Mar…$/);
    expect(e!.respuesta).not.toContain("Mar");
  });
});

describe("reglas", () => {
  it("la docente 2 no ve las reglas de la docente 1", async () => {
    expect(await agregarRegla("w1", 1, "Historia", "  No bajar por ortografía en 1° año.  ")).toEqual({ ok: true });
    expect(await reglasDe("w1", 1, "Historia")).toEqual([{ id: expect.any(String), texto: "No bajar por ortografía en 1° año." }]);
    expect(await reglasDe("w1", 2, "Historia")).toEqual([]);
    expect(await reglasDe("w2", 1, "Historia")).toEqual([]);
    expect(await reglasDe("w1", 1, "Geografía")).toEqual([]);
  });

  it("vacía, larga o pasar el tope: error en palabras", async () => {
    expect(await agregarRegla("w1", 1, "Historia", "   ")).toMatchObject({ ok: false });
    expect(await agregarRegla("w1", 1, "Historia", "a".repeat(301))).toMatchObject({ ok: false });
    for (let i = 0; i < MAX_REGLAS; i++) expect(await agregarRegla("w1", 1, "Historia", `Regla ${i}`)).toEqual({ ok: true });
    const r = await agregarRegla("w1", 1, "Historia", "Una más");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/30/);
    // Otra docente todavía puede.
    expect(await agregarRegla("w1", 2, "Historia", "La mía")).toEqual({ ok: true });
  });

  it("editar y borrar sólo tocan las propias", async () => {
    await agregarRegla("w1", 1, "Historia", "Original");
    const [regla] = await reglasDe("w1", 1, "Historia");
    expect(await editarRegla("w1", 2, regla!.id, "Ajena")).toMatchObject({ ok: false });
    expect(await editarRegla("w1", 1, regla!.id, "")).toMatchObject({ ok: false });
    expect(await editarRegla("w1", 1, regla!.id, "Cambiada")).toEqual({ ok: true });
    await borrarRegla("w1", 2, regla!.id);
    expect(await reglasDe("w1", 1, "Historia")).toEqual([{ id: regla!.id, texto: "Cambiada" }]);
    await borrarRegla("w1", 1, regla!.id);
    expect(await reglasDe("w1", 1, "Historia")).toEqual([]);
  });
});

describe("preferencias", () => {
  it("sin fila: los valores por defecto", async () => {
    expect(await preferenciasDe("w1", 1)).toEqual({
      criterios: resolverCriterios(null, null),
      criteriosGenerales: CRITERIOS_GENERALES_POR_DEFECTO,
    });
  });

  it("guardadas por docente y espacio; ignora claves desconocidas", async () => {
    await guardarPreferencias("w1", 1, { criterios: { ortografiaBaja: true, inventada: true }, criteriosGenerales: "  Escala de 1 a 10.  " });
    const p = await preferenciasDe("w1", 1);
    expect(p.criterios.ortografiaBaja).toBe(true);
    expect(p.criteriosGenerales).toBe("Escala de 1 a 10.");
    expect(JSON.stringify(B.datos.docentePreferenciaIa)).not.toContain("inventada");
    expect((await preferenciasDe("w1", 2)).criterios.ortografiaBaja).toBe(false);
    expect((await preferenciasDe("w2", 1)).criteriosGenerales).toBe(CRITERIOS_GENERALES_POR_DEFECTO);
    await guardarPreferencias("w1", 1, { criterios: {}, criteriosGenerales: null });
    expect((await preferenciasDe("w1", 1)).criteriosGenerales).toBe(CRITERIOS_GENERALES_POR_DEFECTO);
  });
});

describe("registrarDiferencia", () => {
  it("guarda la diferencia cuando hay propuesta y corrección aprobada", async () => {
    const id = sembrarCorreccion({ workspaceId: "w1", materia: "Historia", aprobadaPor: 1, dia: 1 });
    await registrarDiferencia(`ent-${id}`);
    const d = B.datos.docenteCorreccionIa![0]!.diferencia as { difNota: number; consignas: Record<string, { difPuntaje: number }> };
    expect(d.difNota).toBe(1);
    expect(d.consignas[`c1-${id}`]!.difPuntaje).toBe(1);
  });

  it("sin aprobar, sin propuesta o con una propuesta de una entrega anterior no guarda nada", async () => {
    const a = sembrarCorreccion({ workspaceId: "w1", materia: "Historia", aprobadaPor: 1, dia: 1, aprobada: false });
    const vieja = sembrarCorreccion({ workspaceId: "w1", materia: "Historia", aprobadaPor: 1, dia: 1, vieja: true });
    await registrarDiferencia(`ent-${vieja}`);
    const b = sembrarCorreccion({ workspaceId: "w1", materia: "Historia", aprobadaPor: 1, dia: 1, conPropuesta: false });
    await registrarDiferencia(`ent-${a}`);
    await registrarDiferencia(`ent-${b}`);
    await registrarDiferencia("no-existe");
    expect(B.datos.docenteCorreccionIa!.every((f) => f.diferencia === undefined)).toBe(true);
  });

  it("no lanza nunca: anota en consola y sigue", async () => {
    const id = sembrarCorreccion({ workspaceId: "w1", materia: "Historia", aprobadaPor: 1, dia: 1 });
    const espia = vi.spyOn(console, "error").mockImplementation(() => {});
    const orig = B.prisma.docenteCorreccionIa.update;
    B.prisma.docenteCorreccionIa.update = async () => {
      throw new Error("se cayó la base");
    };
    try {
      await expect(registrarDiferencia(`ent-${id}`)).resolves.toBeUndefined();
      expect(espia).toHaveBeenCalled();
    } finally {
      B.prisma.docenteCorreccionIa.update = orig;
      espia.mockRestore();
    }
  });

  it("sin la tabla (P2021) sólo avisa con console.warn, no con console.error", async () => {
    const id = sembrarCorreccion({ workspaceId: "w1", materia: "Historia", aprobadaPor: 1, dia: 1 });
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const orig = B.prisma.docenteCorreccionIa.update;
    B.prisma.docenteCorreccionIa.update = async () => {
      throw Object.assign(new Error("La tabla no existe"), { code: "P2021" });
    };
    try {
      await expect(registrarDiferencia(`ent-${id}`)).resolves.toBeUndefined();
      expect(warn).toHaveBeenCalled();
      expect(error).not.toHaveBeenCalled();
    } finally {
      B.prisma.docenteCorreccionIa.update = orig;
      error.mockRestore();
      warn.mockRestore();
    }
  });
});

describe("por tipo de TP", () => {
  it("preferenciasDe de FOTOGRAFIA sin fila devuelve los criterios y el texto del modo fotografía", async () => {
    expect(await preferenciasDe("w1", 1, "FOTOGRAFIA")).toEqual({
      criterios: resolverCriteriosDe("FOTOGRAFIA", null, null),
      criteriosGenerales: CRITERIOS_GENERALES_FOTO_POR_DEFECTO,
    });
  });

  it("las preferencias de cada tipo son independientes", async () => {
    await guardarPreferencias("w1", 1, { criterios: { ortografiaBaja: true }, criteriosGenerales: "Escrito." });
    await guardarPreferencias("w1", 1, { criterios: { edicion: true, ortografiaBaja: true }, criteriosGenerales: "Foto." }, "FOTOGRAFIA");
    const e = await preferenciasDe("w1", 1);
    const f = await preferenciasDe("w1", 1, "FOTOGRAFIA");
    expect(e.criteriosGenerales).toBe("Escrito.");
    expect(e.criterios.ortografiaBaja).toBe(true);
    expect(f.criteriosGenerales).toBe("Foto.");
    expect(f.criterios).toEqual({ ...resolverCriteriosDe("FOTOGRAFIA", null, null), edicion: true });
    expect(B.datos.docentePreferenciaIa).toHaveLength(2);
    expect(B.datos.docentePreferenciaIa!.map((x) => x.tipo).sort()).toEqual(["ESCRITO", "FOTOGRAFIA"]);
  });

  it("reglasDe sin tipo sigue pidiendo materia y tipo ESCRITO", async () => {
    const orig = B.prisma.docenteReglaIa.findMany;
    const espia = vi.fn(orig);
    B.prisma.docenteReglaIa.findMany = espia;
    try {
      await reglasDe("w1", 1, "Historia");
      expect(espia.mock.calls[0]![0]?.where).toEqual({ workspaceId: "w1", userId: 1, materia: "Historia", tipo: "ESCRITO" });
    } finally {
      B.prisma.docenteReglaIa.findMany = orig;
    }
  });

  it("las reglas de fotografía no usan la materia y no se mezclan con las escritas", async () => {
    await agregarRegla("w1", 1, "Historia", "Regla escrita");
    expect(await agregarRegla("w1", 1, "Cualquiera", "Regla de foto", "FOTOGRAFIA")).toEqual({ ok: true });
    expect(B.datos.docenteReglaIa!.find((x) => x.texto === "Regla de foto")).toMatchObject({ materia: "", tipo: "FOTOGRAFIA" });
    expect(B.datos.docenteReglaIa!.find((x) => x.texto === "Regla escrita")).toMatchObject({ materia: "Historia", tipo: "ESCRITO" });
    expect((await reglasDe("w1", 1, "Historia", "FOTOGRAFIA")).map((r) => r.texto)).toEqual(["Regla de foto"]);
    expect((await reglasDe("w1", 1, "Historia")).map((r) => r.texto)).toEqual(["Regla escrita"]);
  });

  it("el tope de reglas de fotografía se cuenta por tipo, no por materia", async () => {
    for (let i = 0; i < MAX_REGLAS; i++) expect(await agregarRegla("w1", 1, "A", `F${i}`, "FOTOGRAFIA")).toEqual({ ok: true });
    expect(await agregarRegla("w1", 1, "B", "Una más", "FOTOGRAFIA")).toMatchObject({ ok: false });
    expect(await agregarRegla("w1", 1, "A", "Escrita", "ESCRITO")).toEqual({ ok: true });
  });

  it("editar y borrar una regla de fotografía", async () => {
    await agregarRegla("w1", 1, "", "Original", "FOTOGRAFIA");
    const [r] = await reglasDe("w1", 1, "", "FOTOGRAFIA");
    expect(await editarRegla("w1", 1, r!.id, "Cambiada", "FOTOGRAFIA")).toEqual({ ok: true });
    expect(await reglasDe("w1", 1, "", "FOTOGRAFIA")).toEqual([{ id: r!.id, texto: "Cambiada" }]);
    await borrarRegla("w1", 1, r!.id, "FOTOGRAFIA");
    expect(await reglasDe("w1", 1, "", "FOTOGRAFIA")).toEqual([]);
  });
});
