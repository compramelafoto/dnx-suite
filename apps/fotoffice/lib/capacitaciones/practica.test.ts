import { describe, expect, it } from "vitest";
import {
  claveDeCorrecciones,
  claveDePractica,
  claveDeRespuestas,
  corregirTarea,
  estadoVacio,
  guardarEvaluacion,
  guardarTareas,
  leerCorrecciones,
  leerEstado,
  leerPractica,
  resumenPorModulo,
  type Practica,
} from "./practica";

const DEF = JSON.stringify({
  m1: {
    titulo: "Módulo 1",
    tareas: [
      { id: "m1-t1", tipo: "texto", consigna: "Escribí algo" },
      { id: "m1-t2", tipo: "opcion", consigna: "Elegí", opciones: ["A", "B"] },
      { id: "MAL", tipo: "texto", consigna: "id inválido" },
    ],
    evaluacion: [
      { pregunta: "¿1?", opciones: ["x", "y"], correcta: 1 },
      { pregunta: "¿2?", opciones: ["x", "y", "z"], correcta: 0 },
      { pregunta: "rota", opciones: ["x"], correcta: 0 },
    ],
  },
  vacio: { tareas: [], evaluacion: [] },
});

const P = leerPractica(DEF) as Practica;
const AHORA = new Date("2026-12-08T12:00:00Z");

describe("capacitaciones · práctica", () => {
  it("lee la definición y descarta lo que no tiene forma", () => {
    expect(P.orden).toEqual(["m1"]);
    expect(P.modulos.m1.titulo).toBe("Módulo 1");
    expect(P.modulos.m1.tareas.map((t) => t.id)).toEqual(["m1-t1", "m1-t2"]);
    expect(P.modulos.m1.evaluacion).toHaveLength(2);
    expect(leerPractica("no es json")).toBeNull();
    expect(leerPractica("[]")).toBeNull();
  });

  it("guarda las respuestas fuera de la carpeta que sirve los archivos", () => {
    expect(claveDePractica("ws", "ventas")).toBe("capacitaciones/ws/ventas/practica.json");
    expect(claveDeRespuestas("ws", "ventas", 7)).toBe("capacitaciones/ws/_respuestas/ventas/7.json");
    expect(claveDeCorrecciones("ws", "ventas", 7)).toBe("capacitaciones/ws/_correcciones/ventas/7.json");
    expect(claveDeRespuestas("ws", "../x", 7)).toBeNull();
    expect(claveDeRespuestas("ws", "ventas", 0)).toBeNull();
  });

  it("guarda tareas del módulo, valida opciones y borra con texto vacío", () => {
    const r = guardarTareas(estadoVacio(), P, "m1", { "m1-t1": "  hola ", "m1-t2": "B", otra: "x" }, AHORA);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.valor.tareas["m1-t1"]).toEqual({ valor: "hola", en: AHORA.toISOString() });
    expect(r.valor.tareas["m1-t2"].valor).toBe("B");
    expect(r.valor.tareas.otra).toBeUndefined();
    expect(guardarTareas(r.valor, P, "m1", { "m1-t2": "C" }, AHORA).ok).toBe(false);
    expect(guardarTareas(r.valor, P, "m9", {}, AHORA).ok).toBe(false);
    const b = guardarTareas(r.valor, P, "m1", { "m1-t1": "" }, AHORA);
    expect(b.ok && b.valor.tareas["m1-t1"]).toBeFalsy();
  });

  it("no cambia la fecha si la respuesta es la misma", () => {
    const r1 = guardarTareas(estadoVacio(), P, "m1", { "m1-t1": "hola" }, AHORA);
    if (!r1.ok) throw new Error();
    const r2 = guardarTareas(r1.valor, P, "m1", { "m1-t1": "hola" }, new Date("2026-12-09T00:00:00Z"));
    expect(r2.ok && r2.valor.tareas["m1-t1"].en).toBe(AHORA.toISOString());
  });

  it("corrige la evaluación en el servidor y recuerda el mejor intento", () => {
    const r1 = guardarEvaluacion(estadoVacio(), P, "m1", [1, 0], AHORA);
    if (!r1.ok) throw new Error();
    expect(r1.valor.evaluaciones.m1).toMatchObject({ aciertos: 2, total: 2, mejor: 2, intentos: 1 });
    const r2 = guardarEvaluacion(r1.valor, P, "m1", [0, 0], AHORA);
    if (!r2.ok) throw new Error();
    expect(r2.valor.evaluaciones.m1).toMatchObject({ aciertos: 1, mejor: 2, intentos: 2 });
    expect(guardarEvaluacion(estadoVacio(), P, "m1", [1], AHORA).ok).toBe(false);
    expect(guardarEvaluacion(estadoVacio(), P, "m1", [1, 5], AHORA).ok).toBe(false);
  });

  it("corrige tareas y cuenta lo que espera corrección", () => {
    const e = guardarTareas(estadoVacio(), P, "m1", { "m1-t1": "a", "m1-t2": "A" }, AHORA);
    if (!e.ok) throw new Error();
    const c = corregirTarea({}, P, "m1-t1", "bien", " Muy bien ", new Date("2026-12-08T13:00:00Z"));
    if (!c.ok) throw new Error();
    expect(c.valor["m1-t1"]).toMatchObject({ estado: "bien", comentario: "Muy bien" });
    expect(corregirTarea({}, P, "no-existe", "bien", "", AHORA).ok).toBe(false);
    expect(corregirTarea({}, P, "m1-t1", "otro", "", AHORA).ok).toBe(false);
    const [r] = resumenPorModulo(P, e.valor, c.valor);
    expect(r).toMatchObject({ tareas: 2, respondidas: 2, corregidas: 1, porCorregir: 1, evaluacion: null, preguntas: 2 });
  });

  it("lee estados y correcciones guardados tolerando basura", () => {
    expect(leerEstado("x")).toEqual(estadoVacio());
    expect(leerEstado(JSON.stringify({ tareas: { a: { valor: "v", en: "t" }, b: 3 } })).tareas).toEqual({ a: { valor: "v", en: "t" } });
    expect(leerCorrecciones(JSON.stringify({ a: { estado: "bien" }, b: { estado: "raro" } }))).toEqual({ a: { estado: "bien", comentario: "", en: "" } });
  });

  it("la definición real del curso de ventas se lee entera", async () => {
    const { readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const texto = readFileSync(join(__dirname, "../../../../docs/demos/tutoriales/ventas/practica.json"), "utf-8");
    const p = leerPractica(texto) as Practica;
    expect(p.orden).toEqual(["m1", "m2", "m3", "m4", "m5", "m6", "m7", "m8", "f", "dnx"]);
    const crudo = JSON.parse(texto) as Record<string, { tareas: unknown[]; evaluacion: unknown[] }>;
    for (const m of p.orden) {
      expect(p.modulos[m].tareas).toHaveLength(crudo[m].tareas.length);
      expect(p.modulos[m].evaluacion).toHaveLength(crudo[m].evaluacion.length);
    }
  });
});
