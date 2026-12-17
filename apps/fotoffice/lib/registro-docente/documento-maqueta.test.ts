import { describe, expect, it } from "vitest";
import type { DocumentoParaImprimir } from "./banco-servidor";
import {
  maquetarDocumento,
  sanearWinAnsi,
  textoDePuntos,
  type Encabezado,
  type OpcionesImpresion,
  type Pagina,
  type Pieza,
} from "./documento-maqueta";
import { armarVersion } from "./versiones";

const medir = (t: string, tam: number) => t.length * tam * 0.5;
const ANCHO_UTIL = 595.28 - 2 * 50;
const ALTO_MAX = 791.89;

type Item = DocumentoParaImprimir["items"][number];
type ItemConsigna = Exclude<Item, { tipo: null }>;

function consigna(id: string, cambios: Partial<ItemConsigna> = {}): ItemConsigna {
  return {
    id,
    tipo: "DESARROLLO",
    enunciado: `Enunciado ${id}`,
    opciones: null,
    correcta: null,
    verdadera: null,
    pideJustificacion: false,
    puntosJustificacion: null,
    respuestaJustificacion: null,
    respuestaEsperada: null,
    renglones: 6,
    puntos: 2,
    ...cambios,
  };
}

function documento(cambios: Partial<DocumentoParaImprimir> = {}): DocumentoParaImprimir {
  return {
    tipo: "PRUEBA",
    titulo: "La luz",
    instrucciones: "Respondé con lapicera.",
    versiones: 1,
    semilla: "semilla",
    materia: "Fotografía",
    anio: "2027",
    items: [consigna("c1"), consigna("c2"), consigna("c3")],
    puntosTotales: 6,
    materiales: [],
    ...cambios,
  };
}

const encabezado: Encabezado = {
  escuela: "Escuela Normal",
  curso: "3.º A",
  materia: "Fotografía",
  docente: "Belén",
  fecha: null,
  logo: true,
};
const op = (cambios: Partial<OpcionesImpresion> = {}): OpcionesImpresion => ({
  letra: null,
  conClave: false,
  encabezado,
  ...cambios,
});

const textos = (p: Pagina) => p.piezas.flatMap((x) => (x.tipo === "texto" ? [x] : []));
const todosLosTextos = (ps: Pagina[]) => ps.flatMap(textos).map((t) => t.texto);
const tiene = (ps: Pagina[], s: string) => todosLosTextos(ps).some((t) => t.includes(s));

function dentroDeLaHoja(ps: Pagina[]) {
  for (const p of ps)
    for (const x of p.piezas) {
      const ys: number[] =
        x.tipo === "linea" ? [x.y1, x.y2] : x.tipo === "rect" || x.tipo === "logo" ? [x.y, x.y + x.alto] : [x.y];
      for (const y of ys) {
        expect(y).toBeGreaterThanOrEqual(50);
        expect(y).toBeLessThanOrEqual(ALTO_MAX);
      }
    }
}

