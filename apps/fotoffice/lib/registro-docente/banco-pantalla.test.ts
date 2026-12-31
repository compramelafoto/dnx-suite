import { describe, expect, it } from "vitest";
import { MAX_ITEMS_DOCUMENTO, validarConsigna } from "./banco";
import {
  agruparRecursos,
  aplanarMateriales,
  gruposDeMateriales,
  leerRenglones,
  marcarCorrecta,
  moverEnLista,
  quitarDeLista,
  resumenEnunciado,
  sanearEntradaConsigna,
  sanearItemsDocumento,
  textoConsignasPorTipo,
  textoDocumento,
  textoUsos,
  totalDelEditor,
  urlPdf,
} from "./banco-pantalla";

const UNIDADES = [
  {
    id: "u1",
    titulo: "La luz",
    materiales: [{ id: "m1", titulo: "Apunte de luz", tipo: "ARCHIVO" }],
    clases: [
      { id: "c1", numero: 1, titulo: "Luz dura", materiales: [{ id: "m2", titulo: "Video", tipo: "ENLACE" }] },
      { id: "c2", numero: 2, titulo: "Luz suave", materiales: [] },
    ],
  },
  {
    id: "u2",
    titulo: "El color",
    materiales: [],
    clases: [{ id: "c3", numero: 3, titulo: "Temperatura", materiales: [{ id: "m3", titulo: "Libro", tipo: "REFERENCIA" }] }],
  },
];

describe("textoUsos", () => {
  it("dice cuántos documentos usan la consigna", () => {
    expect(textoUsos(0)).toBe("Sin usar");
    expect(textoUsos(1)).toBe("En 1 documento");
    expect(textoUsos(3)).toBe("En 3 documentos");
  });
});

describe("resumenEnunciado", () => {
  it("deja igual un texto corto y junta los espacios y saltos de línea", () => {
    expect(resumenEnunciado("Explicá  la luz\ndura.")).toBe("Explicá la luz dura.");
  });

  it("corta en 80 caracteres sin partir una palabra y agrega «…»", () => {
    const largo = "Observá la fotografía de la página doce y explicá con tus palabras qué tipo de luz eligió el fotógrafo y por qué.";
    const r = resumenEnunciado(largo);
    expect(r.endsWith("…")).toBe(true);
    const sinPuntos = r.slice(0, -1);
    expect(sinPuntos.length).toBeLessThanOrEqual(80);
    expect(largo.startsWith(sinPuntos)).toBe(true);
    // la palabra siguiente no quedó partida
    expect(largo[sinPuntos.length]).toBe(" ");
    expect(sinPuntos.endsWith(" ")).toBe(false);
  });

  it("un texto de exactamente 80 caracteres no se corta", () => {
    const t = "a".repeat(80);
    expect(resumenEnunciado(t)).toBe(t);
  });

  it("una sola palabra larguísima se corta igual en 80", () => {
    const r = resumenEnunciado("x".repeat(200));
    expect(r).toBe(`${"x".repeat(80)}…`);
  });
});

describe("materiales de la planificación", () => {
  it("aplanarMateriales trae los de la unidad y los de sus clases, con la clase", () => {
    expect(aplanarMateriales(UNIDADES)).toEqual([
      { id: "m1", titulo: "Apunte de luz", tipo: "ARCHIVO", unidadId: "u1", claseId: null, clase: null },
      { id: "m2", titulo: "Video", tipo: "ENLACE", unidadId: "u1", claseId: "c1", clase: "Clase 1: Luz dura" },
      { id: "m3", titulo: "Libro", tipo: "REFERENCIA", unidadId: "u2", claseId: "c3", clase: "Clase 3: Temperatura" },
    ]);
  });

  it("gruposDeMateriales agrupa por unidad y por clase, sin grupos vacíos", () => {
    const g = gruposDeMateriales(UNIDADES);
    expect(g.map((x) => [x.titulo, x.materiales.map((m) => m.id)])).toEqual([
      ["Unidad 1: La luz", ["m1"]],
      ["Unidad 1 · Clase 1: Luz dura", ["m2"]],
      ["Unidad 2 · Clase 3: Temperatura", ["m3"]],
    ]);
  });

  it("gruposDeMateriales no pasa al navegador más que id, título y tipo", () => {
    const conDeMas = [{ ...UNIDADES[0], materiales: [{ id: "m1", titulo: "A", tipo: "ARCHIVO", clave: "secreta/r2" }], clases: [] }];
    expect(gruposDeMateriales(conDeMas)[0].materiales).toEqual([{ id: "m1", titulo: "A", tipo: "ARCHIVO" }]);
  });
});

