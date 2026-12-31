import { describe, expect, it } from "vitest";
import { parsearPropuesta, parsearPropuestaFoto, parsearSugerencia } from "./tp-ia-respuesta";

const CONSIGNAS = [
  { id: "c-uno", orden: 1 },
  { id: "c-dos", orden: 2 },
  { id: "c-tres", orden: 3 },
];

function consigna(numero: number, cambios: Record<string, unknown> = {}) {
  return {
    numero,
    transcripcion: `respuesta ${numero}`,
    dudosas: [],
    estado: "BIEN",
    puntaje: 8,
    comentario: "Bien explicado.",
    cita: null,
    respuestaEsperadaUsada: "la esperada",
    origenRespuesta: "DOCENTE",
    ...cambios,
  };
}

function respuesta(cambios: Record<string, unknown> = {}) {
  return {
    consignas: [consigna(1), consigna(2), consigna(3)],
    fueraDelApunte: [],
    alertas: [],
    devolucion: "Buen trabajo.",
    ...cambios,
  };
}

const comoTexto = (r: unknown) => `Acá va:\n\`\`\`json\n${JSON.stringify(r)}\n\`\`\``;

function error(r: unknown): string {
  const p = parsearPropuesta(comoTexto(r), CONSIGNAS);
  if (p.ok) throw new Error("debía fallar");
  return p.error;
}

