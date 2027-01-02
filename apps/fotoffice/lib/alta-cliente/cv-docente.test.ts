import { describe, expect, it } from "vitest";
import { CUESTIONARIO_CV_DOCENTE as C } from "./cuestionarios/cv-docente";
import { cuestionarioPorClave } from "./cuestionarios";
import { faltantes, limpiarRespuestas, respuestasEnTexto, seMuestra } from "./tipos";

const preguntas = C.secciones.flatMap((s) => s.preguntas);

describe("cuestionario cv-docente", () => {
  it("está registrado por su clave", () => {
    expect(cuestionarioPorClave("cv-docente-v1")).toBe(C);
  });

  it("no repite ids y cada condición apunta a una pregunta que existe", () => {
    const ids = preguntas.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const p of preguntas) {
      const conds = p.mostrarSi ? (Array.isArray(p.mostrarSi) ? p.mostrarSi : [p.mostrarSi]) : [];
      for (const c of conds) expect(ids, `${p.id} → ${c.pregunta}`).toContain(c.pregunta);
    }
  });

  it("pregunta qué cambiar sólo si la propuesta no convence", () => {
    const cambios = preguntas.find((p) => p.id === "propuesta_cambios")!;
    expect(seMuestra(cambios, { propuesta_ok: "si" })).toBe(false);
    expect(seMuestra(cambios, { propuesta_ok: "cambios" })).toBe(true);
  });

  it("con lo obligatorio se puede enviar y el resumen trae los estudios", () => {
    const r = limpiarRespuestas(C, {
      nombre: "Ana Pérez",
      telefono: "341 000-0000",
      correo: "ana@example.com",
      estudios: [{ titulo: "Artes Visuales", institucion: "Instituto X", estado: "en_curso", anios: "2024" }],
      por_que: "Porque dibujar hace bien",
      propuesta_ok: "si",
    });
    expect(faltantes(C, r)).toEqual([]);
    expect(respuestasEnTexto(C, r, "Ana")).toContain("Carrera o título: Artes Visuales · Dónde: Instituto X · ¿Cómo está?: En curso");
  });
});