describe("agruparRecursos", () => {
  const documentos = [
    { id: "d1", unidadId: "u1", tipo: "TP" as const, titulo: "TP luz" },
    { id: "d2", unidadId: "u1", tipo: "PRUEBA" as const, titulo: "Prueba" },
    { id: "d3", unidadId: "u1", tipo: "RECUPERATORIO" as const, titulo: "Recup" },
    { id: "d4", unidadId: "u1", tipo: "GUIA" as const, titulo: "Guía" },
    { id: "d5", unidadId: null, tipo: "INTEGRADORA" as const, titulo: "Final" },
    { id: "d6", unidadId: "u2", tipo: "CUADERNILLO" as const, titulo: "Cuadernillo" },
    { id: "d7", unidadId: "u1", tipo: "INTEGRADORA" as const, titulo: "Integradora 1" },
  ];
  const consignas = [
    { unidadId: "u1", tipo: "DESARROLLO" as const },
    { unidadId: "u1", tipo: "DESARROLLO" as const },
    { unidadId: "u1", tipo: "VERDADERO_FALSO" as const },
    { unidadId: "u2", tipo: "OPCION_MULTIPLE" as const },
  ];

  it("devuelve por unidad los cinco bloques en orden y los documentos sin unidad aparte", () => {
    const r = agruparRecursos(UNIDADES, documentos, consignas, aplanarMateriales(UNIDADES));
    expect(r.unidades.map((u) => [u.numero, u.titulo])).toEqual([[1, "La luz"], [2, "El color"]]);
    const u1 = r.unidades[0];
    expect(u1.bloques.map((b) => b.titulo)).toEqual([
      "Material de estudio",
      "Actividades y consignas",
      "Trabajos prácticos",
      "Evaluaciones",
      "Guías y cuadernillos",
    ]);
    const [mat, cons, tps, evals, guias] = u1.bloques;
    expect(mat.clave === "material" && mat.materiales.map((m) => [m.titulo, m.clase])).toEqual([
      ["Apunte de luz", null],
      ["Video", "Clase 1: Luz dura"],
    ]);
    expect(cons.clave === "consignas" && cons.total).toBe(3);
    expect(cons.clave === "consignas" && cons.porTipo).toEqual([
      { tipo: "DESARROLLO", nombre: "Desarrollo", cantidad: 2 },
      { tipo: "VERDADERO_FALSO", nombre: "Verdadero o falso", cantidad: 1 },
    ]);
    expect(tps.clave === "tps" && tps.documentos.map((d) => d.id)).toEqual(["d1"]);
    expect(tps.clave === "tps" && tps.tipos).toEqual(["TP"]);
    expect(evals.clave === "evaluaciones" && evals.documentos.map((d) => d.id)).toEqual(["d2", "d3", "d7"]);
    expect(evals.clave === "evaluaciones" && evals.tipos).toEqual(["PRUEBA", "RECUPERATORIO", "INTEGRADORA"]);
    expect(guias.clave === "guias" && guias.documentos.map((d) => d.id)).toEqual(["d4"]);
    expect(guias.clave === "guias" && guias.tipos).toEqual(["GUIA", "CUADERNILLO"]);

    const u2 = r.unidades[1];
    expect(u2.bloques[4].clave === "guias" && u2.bloques[4].documentos.map((d) => d.id)).toEqual(["d6"]);
    expect(r.sinUnidad.map((d) => d.id)).toEqual(["d5"]);
  });

  it("un documento cuya unidad ya no está pasa a «De toda la planificación»", () => {
    const r = agruparRecursos(UNIDADES, [{ id: "dx", unidadId: "borrada", tipo: "TP" as const }], [], []);
    expect(r.sinUnidad.map((d) => d.id)).toEqual(["dx"]);
  });

  it("textoConsignasPorTipo resume la cantidad por tipo", () => {
    expect(textoConsignasPorTipo([])).toBe("Todavía no hay consignas.");
    expect(
      textoConsignasPorTipo([
        { tipo: "DESARROLLO", nombre: "Desarrollo", cantidad: 2 },
        { tipo: "OPCION_MULTIPLE", nombre: "Opción múltiple", cantidad: 1 },
      ]),
    ).toBe("2 de desarrollo · 1 de opción múltiple");
  });
});

