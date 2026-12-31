import { describe, expect, it } from "vitest";
import {
  llevaNota,
  admiteVersiones,
  materialesDelDocumento,
  puntosDeItem,
  puntosTotales,
  validarConsigna,
  NOMBRE_TIPO_CONSIGNA,
  NOMBRE_TIPO_DOCUMENTO,
  type ConsignaEntrada,
} from "./banco";

const base = (o: Partial<ConsignaEntrada> = {}): ConsignaEntrada => ({
  tipo: "DESARROLLO",
  enunciado: "Explicá la regla de los tercios.",
  puntaje: 2,
  ...o,
});
const error = (e: ConsignaEntrada) => {
  const r = validarConsigna(e);
  if (r.ok) throw new Error("Se esperaba un error");
  return r.error;
};
const datos = (e: ConsignaEntrada) => {
  const r = validarConsigna(e);
  if (!r.ok) throw new Error(r.error);
  return r.datos;
};

describe("tipos de documento", () => {
  it("llevan nota y versiones solo los que se evalúan", () => {
    for (const t of ["TP", "PRUEBA", "RECUPERATORIO", "INTEGRADORA"] as const) {
      expect(llevaNota(t)).toBe(true);
      expect(admiteVersiones(t)).toBe(true);
    }
    for (const t of ["GUIA", "CUADERNILLO"] as const) {
      expect(llevaNota(t)).toBe(false);
      expect(admiteVersiones(t)).toBe(false);
    }
  });
  it("tiene nombres para mostrar", () => {
    expect(NOMBRE_TIPO_CONSIGNA.OPCION_MULTIPLE).toBe("Opción múltiple");
    expect(NOMBRE_TIPO_DOCUMENTO.TP).toBe("Trabajo práctico");
  });
});

describe("validarConsigna: campos comunes", () => {
  it("pide el enunciado", () => {
    expect(error(base({ enunciado: "" }))).toBe("Escribí el enunciado.");
    expect(error(base({ enunciado: "   " }))).toBe("Escribí el enunciado.");
  });
  it("controla el puntaje", () => {
    const msg = "El puntaje tiene que ser un número mayor que 0 y de hasta 100.";
    for (const p of [0, -1, 101, "abc", ""]) expect(error(base({ puntaje: p }))).toBe(msg);
    expect(datos(base({ puntaje: "2,5" })).puntaje).toBe(2.5);
    expect(datos(base({ puntaje: 100 })).puntaje).toBe(100);
  });
  it("rechaza un tipo desconocido", () => {
    expect(error(base({ tipo: "OTRO" }))).toBe("Elegí el tipo de consigna.");
  });
  it("recorta textos y deja en null los vacíos", () => {
    const d = datos(base({ enunciado: "  Hola  ", respuestaEsperada: "   ", temas: " luz " }));
    expect(d.enunciado).toBe("Hola");
    expect(d.respuestaEsperada).toBeNull();
    expect(d.temas).toBe("luz");
  });
});

describe("validarConsigna: opción múltiple", () => {
  const om = (opciones: { texto: string; correcta: boolean }[]) => base({ tipo: "OPCION_MULTIPLE", opciones });
  it("pide de 2 a 6 opciones", () => {
    expect(error(om([{ texto: "a", correcta: true }]))).toContain("de 2 a 6 opciones");
    const siete = Array.from({ length: 7 }, (_, i) => ({ texto: `o${i}`, correcta: i === 0 }));
    expect(error(om(siete))).toBe("Una opción múltiple lleva de 2 a 6 opciones.");
    expect(error(base({ tipo: "OPCION_MULTIPLE" }))).toContain("de 2 a 6 opciones");
  });
  it("no admite opciones vacías", () => {
    expect(error(om([{ texto: "a", correcta: true }, { texto: "  ", correcta: false }]))).toBe("Hay una opción sin texto.");
  });
  it("exige una sola correcta", () => {
    const msg = "Marcá una sola opción correcta.";
    expect(error(om([{ texto: "a", correcta: false }, { texto: "b", correcta: false }]))).toBe(msg);
    expect(error(om([{ texto: "a", correcta: true }, { texto: "b", correcta: true }]))).toBe(msg);
  });
  it("guarda los textos y el índice de la correcta", () => {
    const d = datos(om([{ texto: "a", correcta: false }, { texto: "b", correcta: true }]));
    expect(d.opciones).toEqual(["a", "b"]);
    expect(d.correcta).toBe(1);
    expect(d.verdadera).toBeNull();
    expect(d.pideJustificacion).toBe(false);
    expect(d.renglones).toBe(6);
  });
  it("la marca sigue al texto cuando se reordenan", () => {
    const d = datos(om([{ texto: "b", correcta: true }, { texto: "a", correcta: false }]));
    expect(d.opciones).toEqual(["b", "a"]);
    expect(d.correcta).toBe(0);
  });
});