describe("parsearPropuesta", () => {
  it("lee una respuesta válida y pasa los números a ids de consigna", () => {
    const p = parsearPropuesta(
      comoTexto(
        respuesta({
          fueraDelApunte: [
            { numero: 2, texto: "Moreno murió en altamar", veredicto: "CORRECTA", fuente: null },
            { numero: 3, texto: "otra cosa", veredicto: "DUDOSA", fuente: "un libro" },
          ],
          alertas: [
            { numero: 1, tipo: "INTERPRETACION", texto: "Revisá el sentido." },
            { numero: null, tipo: "LECTURA", texto: "La hoja 2 está borrosa." },
          ],
        }),
      ),
      CONSIGNAS,
    );
    if (!p.ok) throw new Error(p.error);
    expect(p.valor.consignas.map((c) => c.consignaId)).toEqual(["c-uno", "c-dos", "c-tres"]);
    expect(p.valor.consignas[0]).toMatchObject({ transcripcion: "respuesta 1", estado: "BIEN", puntaje: 8, origenRespuesta: "DOCENTE" });
    expect(p.valor.fueraDelApunte).toEqual([
      { id: "f1", consignaId: "c-dos", texto: "Moreno murió en altamar", veredicto: "CORRECTA", fuente: null },
      { id: "f2", consignaId: "c-tres", texto: "otra cosa", veredicto: "DUDOSA", fuente: "un libro" },
    ]);
    expect(p.valor.alertas).toEqual([
      { consignaId: "c-uno", tipo: "INTERPRETACION", texto: "Revisá el sentido." },
      { consignaId: null, tipo: "LECTURA", texto: "La hoja 2 está borrosa." },
    ]);
    expect(p.valor.devolucion).toBe("Buen trabajo.");
    expect(JSON.stringify(p.valor)).not.toContain('"numero"');
  });

  it("acepta las consignas en otro orden y las devuelve en el orden del TP", () => {
    const p = parsearPropuesta(comoTexto(respuesta({ consignas: [consigna(3), consigna(1), consigna(2)] })), CONSIGNAS);
    if (!p.ok) throw new Error(p.error);
    expect(p.valor.consignas.map((c) => c.consignaId)).toEqual(["c-uno", "c-dos", "c-tres"]);
  });

  it("si falta una consigna, el error la nombra", () => {
    expect(error(respuesta({ consignas: [consigna(1), consigna(3)] }))).toMatch(/consigna 2/);
  });

  it("una consigna repetida es un error", () => {
    expect(error(respuesta({ consignas: [consigna(1), consigna(2), consigna(2), consigna(3)] }))).toMatch(/consigna 2/);
  });

  it("rechaza puntaje 11, puntaje como texto, una consigna que no existe y un estado inventado", () => {
    expect(error(respuesta({ consignas: [consigna(1, { puntaje: 11 }), consigna(2), consigna(3)] }))).toMatch(/puntaje/);
    expect(error(respuesta({ consignas: [consigna(1, { puntaje: -1 }), consigna(2), consigna(3)] }))).toMatch(/puntaje/);
    expect(error(respuesta({ consignas: [consigna(1, { puntaje: "7,5" }), consigna(2), consigna(3)] }))).toMatch(/puntaje/);
    expect(error(respuesta({ consignas: [consigna(1), consigna(2), consigna(3), consigna(9)] }))).toMatch(/consigna 9/);
    expect(error(respuesta({ consignas: [consigna(1, { estado: "REGULAR" }), consigna(2), consigna(3)] }))).toMatch(/estado/);
  });

  it("lleva el puntaje a un decimal", () => {
    const p = parsearPropuesta(comoTexto(respuesta({ consignas: [consigna(1, { puntaje: 7.25 }), consigna(2, { puntaje: 6.04 }), consigna(3)] })), CONSIGNAS);
    if (!p.ok) throw new Error(p.error);
    expect(p.valor.consignas[0]?.puntaje).toBe(7.3);
    expect(p.valor.consignas[1]?.puntaje).toBe(6);
  });

  it("un veredicto desconocido es un error; una consigna inexistente en fueraDelApunte o alertas también", () => {
    expect(error(respuesta({ fueraDelApunte: [{ numero: 1, texto: "x", veredicto: "MASOMENOS", fuente: null }] }))).toMatch(/veredicto/);
    expect(error(respuesta({ fueraDelApunte: [{ numero: 7, texto: "x", veredicto: "CORRECTA", fuente: null }] }))).toMatch(/consigna 7/);
    expect(error(respuesta({ alertas: [{ numero: 8, tipo: "LECTURA", texto: "x" }] }))).toMatch(/consigna 8/);
  });

  it("un texto sin bloque JSON es un error", () => {
    const p = parsearPropuesta("No pude leer las hojas, perdón.", CONSIGNAS);
    expect(p.ok).toBe(false);
  });

  it("con 3 palabras dudosas en una consigna suma una alerta de lectura de esa consigna", () => {
    const p = parsearPropuesta(
      comoTexto(respuesta({ consignas: [consigna(1), consigna(2, { dudosas: ["a", "b", "c"] }), consigna(3, { dudosas: ["x"] })] })),
      CONSIGNAS,
    );
    if (!p.ok) throw new Error(p.error);
    const lectura = p.valor.alertas.filter((a) => a.tipo === "LECTURA");
    expect(lectura).toHaveLength(1);
    expect(lectura[0]?.consignaId).toBe("c-dos");
  });

  it("también cuenta las marcas [[palabra?]] de la transcripción como dudosas", () => {
    const p = parsearPropuesta(
      comoTexto(respuesta({ consignas: [consigna(1, { transcripcion: "el [[cabildo?]] de [[mayo?]] y [[Moreno?]]", dudosas: ["mayo"] }), consigna(2), consigna(3)] })),
      CONSIGNAS,
    );
    if (!p.ok) throw new Error(p.error);
    expect(p.valor.consignas[0]?.dudosas).toEqual(["mayo", "cabildo", "Moreno"]);
    expect(p.valor.alertas.some((a) => a.tipo === "LECTURA" && a.consignaId === "c-uno")).toBe(true);
  });

  it("no duplica la alerta de lectura si la IA ya la puso para esa consigna", () => {
    const p = parsearPropuesta(
      comoTexto(
        respuesta({
          consignas: [consigna(1, { dudosas: ["a", "b", "c"] }), consigna(2), consigna(3)],
          alertas: [{ numero: 1, tipo: "LECTURA", texto: "No se lee bien." }],
        }),
      ),
      CONSIGNAS,
    );
    if (!p.ok) throw new Error(p.error);
    expect(p.valor.alertas.filter((a) => a.tipo === "LECTURA")).toHaveLength(1);
  });
});