describe("opciones de una opción múltiple", () => {
  const base = [
    { texto: "Roja", correcta: false },
    { texto: "Azul", correcta: true },
    { texto: "Verde", correcta: false },
  ];

  it("marcarCorrecta deja una sola marcada", () => {
    expect(marcarCorrecta(base, 2).map((o) => o.correcta)).toEqual([false, false, true]);
  });

  it("al subir o bajar, la marca sigue al texto", () => {
    const subida = moverEnLista(base, 1, -1);
    expect(subida).toEqual([
      { texto: "Azul", correcta: true },
      { texto: "Roja", correcta: false },
      { texto: "Verde", correcta: false },
    ]);
    const bajada = moverEnLista(subida, 0, 1);
    expect(bajada).toEqual(base);
    // fuera de rango no cambia nada
    expect(moverEnLista(base, 0, -1)).toEqual(base);
    expect(moverEnLista(base, 2, 1)).toEqual(base);
  });

  it("al borrar otra opción, la marca sigue al texto", () => {
    const r = quitarDeLista(base, 0);
    expect(r).toEqual([
      { texto: "Azul", correcta: true },
      { texto: "Verde", correcta: false },
    ]);
  });

  it("si se borra la correcta, ninguna queda marcada y la validación pide elegir otra", () => {
    const r = quitarDeLista(base, 1);
    expect(r.some((o) => o.correcta)).toBe(false);
    const v = validarConsigna({ tipo: "OPCION_MULTIPLE", enunciado: "¿Cuál?", puntaje: "1", opciones: r });
    expect(v).toEqual({ ok: false, error: "Marcá una sola opción correcta." });
  });
});