describe("validarConsigna: verdadero o falso", () => {
  const vf = (o: Partial<ConsignaEntrada>) => base({ tipo: "VERDADERO_FALSO", ...o });
  it("pide indicar si es verdadera o falsa", () => {
    expect(error(vf({}))).toBe("Indicá si la afirmación es verdadera o falsa.");
    expect(error(vf({ verdadera: null }))).toBe("Indicá si la afirmación es verdadera o falsa.");
  });
  it("la justificación solo se pide si es falsa", () => {
    expect(error(vf({ verdadera: true, pideJustificacion: true, puntosJustificacion: 1 }))).toBe(
      "Solo se pide justificar cuando la afirmación es falsa.",
    );
  });
  it("si pide justificación necesita puntos", () => {
    const msg = "Poné los puntos de la justificación.";
    expect(error(vf({ verdadera: false, pideJustificacion: true, puntosJustificacion: "" }))).toBe(msg);
    expect(error(vf({ verdadera: false, pideJustificacion: true, puntosJustificacion: null }))).toBe(msg);
    expect(error(vf({ verdadera: false, pideJustificacion: true, puntosJustificacion: 0 }))).toBe(msg);
    expect(error(vf({ verdadera: false, pideJustificacion: true, puntosJustificacion: 101 }))).toBe(msg);
  });
  it("guarda la justificación con sus puntos y su respuesta", () => {
    const d = datos(vf({ verdadera: false, pideJustificacion: true, puntosJustificacion: "1,5", respuestaJustificacion: " porque sí " }));
    expect(d.verdadera).toBe(false);
    expect(d.pideJustificacion).toBe(true);
    expect(d.puntosJustificacion).toBe(1.5);
    expect(d.respuestaJustificacion).toBe("porque sí");
    expect(d.opciones).toBeNull();
    expect(d.correcta).toBeNull();
  });
  it("sin justificación deja puntos y respuesta en null", () => {
    const d = datos(vf({ verdadera: false, puntosJustificacion: 2, respuestaJustificacion: "x" }));
    expect(d.pideJustificacion).toBe(false);
    expect(d.puntosJustificacion).toBeNull();
    expect(d.respuestaJustificacion).toBeNull();
  });
});

describe("validarConsigna: desarrollo", () => {
  it("controla los renglones", () => {
    expect(error(base({ renglones: 0 }))).toBeTruthy();
    expect(error(base({ renglones: 31 }))).toBeTruthy();
    expect(datos(base({ renglones: 30 })).renglones).toBe(30);
    expect(datos(base()).renglones).toBe(6);
    expect(datos(base({ renglones: null })).renglones).toBe(6);
  });
  it("ignora opciones, correcta, verdadera y justificación", () => {
    const d = datos(
      base({
        opciones: [{ texto: "a", correcta: true }, { texto: "b", correcta: false }],
        verdadera: true,
        pideJustificacion: true,
        puntosJustificacion: 3,
        respuestaJustificacion: "x",
      }),
    );
    expect(d.opciones).toBeNull();
    expect(d.correcta).toBeNull();
    expect(d.verdadera).toBeNull();
    expect(d.pideJustificacion).toBe(false);
    expect(d.puntosJustificacion).toBeNull();
    expect(d.respuestaJustificacion).toBeNull();
  });
});

describe("puntos", () => {
  it("usa el del ítem o el de la consigna, más la justificación", () => {
    const c = { puntaje: 2, pideJustificacion: true, puntosJustificacion: 1 };
    expect(puntosDeItem({ puntaje: null }, c)).toBe(3);
    expect(puntosDeItem({ puntaje: 4 }, c)).toBe(5);
    expect(puntosDeItem({ puntaje: null }, { puntaje: 2, pideJustificacion: false, puntosJustificacion: 1 })).toBe(2);
  });
  it("redondea a 2 decimales", () => {
    expect(puntosDeItem({ puntaje: 0.1 }, { puntaje: 1, pideJustificacion: true, puntosJustificacion: 0.2 })).toBe(0.3);
    expect(puntosTotales([{ puntos: 0.1 }, { puntos: 0.2 }])).toBe(0.3);
    expect(puntosTotales([])).toBe(0);
  });
});

describe("materialesDelDocumento", () => {
  it("une sin repetir, en orden de primera aparición", () => {
    const r = materialesDelDocumento([
      { materiales: [{ id: "m1" }, { id: "m2" }] },
      { materiales: [{ id: "m1" }] },
      { materiales: [{ id: "m3" }] },
    ]);
    expect(r.map((m) => m.id)).toEqual(["m1", "m2", "m3"]);
  });
});