describe("parsearSugerencia", () => {
  const sugerencia = (consignas: unknown[], extra: Record<string, unknown> = {}) =>
    comoTexto({ expectativas: "Que expliquen.", consignas, avisos: [], ...extra });
  const s = (numero: number) => ({ numero, respuestaEsperada: `esperada ${numero}`, cita: null });

  it("lee una respuesta por consigna y la pasa a id", () => {
    const p = parsearSugerencia(sugerencia([s(1), s(2), s(3)], { avisos: ["La 3 no está en el material."] }), CONSIGNAS);
    if (!p.ok) throw new Error(p.error);
    expect(p.valor).toEqual({
      expectativas: "Que expliquen.",
      consignas: [
        { consignaId: "c-uno", respuestaEsperada: "esperada 1", cita: null },
        { consignaId: "c-dos", respuestaEsperada: "esperada 2", cita: null },
        { consignaId: "c-tres", respuestaEsperada: "esperada 3", cita: null },
      ],
      avisos: ["La 3 no está en el material."],
    });
  });

  it("exige una respuesta por consigna", () => {
    const p = parsearSugerencia(sugerencia([s(1), s(3)]), CONSIGNAS);
    expect(p.ok).toBe(false);
    if (!p.ok) expect(p.error).toMatch(/consigna 2/);
    expect(parsearSugerencia(sugerencia([s(1), s(2), s(3), s(5)]), CONSIGNAS).ok).toBe(false);
    expect(parsearSugerencia("nada", CONSIGNAS).ok).toBe(false);
  });
});

describe("parsearPropuesta: la lectura de los TP escritos no cambia", () => {
  it("con una respuesta fija devuelve lo mismo que antes del modo fotografía", () => {
    const p = parsearPropuesta(
      comoTexto(
        respuesta({
          consignas: [consigna(1, { transcripcion: "el [[cabildo?]] de [[mayo?]] y [[Moreno?]]" }), consigna(2, { estado: "INCOMPLETA", puntaje: 5.55 }), consigna(3)],
          fueraDelApunte: [{ numero: 2, texto: "Moreno murió en altamar", veredicto: "CORRECTA", fuente: null }],
          alertas: [{ numero: null, tipo: "LECTURA", texto: "La hoja 2 está borrosa." }],
        }),
      ),
      CONSIGNAS,
    );
    expect(p).toMatchInlineSnapshot(`
      {
        "ok": true,
        "valor": {
          "alertas": [
            {
              "consignaId": null,
              "texto": "La hoja 2 está borrosa.",
              "tipo": "LECTURA",
            },
            {
              "consignaId": "c-uno",
              "texto": "En la consigna 1 hay 3 palabras que no se leen con seguridad: revisá la transcripción con la foto.",
              "tipo": "LECTURA",
            },
          ],
          "consignas": [
            {
              "cita": null,
              "comentario": "Bien explicado.",
              "consignaId": "c-uno",
              "dudosas": [
                "cabildo",
                "mayo",
                "Moreno",
              ],
              "estado": "BIEN",
              "origenRespuesta": "DOCENTE",
              "puntaje": 8,
              "respuestaEsperadaUsada": "la esperada",
              "transcripcion": "el [[cabildo?]] de [[mayo?]] y [[Moreno?]]",
            },
            {
              "cita": null,
              "comentario": "Bien explicado.",
              "consignaId": "c-dos",
              "dudosas": [],
              "estado": "INCOMPLETA",
              "origenRespuesta": "DOCENTE",
              "puntaje": 5.6,
              "respuestaEsperadaUsada": "la esperada",
              "transcripcion": "respuesta 2",
            },
            {
              "cita": null,
              "comentario": "Bien explicado.",
              "consignaId": "c-tres",
              "dudosas": [],
              "estado": "BIEN",
              "origenRespuesta": "DOCENTE",
              "puntaje": 8,
              "respuestaEsperadaUsada": "la esperada",
              "transcripcion": "respuesta 3",
            },
          ],
          "devolucion": "Buen trabajo.",
          "fueraDelApunte": [
            {
              "consignaId": "c-dos",
              "fuente": null,
              "id": "f1",
              "texto": "Moreno murió en altamar",
              "veredicto": "CORRECTA",
            },
          ],
        },
      }
    `);
  });
});

// ── Modo fotografía ──────────────────────────────────────────────────────

function consignaFoto(numero: number, cambios: Record<string, unknown> = {}) {
  return { numero, evaluable: true, estado: "BIEN", puntaje: 8, comentario: `En la foto ${numero} se congela bien.`, fotos: [numero], ...cambios };
}

function respuestaFoto(cambios: Record<string, unknown> = {}) {
  return {
    consignas: [consignaFoto(1), consignaFoto(2), consignaFoto(3)],
    alertas: [],
    devolucion: "Lograste congelar el auto; para la serie, probá apoyar la cámara en 1/15 s.",
    ...cambios,
  };
}