describe("maquetarDocumento", () => {
  it("una prueba de 3 consignas entra en una hoja con nombre, nota y pie", () => {
    const ps = maquetarDocumento(documento(), op(), medir);
    expect(ps).toHaveLength(1);
    expect(tiene(ps, "Nombre y apellido:")).toBe(true);
    expect(ps[0].piezas.some((x) => x.tipo === "rect")).toBe(true);
    expect(tiene(ps, "Hoja 1 de 1")).toBe(true);
    expect(tiene(ps, "Fecha: ____")).toBe(true);
    expect(ps[0].piezas.some((x) => x.tipo === "logo")).toBe(true);
    expect(tiene(ps, "1. Enunciado c1 (2 puntos)")).toBe(true);
    expect(tiene(ps, "3. Enunciado c3")).toBe(true);
    // Desarrollo: 6 renglones por consigna, separados 22 puntos.
    const lineas = ps[0].piezas.filter((x): x is Extract<Pieza, { tipo: "linea" }> => x.tipo === "linea" && x.x1 === 50 && x.x2 === 50 + ANCHO_UTIL);
    expect(lineas.length).toBeGreaterThanOrEqual(18);
    expect(Math.abs(lineas[0].y1 - lineas[1].y1)).toBeCloseTo(22);
    dentroDeLaHoja(ps);
  });

  it("respeta el orden del encabezado", () => {
    const ps = maquetarDocumento(documento({ versiones: 2 }), op({ letra: "B", encabezado: { ...encabezado, fecha: "17/12/2026" } }), medir);
    const t = todosLosTextos(ps);
    const pos = (s: string) => t.findIndex((x) => x.includes(s));
    const orden = ["Escuela Normal", "3.º A", "Fotografía", "Belén", "Fecha: 17/12/2026", "Prueba escrita", "Nombre y apellido:", "Versión B"].map(pos);
    expect(orden.every((v) => v >= 0)).toBe(true);
    expect([...orden].sort((a, b) => a - b)).toEqual(orden);
  });

  it("con letra B y dos versiones muestra «Versión B» y el orden de armarVersion", () => {
    const items = ["c1", "c2", "c3", "c4", "c5"].map((id) => consigna(id, { renglones: 1 }));
    const doc = documento({ versiones: 2, items, semilla: "abc" });
    const ps = maquetarDocumento(doc, op({ letra: "B" }), medir);
    expect(tiene(ps, "Versión B")).toBe(true);
    const esperado = armarVersion(
      items.map((i) => ({ id: i.id, tipo: i.tipo, opciones: i.opciones })),
      "abc",
      "B",
    ).map((v) => v.id);
    const vistos = todosLosTextos(ps).flatMap((x) => {
      const m = x.match(/Enunciado (c\d)/);
      return m ? [m[1]] : [];
    });
    expect(vistos).toEqual(esperado);
    expect(vistos).not.toEqual(["c1", "c2", "c3", "c4", "c5"]);
  });

  it("con una sola versión no muestra «Versión»", () => {
    const ps = maquetarDocumento(documento(), op({ letra: "B" }), medir);
    expect(tiene(ps, "Versión")).toBe(false);
  });

  it("una guía no tiene recuadro de nota ni versión", () => {
    const doc = documento({ tipo: "GUIA", versiones: 2, items: [consigna("c1"), { id: "b1", tipo: null, texto: "Leé el texto." }] });
    const ps = maquetarDocumento(doc, op({ letra: "B" }), medir);
    expect(ps.some((p) => p.piezas.some((x) => x.tipo === "rect"))).toBe(false);
    expect(tiene(ps, "Versión")).toBe(false);
    expect(tiene(ps, "Leé el texto.")).toBe(true);
    expect(tiene(ps, "1. Enunciado c1")).toBe(true);
  });

  it("con clave: un círculo relleno por pregunta, en la fila de la opción correcta original", () => {
    const opciones = ["Opción A", "Opción B", "Opción C", "Opción D"];
    // Una semilla en la que la versión B mueve la opción 2 de lugar.
    let semilla = "";
    for (let i = 0; i < 100 && !semilla; i++) {
      const v = armarVersion([{ id: "om1", tipo: "OPCION_MULTIPLE", opciones }], `s${i}`, "B");
      if (v[0].ordenOpciones![2] !== 2) semilla = `s${i}`;
    }
    expect(semilla).not.toBe("");
    const doc = documento({
      versiones: 2,
      semilla,
      items: [
        consigna("om1", { tipo: "OPCION_MULTIPLE", opciones, correcta: 2, renglones: 6 }),
        consigna("vf1", { tipo: "VERDADERO_FALSO", verdadera: false, pideJustificacion: true, respuestaJustificacion: "Porque no." }),
        consigna("d1", { respuestaEsperada: "La luz entra." }),
      ],
    });
    const ps = maquetarDocumento(doc, op({ letra: "B", conClave: true }), medir);
    const piezas = ps.flatMap((p) => p.piezas);
    const rellenos = piezas.filter((x): x is Extract<Pieza, { tipo: "circulo" }> => x.tipo === "circulo" && x.relleno);
    expect(rellenos).toHaveLength(2);
    const textosY = piezas.flatMap((x) => (x.tipo === "texto" ? [x] : []));
    const masCercano = (y: number, x: number) =>
      textosY.filter((t) => t.x > x).sort((a, b) => Math.abs(a.y - y) - Math.abs(b.y - y))[0].texto;
    // La versión B también mezcla las consignas: se mira cada círculo relleno sin suponer el orden.
    const marcados = rellenos.map((c) => masCercano(c.y, c.x));
    expect(marcados.filter((t) => t.includes("Opción C"))).toHaveLength(1);
    expect(marcados.filter((t) => t === "F")).toHaveLength(1);
    expect(tiene(ps, "— Clave")).toBe(true);
    expect(tiene(ps, "Respuesta esperada:")).toBe(true);
    expect(tiene(ps, "La luz entra.")).toBe(true);
    expect(tiene(ps, "Justificación esperada:")).toBe(true);
    expect(tiene(ps, "Nombre y apellido:")).toBe(false);
    expect(piezas.some((x) => x.tipo === "rect")).toBe(false);
    // En la clave no hay renglones para responder.
    expect(piezas.some((x) => x.tipo === "linea" && x.x2 - x.x1 >= ANCHO_UTIL - 0.01)).toBe(false);
  });

  it("sin clave, verdadero/falso con justificación pide justificar con 3 renglones", () => {
    const doc = documento({ items: [consigna("vf1", { tipo: "VERDADERO_FALSO", verdadera: true, pideJustificacion: true, renglones: 6 })] });
    const ps = maquetarDocumento(doc, op(), medir);
    expect(tiene(ps, "Si es falsa, justificá:")).toBe(true);
    const lineas = ps[0].piezas.filter((x) => x.tipo === "linea" && x.x2 - x.x1 >= ANCHO_UTIL - 0.01);
    expect(lineas).toHaveLength(3);
    expect(ps[0].piezas.filter((x) => x.tipo === "circulo")).toHaveLength(2);
  });

  it("una consigna de 30 renglones al final de una hoja casi llena pasa a la hoja siguiente sin salirse", () => {
    const items = [
      ...Array.from({ length: 4 }, (_, i) => consigna(`r${i}`, { renglones: 6 })),
      consigna("larga", { renglones: 30 }),
    ];
    const ps = maquetarDocumento(documento({ items }), op(), medir);
    expect(ps.length).toBeGreaterThanOrEqual(2);
    const ultima = ps[ps.length - 1];
    expect(ultima.piezas.some((x) => x.tipo === "linea")).toBe(true);
    expect(ps.flatMap((p) => p.piezas).filter((x) => x.tipo === "linea" && x.x2 - x.x1 >= ANCHO_UTIL - 0.01)).toHaveLength(4 * 6 + 30);
    ps.forEach((_, i) => expect(tiene([ps[i]], `Hoja ${i + 1} de ${ps.length}`)).toBe(true));
    dentroDeLaHoja(ps);
  });

  it("el enunciado y sus opciones no se separan entre hojas", () => {
    const items = [
      ...Array.from({ length: 4 }, (_, i) => consigna(`r${i}`, { renglones: 6 })),
      consigna("om", { tipo: "OPCION_MULTIPLE", opciones: ["uno", "dos", "tres", "cuatro", "cinco", "seis"], correcta: 0 }),
    ];
    const ps = maquetarDocumento(documento({ items }), op(), medir);
    const hojaDe = (s: string) => ps.findIndex((p) => textos(p).some((t) => t.texto.includes(s)));
    const h = hojaDe("Enunciado om");
    expect(["a) uno", "f) seis"].map(hojaDe)).toEqual([h, h]);
    dentroDeLaHoja(ps);
  });

  it("un enunciado de 3.000 caracteres se reparte en líneas que no pasan el ancho útil", () => {
    const largo = "palabra ".repeat(375).trim() + " " + "x".repeat(200);
    const ps = maquetarDocumento(documento({ items: [consigna("c1", { enunciado: largo })] }), op(), medir);
    const ts = ps.flatMap(textos);
    expect(ts.filter((t) => t.texto.includes("palabra")).length).toBeGreaterThan(10);
    for (const t of ts) expect(t.x - 50 + medir(t.texto, t.tamano)).toBeLessThanOrEqual(ANCHO_UTIL + 0.01);
    dentroDeLaHoja(ps);
  });

  it("respeta los saltos de línea y sanea el texto de las piezas", () => {
    const ps = maquetarDocumento(documento({ instrucciones: "Primera → línea\nSegunda 👋 línea", items: [] }), op(), medir);
    expect(tiene(ps, "Primera -> línea")).toBe(true);
    expect(tiene(ps, "Segunda línea")).toBe(true);
  });
});

describe("sanearWinAnsi", () => {
  it("reemplaza lo que Helvetica no dibuja y conserva tildes y comillas latinas", () => {
    const r = sanearWinAnsi("Hola 👋 ≈ → «sí»");
    expect(r).toContain("«sí»");
    expect(r).toContain("->");
    expect(r).toContain("~");
    expect(r).not.toContain("→");
    for (const ch of r) {
      const c = ch.codePointAt(0)!;
      expect(c <= 0xff || "€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ".includes(ch)).toBe(true);
    }
    expect(r).toBe("Hola ~ -> «sí»");
  });
});

describe("textoDePuntos", () => {
  it("usa singular, plural y coma decimal solo si hace falta", () => {
    expect(textoDePuntos(2)).toBe("(2 puntos)");
    expect(textoDePuntos(1)).toBe("(1 punto)");
    expect(textoDePuntos(2.5)).toBe("(2,5 puntos)");
    expect(textoDePuntos(2.25)).toBe("(2,25 puntos)");
  });
});
