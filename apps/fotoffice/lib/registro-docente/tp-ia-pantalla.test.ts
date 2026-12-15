import { describe, expect, it } from "vitest";
import type { EstadoIa } from "./tp-ia";
import type { PropuestaIa } from "./tp-ia-respuesta";
import type { VistaIa } from "./tp-ia-vista";
import {
  ordenesConFallaComun,
  hayPropuestaNueva,
  partesTranscripcion,
  preparandoPropuesta,
  topeDetuvoLaCorreccion,
  textoCosto,
  textoEstadoIa,
  valoresIniciales,
} from "./tp-ia-pantalla";

const consigna = (consignaId: string, puntaje: number, comentario = ""): PropuestaIa["consignas"][number] => ({
  consignaId,
  transcripcion: "texto",
  dudosas: [],
  estado: "BIEN",
  puntaje,
  comentario,
  cita: null,
  respuestaEsperadaUsada: "esperada",
  origenRespuesta: "DOCENTE",
});

const propuesta: PropuestaIa = {
  consignas: [consigna("c1", 7.5, "Bien explicado"), consigna("c2", 10)],
  fueraDelApunte: [],
  alertas: [],
  devolucion: "Buen trabajo.",
};

const ia = (extra: Partial<VistaIa> = {}): VistaIa => ({
  estado: "PROPUESTA",
  error: null,
  propuesta,
  notaIa: 8.6,
  generadaAt: "2026-12-15T12:00:00.000Z",
  decisionesFuera: {},
  costoUsd: 0.04,
  vigente: true,
  detenidaPorTope: false,
  tpConIa: true,
  ...extra,
});

const guardada = {
  puntajes: { c1: { puntaje: 4, comentario: "Falta" }, c2: { puntaje: null, comentario: null } },
  notaSugerida: null,
  notaFinal: null,
  devolucion: "Revisá la 1.",
  aprobadaAt: null,
  updatedAt: "2026-12-15T11:00:00.000Z",
};

describe("valoresIniciales", () => {
  it("sin guardado y con propuesta vigente: la propuesta con coma decimal", () => {
    const v = valoresIniciales(null, ia(), ["c1", "c2"]);
    expect(v).toEqual({
      puntajes: { c1: { puntaje: "7,5", comentario: "Bien explicado" }, c2: { puntaje: "10", comentario: "" } },
      devolucion: "Buen trabajo.",
      desdePropuesta: true,
    });
  });

  it("con guardado de la docente: lo guardado, aunque haya propuesta", () => {
    const v = valoresIniciales(guardada, ia(), ["c1", "c2"]);
    expect(v).toEqual({
      puntajes: { c1: { puntaje: "4", comentario: "Falta" }, c2: { puntaje: "", comentario: "" } },
      devolucion: "Revisá la 1.",
      desdePropuesta: false,
    });
  });

  it("una propuesta de una entrega anterior no completa nada (R2)", () => {
    const v = valoresIniciales(null, ia({ vigente: false }), ["c1", "c2"]);
    expect(v.desdePropuesta).toBe(false);
    expect(v.puntajes.c1).toEqual({ puntaje: "", comentario: "" });
    expect(v.devolucion).toBe("");
  });

  it("sin nada: vacío; una consigna que la propuesta no trae queda vacía", () => {
    expect(valoresIniciales(null, null, ["c1"])).toEqual({ puntajes: { c1: { puntaje: "", comentario: "" } }, devolucion: "", desdePropuesta: false });
    expect(valoresIniciales(null, ia(), ["c1", "c9"]).puntajes.c9).toEqual({ puntaje: "", comentario: "" });
  });

  it("en ERROR o corrigiendo no hay propuesta que usar", () => {
    expect(valoresIniciales(null, ia({ estado: "ERROR" }), ["c1"]).desdePropuesta).toBe(false);
    expect(valoresIniciales(null, ia({ estado: "CORRIGIENDO" }), ["c1"]).desdePropuesta).toBe(false);
  });
});

describe("hayPropuestaNueva", () => {
  it("verdadero sólo si la propuesta se generó después del último guardado", () => {
    expect(hayPropuestaNueva("2026-12-15T11:00:00.000Z", ia())).toBe(true);
    expect(hayPropuestaNueva("2026-12-15T12:00:00.000Z", ia())).toBe(false);
    expect(hayPropuestaNueva("2026-12-15T13:00:00.000Z", ia())).toBe(false);
  });

  it("sin guardado de la docente, cualquier propuesta vigente es nueva", () => {
    expect(hayPropuestaNueva(null, ia())).toBe(true);
  });

  it("falso sin propuesta, sin fecha, vieja o en otro estado", () => {
    expect(hayPropuestaNueva("2026-12-15T11:00:00.000Z", null)).toBe(false);
    expect(hayPropuestaNueva("2026-12-15T11:00:00.000Z", ia({ generadaAt: null }))).toBe(false);
    expect(hayPropuestaNueva("2026-12-15T11:00:00.000Z", ia({ vigente: false }))).toBe(false);
    expect(hayPropuestaNueva("2026-12-15T11:00:00.000Z", ia({ estado: "ERROR" }))).toBe(false);
    expect(hayPropuestaNueva("2026-12-15T11:00:00.000Z", ia({ propuesta: null }))).toBe(false);
  });
});

