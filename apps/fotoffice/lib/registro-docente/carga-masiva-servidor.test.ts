import { beforeEach, describe, expect, it, vi } from "vitest";

/** «Cargar muchas clases» del lado del servidor, contra una base falsa en memoria. */

type Fila = Record<string, unknown> & { id: string };

const H = vi.hoisted(() => {
  const datos = { plan: [] as Record<string, unknown>[], unidad: [] as Record<string, unknown>[], clase: [] as Record<string, unknown>[] };
  let seq = 0;
  return {
    datos,
    nuevoId: (p: string) => `${p}${++seq}`,
    reset: () => {
      datos.plan = [];
      datos.unidad = [];
      datos.clase = [];
      seq = 0;
    },
    leer: vi.fn(async (_clave: string) => new Uint8Array([1, 2, 3])),
    borrar: vi.fn(async (_clave: string) => {}),
    urlSubida: vi.fn(async (clave: string) => `https://r2/subir/${clave}`),
  };
});

const filtrar = (filas: Record<string, unknown>[], where: Record<string, unknown> = {}) =>
  filas.filter((f) => Object.entries(where).every(([k, v]) => f[k] === v));
const ordenar = (filas: Record<string, unknown>[], orderBy?: { orden: "asc" | "desc" }) =>
  orderBy ? [...filas].sort((a, b) => ((a.orden as number) - (b.orden as number)) * (orderBy.orden === "asc" ? 1 : -1)) : filas;

vi.mock("server-only", () => ({}));
// El SDK llega por `@repo/dnx-bot`: con un `Anthropic` mínimo el archivo carga aunque no esté instalado.
vi.mock("@repo/dnx-bot", () => {
  class APIError extends Error {
    status?: number;
  }
  class APIConnectionError extends APIError {}
  class APIConnectionTimeoutError extends APIConnectionError {}
  class APIUserAbortError extends APIError {}
  class Anthropic {
    static APIError = APIError;
    static APIConnectionError = APIConnectionError;
    static APIConnectionTimeoutError = APIConnectionTimeoutError;
    static APIUserAbortError = APIUserAbortError;
  }
  return { Anthropic };
});
vi.mock("@repo/db", () => {
  const tabla = (nombre: "plan" | "unidad" | "clase") => ({
    findFirst: async ({ where, orderBy }: { where?: Record<string, unknown>; orderBy?: { orden: "asc" | "desc" } }) =>
      ordenar(filtrar(H.datos[nombre], where), orderBy)[0] ?? null,
    findMany: async ({ where, orderBy }: { where?: Record<string, unknown>; orderBy?: { orden: "asc" | "desc" } }) =>
      ordenar(filtrar(H.datos[nombre], where), orderBy),
    create: async ({ data }: { data: Record<string, unknown> }) => {
      const fila = { id: H.nuevoId(nombre), ...data } as Fila;
      H.datos[nombre].push(fila);
      return fila;
    },
    createMany: async ({ data }: { data: Record<string, unknown>[] }) => {
      for (const d of data) H.datos[nombre].push({ id: H.nuevoId(nombre), ...d });
      return { count: data.length };
    },
  });
  const prisma = { docentePlanificacion: tabla("plan"), docentePlanUnidad: tabla("unidad"), docentePlanClase: tabla("clase") };
  return { prisma: { ...prisma, $transaction: async (fn: (tx: typeof prisma) => unknown) => fn(prisma) }, Prisma: {} };
});
vi.mock("./plan-almacen", () => ({
  almacenPlanConfigurado: () => true,
  leerArchivoMaterial: H.leer,
  borrarArchivoMaterial: H.borrar,
  urlSubidaMaterial: H.urlSubida,
}));
vi.mock("./tp-ia-archivos", () => ({
  contarPaginasPdf: async () => 3,
  imagenParaIa: async (b: Uint8Array) => b,
}));

import { armarClasesConIa, crearClasesEnLote, pedirSubidaCarga } from "./carga-masiva-servidor";
import { leerTextoDeClases } from "./carga-masiva";
import type { ClienteClaude } from "../agentes/claude";

const lote = (t: string) => {
  const r = leerTextoDeClases(t);
  if (!r.ok) throw new Error(r.error);
  return r.lote;
};

beforeEach(() => {
  H.reset();
  H.leer.mockClear();
  H.borrar.mockClear();
  H.datos.plan.push({ id: "p1", workspaceId: "ws1" }, { id: "p2", workspaceId: "otro" });
  H.datos.unidad.push({ id: "u1", planificacionId: "p1", orden: 0, titulo: "La Revolución de Mayo" });
  H.datos.clase.push({ id: "c1", planificacionId: "p1", unidadId: "u1", orden: 0, titulo: "Presentación" });
});