function errorFoto(r: unknown): string {
  const p = parsearPropuestaFoto(comoTexto(r), CONSIGNAS);
  if (p.ok) throw new Error("debía fallar");
  return p.error;
}

describe("parsearPropuestaFoto", () => {
  it("lee una respuesta válida: sin transcripción, con respuesta del docente y nada fuera del apunte", () => {
    const p = parsearPropuestaFoto(
      comoTexto(respuestaFoto({ alertas: [{ numero: null, tipo: "LECTURA", texto: "La foto 2 está muy oscura." }] })),
      CONSIGNAS,
    );
    if (!p.ok) throw new Error(p.error);
    expect(p.valor.consignas.map((c) => c.consignaId)).toEqual(["c-uno", "c-dos", "c-tres"]);
    expect(p.valor.consignas[0]).toEqual({
      consignaId: "c-uno",
      transcripcion: "",
      dudosas: [],
      estado: "BIEN",
      puntaje: 8,
      comentario: "En la foto 1 se congela bien.",
      cita: null,
      respuestaEsperadaUsada: "",
      origenRespuesta: "DOCENTE",
    });
    expect(p.valor.fueraDelApunte).toEqual([]);
    expect(p.valor.alertas).toEqual([{ consignaId: null, tipo: "LECTURA", texto: "La foto 2 está muy oscura." }]);
    expect(p.valor.devolucion).toMatch(/1\/15 s/);
  });

  it("una consigna que no se puede evaluar suma una alerta de interpretación de esa consigna", () => {
    const p = parsearPropuestaFoto(
      comoTexto(respuestaFoto({ consignas: [consignaFoto(1), consignaFoto(2, { evaluable: false, puntaje: 0 }), consignaFoto(3)] })),
      CONSIGNAS,
    );
    if (!p.ok) throw new Error(p.error);
    expect(p.valor.alertas).toEqual([
      { consignaId: "c-dos", tipo: "INTERPRETACION", texto: "La consigna 2 no se puede evaluar con lo entregado: revisala vos." },
    ]);
  });

  it("si falta una consigna, es un error que la nombra", () => {
    const p = parsearPropuestaFoto(comoTexto(respuestaFoto({ consignas: [consignaFoto(1), consignaFoto(3)] })), CONSIGNAS);
    expect(p.ok).toBe(false);
    if (!p.ok) expect(p.error).toMatch(/consigna 2/);
  });

  it("rechaza repetidas, inexistentes, puntaje fuera de rango, evaluable que no es booleano y alertas de consignas que no existen", () => {
    expect(errorFoto(respuestaFoto({ consignas: [consignaFoto(1), consignaFoto(2), consignaFoto(2), consignaFoto(3)] }))).toMatch(/consigna 2/);
    expect(errorFoto(respuestaFoto({ consignas: [consignaFoto(1), consignaFoto(2), consignaFoto(3), consignaFoto(9)] }))).toMatch(/consigna 9/);
    expect(errorFoto(respuestaFoto({ consignas: [consignaFoto(1, { puntaje: 11 }), consignaFoto(2), consignaFoto(3)] }))).toMatch(/puntaje/);
    expect(errorFoto(respuestaFoto({ consignas: [consignaFoto(1, { evaluable: "no" }), consignaFoto(2), consignaFoto(3)] }))).toMatch(/evaluable/);
    expect(errorFoto(respuestaFoto({ alertas: [{ numero: 8, tipo: "LECTURA", texto: "x" }] }))).toMatch(/consigna 8/);
    expect(parsearPropuestaFoto("No pude ver las fotos.", CONSIGNAS).ok).toBe(false);
  });

  it("lleva el puntaje a un decimal y acepta las consignas desordenadas", () => {
    const p = parsearPropuestaFoto(
      comoTexto(respuestaFoto({ consignas: [consignaFoto(3), consignaFoto(1, { puntaje: 7.25 }), consignaFoto(2)] })),
      CONSIGNAS,
    );
    if (!p.ok) throw new Error(p.error);
    expect(p.valor.consignas.map((c) => c.consignaId)).toEqual(["c-uno", "c-dos", "c-tres"]);
    expect(p.valor.consignas[0]?.puntaje).toBe(7.3);
  });
});