describe("partesTranscripcion", () => {
  it("separa las palabras dudosas", () => {
    expect(partesTranscripcion("La [[Constitucion?]] de 1949")).toEqual([
      { texto: "La ", dudosa: false },
      { texto: "Constitucion", dudosa: true },
      { texto: " de 1949", dudosa: false },
    ]);
  });

  it("sirve varias veces seguidas (la marca lleva /g, R13) y con dudosas pegadas", () => {
    const t = "[[uno?]] y [[dos?]][[tres?]]";
    const esperado = [
      { texto: "uno", dudosa: true },
      { texto: " y ", dudosa: false },
      { texto: "dos", dudosa: true },
      { texto: "tres", dudosa: true },
    ];
    expect(partesTranscripcion(t)).toEqual(esperado);
    expect(partesTranscripcion(t)).toEqual(esperado);
  });

  it("sin dudosas: una sola parte; vacío: nada", () => {
    expect(partesTranscripcion("Todo claro")).toEqual([{ texto: "Todo claro", dudosa: false }]);
    expect(partesTranscripcion("")).toEqual([]);
  });
});

describe("textoEstadoIa", () => {
  const r = (estado: EstadoIa | null, alertas = 0, detenida = false) => (estado ? { estado, alertas, detenidaPorTope: detenida } : null);
  it("textos para la docente", () => {
    expect(textoEstadoIa(r("PENDIENTE"), "ENTREGADA", true)).toBe("Corrigiendo…");
    expect(textoEstadoIa(r("CORRIGIENDO"), "ENTREGADA", true)).toBe("Corrigiendo…");
    expect(textoEstadoIa(r("PROPUESTA"), "ENTREGADA", true)).toBe("Propuesta lista");
    expect(textoEstadoIa(r("PROPUESTA", 2), "ENTREGADA", true)).toBe("Revisar: 2 alertas");
    expect(textoEstadoIa(r("PROPUESTA", 1), "ENTREGADA", true)).toBe("Revisar: 1 alerta");
    expect(textoEstadoIa(r("ERROR"), "ENTREGADA", true)).toBe("No se pudo corregir");
    expect(textoEstadoIa(null, "ENTREGADA", true)).toBe("");
  });

  it("no dice «Corrigiendo…» si no se va a corregir: TP apagado, entrega no ENTREGADA o tope", () => {
    expect(textoEstadoIa(r("PENDIENTE"), "ENTREGADA", false)).toBe("");
    expect(textoEstadoIa(r("PENDIENTE"), "BORRADOR", true)).toBe("");
    expect(textoEstadoIa(r("PENDIENTE", 0, true), "ENTREGADA", true)).toBe("Detenida: llegó al límite de gasto");
  });
});

describe("preparandoPropuesta y topeDetuvoLaCorreccion", () => {
  const s = (estado: EstadoIa, detenidaPorTope = false, vigente = true) => ({ estado, detenidaPorTope, vigente });
  it("se está preparando sólo si está en cola, la entrega está ENTREGADA, el TP la usa y no pasó el tope", () => {
    expect(preparandoPropuesta(s("PENDIENTE"), "ENTREGADA", true)).toBe(true);
    expect(preparandoPropuesta(s("CORRIGIENDO"), "ENTREGADA", true)).toBe(true);
    expect(preparandoPropuesta(s("PENDIENTE"), "BORRADOR", true)).toBe(false);
    expect(preparandoPropuesta(s("PENDIENTE"), "APROBADA", true)).toBe(false);
    expect(preparandoPropuesta(s("PENDIENTE"), "ENTREGADA", false)).toBe(false);
    expect(preparandoPropuesta(s("PENDIENTE", true), "ENTREGADA", true)).toBe(false);
    expect(preparandoPropuesta(s("PROPUESTA"), "ENTREGADA", true)).toBe(false);
    expect(preparandoPropuesta(null, "ENTREGADA", true)).toBe(false);
  });

  it("el aviso del tope aparece si se detuvo y no hay una propuesta vigente", () => {
    expect(topeDetuvoLaCorreccion(s("PENDIENTE", true), "ENTREGADA", true)).toBe(true);
    expect(topeDetuvoLaCorreccion(s("ERROR", true), "ENTREGADA", true)).toBe(true);
    expect(topeDetuvoLaCorreccion(s("PROPUESTA", true, false), "ENTREGADA", true)).toBe(true);
    expect(topeDetuvoLaCorreccion(s("PROPUESTA", true, true), "ENTREGADA", true)).toBe(false);
    expect(topeDetuvoLaCorreccion(s("PENDIENTE", false), "ENTREGADA", true)).toBe(false);
    expect(topeDetuvoLaCorreccion(s("PENDIENTE", true), "APROBADA", true)).toBe(false);
    expect(topeDetuvoLaCorreccion(s("PENDIENTE", true), "ENTREGADA", false)).toBe(false);
  });
});

describe("ordenesConFallaComun y textoCosto", () => {
  it("pasa ids a números de consigna, en orden, y descarta los que no están", () => {
    const consignas = [
      { id: "c1", orden: 1 },
      { id: "c2", orden: 2 },
      { id: "c3", orden: 3 },
    ];
    expect(ordenesConFallaComun(["c3", "zz", "c1"], consignas)).toEqual([1, 3]);
  });

  it("el costo en dólares con coma", () => {
    expect(textoCosto(0.04)).toBe("US$ 0,04");
    expect(textoCosto(1.2345)).toBe("US$ 1,23");
    expect(textoCosto(0.001)).toBe("menos de US$ 0,01");
    expect(textoCosto(0)).toBe("US$ 0");
  });
});