describe("crearClasesEnLote", () => {
  it("las clases sin unidad van al final de la última; una unidad con el mismo nombre se reusa; las demás se crean", async () => {
    const r = await crearClasesEnLote(
      "ws1",
      "p1",
      lote("Invasiones inglesas\n- Causas\nUnidad 1: la revolucion de mayo\nEl Cabildo\nUnidad 2: Independencia\nSan Martín\nBelgrano"),
    );
    expect(r).toEqual({ unidadesNuevas: 1, clases: 4 });
    const u1 = H.datos.clase.filter((c) => c.unidadId === "u1").map((c) => [c.orden, c.titulo, c.temas]);
    expect(u1).toEqual([
      [0, "Presentación", undefined],
      [1, "Invasiones inglesas", "Causas"],
      [2, "El Cabildo", ""],
    ]);
    const nueva = H.datos.unidad.find((u) => u.titulo === "Independencia")!;
    expect(nueva.orden).toBe(1);
    expect(H.datos.clase.filter((c) => c.unidadId === nueva.id).map((c) => [c.orden, c.titulo])).toEqual([
      [0, "San Martín"],
      [1, "Belgrano"],
    ]);
  });

  it("si la planificación no tiene unidades, crea «Unidad 1»", async () => {
    H.datos.unidad = [];
    H.datos.clase = [];
    await crearClasesEnLote("ws1", "p1", lote("A\nB"));
    expect(H.datos.unidad.map((u) => u.titulo)).toEqual(["Unidad 1"]);
    expect(H.datos.clase).toHaveLength(2);
  });

  it("una planificación de otro espacio no se toca", async () => {
    await expect(crearClasesEnLote("ws1", "p2", lote("A"))).rejects.toThrow("NO_EXISTE");
    expect(H.datos.clase).toHaveLength(1);
  });
});

describe("pedirSubidaCarga", () => {
  it("la clave queda bajo la carpeta de esa planificación y rechaza lo que no es PDF o imagen", async () => {
    const r = await pedirSubidaCarga("ws1", "p1", { mime: "application/pdf", tamano: 1000 });
    expect(r.ok && r.clave).toMatch(/^registro-docente\/carga\/p1\/[0-9a-f-]+\.pdf$/);
    const mal = await pedirSubidaCarga("ws1", "p1", { mime: "application/msword", tamano: 1000 });
    expect(mal.ok).toBe(false);
  });
});

function clienteQueResponde(texto: string): ClienteClaude & { pedidos: unknown[] } {
  const pedidos: unknown[] = [];
  return {
    pedidos,
    beta: {
      messages: {
        create: async (body) => {
          pedidos.push(body);
          return {
            id: "m",
            type: "message",
            role: "assistant",
            model: "x",
            stop_reason: "end_turn",
            stop_sequence: null,
            content: [{ type: "text", text: texto, citations: null }],
            usage: { input_tokens: 10, output_tokens: 10 },
          } as never;
        },
      },
    },
  };
}

describe("armarClasesConIa", () => {
  it("devuelve el lote como texto para revisar y borra los archivos", async () => {
    const cliente = clienteQueResponde(
      JSON.stringify({ unidades: [{ titulo: "Unidad 1: Mayo", clases: [{ titulo: "Invasiones", temas: ["Causas"], tarea: null, paraTraer: null }] }] }),
    );
    const clave = "registro-docente/carga/p1/abc.pdf";
    const r = await armarClasesConIa("ws1", "p1", { texto: null, indicaciones: "son 36 clases", claves: [clave] }, { cliente });
    expect(r).toEqual({ ok: true, texto: "Unidad 1: Mayo\nInvasiones\n- Causas", clases: 1 });
    expect(H.borrar).toHaveBeenCalledWith(clave);
    expect(JSON.stringify(cliente.pedidos[0])).toContain("son 36 clases");
  });

  it("nunca lee archivos de otra planificación", async () => {
    const cliente = clienteQueResponde("{}");
    const r = await armarClasesConIa("ws1", "p1", { texto: null, indicaciones: null, claves: ["registro-docente/carga/p2/x.pdf"] }, { cliente });
    expect(r.ok).toBe(false);
    expect(H.leer).not.toHaveBeenCalled();
    expect(cliente.pedidos).toHaveLength(0);
  });

  it("sin cliente de IA explica que no está disponible, y borra igual", async () => {
    const clave = "registro-docente/carga/p1/a.jpg";
    const r = await armarClasesConIa("ws1", "p1", { texto: "Clase 1", indicaciones: null, claves: [clave] }, { cliente: null });
    expect(r).toEqual({ ok: false, error: "La IA no está disponible en este momento. Probá en un rato, o escribí la lista a mano." });
    expect(H.borrar).toHaveBeenCalledWith(clave);
  });
});