describe("lo que llega del formulario", () => {
  it("leerRenglones pasa el texto a número", () => {
    expect(leerRenglones("8")).toBe(8);
    expect(leerRenglones(" 12 ")).toBe(12);
    expect(leerRenglones("")).toBeNull();
    expect(leerRenglones(null)).toBeNull();
    expect(leerRenglones(5)).toBe(5);
    expect(Number.isNaN(leerRenglones("seis"))).toBe(true);
    expect(Number.isNaN(leerRenglones({}))).toBe(true);
  });

  it("sanearEntradaConsigna arma la entrada campo por campo y no copia de más", () => {
    const e = sanearEntradaConsigna({
      tipo: "DESARROLLO",
      enunciado: "Explicá",
      puntaje: "2,5",
      renglones: "10",
      respuestaEsperada: "Algo",
      temas: "luz",
      planificacionId: "otra",
      archivadaAt: "hoy",
    });
    expect(e).toEqual({
      tipo: "DESARROLLO",
      enunciado: "Explicá",
      puntaje: "2,5",
      opciones: [],
      verdadera: null,
      pideJustificacion: false,
      puntosJustificacion: null,
      respuestaJustificacion: null,
      respuestaEsperada: "Algo",
      renglones: 10,
      temas: "luz",
    });
    const v = validarConsigna(e);
    expect(v.ok && v.datos).toMatchObject({ puntaje: 2.5, renglones: 10 });
  });

  it("sanearEntradaConsigna descarta tipos raros", () => {
    const e = sanearEntradaConsigna({
      tipo: 3,
      enunciado: { x: 1 },
      puntaje: [],
      opciones: [{ texto: "A", correcta: "sí" }, "B", { texto: 4, correcta: true }],
      verdadera: "true",
      pideJustificacion: "true",
      renglones: "",
    });
    expect(e).toMatchObject({
      tipo: "",
      enunciado: "",
      puntaje: "",
      opciones: [
        { texto: "A", correcta: false },
        { texto: "", correcta: false },
        { texto: "", correcta: true },
      ],
      verdadera: null,
      pideJustificacion: false,
      renglones: null,
    });
    expect(sanearEntradaConsigna(null).tipo).toBe("");
  });

  it("sanearEntradaConsigna conserva el verdadero/falso y su justificación", () => {
    const e = sanearEntradaConsigna({
      tipo: "VERDADERO_FALSO",
      enunciado: "La luz dura suaviza.",
      puntaje: 1,
      verdadera: false,
      pideJustificacion: true,
      puntosJustificacion: "1,5",
      respuestaJustificacion: "La endurece",
    });
    const v = validarConsigna(e);
    expect(v.ok && v.datos).toMatchObject({ verdadera: false, pideJustificacion: true, puntosJustificacion: 1.5, respuestaJustificacion: "La endurece" });
  });

  it("sanearItemsDocumento arma cada ítem campo por campo", () => {
    expect(
      sanearItemsDocumento([
        { consignaId: "c1", texto: null, puntaje: "2,5", extra: 1 },
        { consignaId: null, texto: "Leé", puntaje: null },
        { consignaId: 4, texto: 5, puntaje: {} },
        "nada",
      ]),
    ).toEqual([
      { consignaId: "c1", texto: null, puntaje: "2,5" },
      { consignaId: null, texto: "Leé", puntaje: null },
      { consignaId: null, texto: null, puntaje: null },
    ]);
    expect(sanearItemsDocumento("x")).toEqual([]);
    // se corta un poco después del tope, así el servidor avisa que hay de más
    const muchos = Array.from({ length: 500 }, () => ({ consignaId: "c", texto: null, puntaje: null }));
    expect(sanearItemsDocumento(muchos).length).toBe(MAX_ITEMS_DOCUMENTO + 1);
  });
});

describe("totalDelEditor", () => {
  it("suma el puntaje propio del ítem o el de la consigna, más la justificación", () => {
    const consignas = {
      a: { puntaje: 2, puntosJustificacion: null },
      b: { puntaje: 1, puntosJustificacion: 1.5 },
    };
    expect(
      totalDelEditor(
        [
          { consignaId: "a", puntaje: "3,5" },
          { consignaId: "b", puntaje: "" },
          { consignaId: null, puntaje: "" },
          { consignaId: "a", puntaje: "cualquiera" },
          { consignaId: "perdida", puntaje: "4" },
        ],
        consignas,
      ),
    ).toBe(8);
  });
});

describe("urlPdf", () => {
  it("arma el enlace al PDF con versión, clave y curso", () => {
    expect(urlPdf("p1", "d1", { version: "todas" })).toBe("/registro-docente/planificaciones/p1/documentos/d1/pdf?version=todas");
    expect(urlPdf("p1", "d1", { version: "B", clave: true, curso: "k 1" })).toBe(
      "/registro-docente/planificaciones/p1/documentos/d1/pdf?version=B&clave=1&curso=k+1",
    );
    expect(urlPdf("p1", "d1", { version: "todas", curso: null, clave: false })).toBe(
      "/registro-docente/planificaciones/p1/documentos/d1/pdf?version=todas",
    );
  });
});

describe("textoDocumento", () => {
  it("resume tipo, ítems, puntos (si lleva nota) y versiones", () => {
    expect(textoDocumento({ tipo: "PRUEBA", items: 3, puntos: 10, versiones: 2 })).toBe("Prueba escrita · 3 ítems · 10 puntos · 2 versiones");
    expect(textoDocumento({ tipo: "TP", items: 1, puntos: 1.5, versiones: 1 })).toBe("Trabajo práctico · 1 ítem · 1,5 puntos");
    expect(textoDocumento({ tipo: "GUIA", items: 0, puntos: 0, versiones: 1 })).toBe("Guía · sin ítems");
  });
});
