import { describe, expect, it } from "vitest";
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, decodePDFRawStream } from "pdf-lib";
import { armarCuadernillo, type EntradaCuadernillo } from "./cuadernillo";
import {
  ESTILOS_EXPORTAR,
  SECCIONES_EXPORTAR,
  seccionesCompletas,
  seccionesSoloTitulos,
  type EstiloExportar,
  type OpcionesExportar,
  type SeccionExportar,
} from "./exportar-opciones";

/** Texto de cada página: pdf-lib escribe los textos como <hex> Tj en WinAnsi. */
function textoDePaginas(doc: PDFDocument): string[] {
  return doc.getPages().map((p) => {
    const c = p.node.Contents();
    if (!c) return "";
    const parte = (o: unknown) => Buffer.from(decodePDFRawStream(o as PDFRawStream).decode()).toString("latin1");
    const crudo = c instanceof PDFArray ? c.asArray().map((r) => parte(doc.context.lookup(r))).join("\n") : parte(c);
    return [...crudo.matchAll(/<([0-9A-Fa-f]*)>\s*Tj/g)].map((m) => Buffer.from(m[1], "hex").toString("latin1")).join(" ");
  });
}

async function pdfDe(n: number) {
  const d = await PDFDocument.create();
  for (let i = 0; i < n; i++) d.addPage([300, 300]);
  return d.save();
}

/** Cada sección lleva una marca única para buscarla en el PDF. */
function entrada(): EntradaCuadernillo {
  const clase = (n: number) => ({
    numero: n,
    titulo: `Titulo${n}`,
    temas: `ZQTEMAS${n} la Revolución de Mayo`,
    tarea: `ZQTAREA${n}`,
    paraTraer: `ZQTRAER${n} mapa`,
    tpModelo: { titulo: "TP", consignas: [{ texto: `ZQCONSIGNA${n}`, peso: 100 }] },
    notasPrivadas: `ZQNOTAS${n}`,
    materiales: [
      { tipo: "ENLACE" as const, titulo: `ZQENLACE${n}`, url: "https://ejemplo.org" },
      ...(n === 1 ? [{ tipo: "ARCHIVO" as const, titulo: "Guía", clave: "k1", nombreArchivo: "guia.pdf", mime: "application/pdf", tamano: 10 }] : []),
    ],
  });
  return {
    portada: { titulo: "Historia 3° A", lineas: ["ZQLINEAPORTADA"] },
    presentacion: "ZQPRESENTACION",
    unidades: [
      { titulo: "La colonia", descripcion: "ZQDESCUNIDAD1", clases: [clase(1), clase(2)] },
      { titulo: "Unidad 2: Independencia", descripcion: "ZQDESCUNIDAD2", clases: [clase(3)] },
    ],
  };
}

const PAGINAS_ADJUNTO = 2;
const leer = async () => pdfDe(PAGINAS_ADJUNTO);

async function armar(estilo: EstiloExportar, secciones: OpcionesExportar["secciones"]) {
  const bytes = await armarCuadernillo(entrada(), leer, { estilo, secciones });
  const doc = await PDFDocument.load(bytes);
  return { bytes, doc, paginas: textoDePaginas(doc), todo: textoDePaginas(doc).join(" ") };
}

const MARCA: Record<Exclude<SeccionExportar, "archivos" | "indice">, string> = {
  portada: "ZQLINEAPORTADA",
  descripcionPlan: "ZQPRESENTACION",
  descripcionUnidad: "ZQDESCUNIDAD1",
  temas: "ZQTEMAS1",
  tarea: "ZQTAREA1",
  paraTraer: "ZQTRAER1",
  tpModelo: "ZQCONSIGNA1",
  materiales: "ZQENLACE1",
  notasPrivadas: "ZQNOTAS1",
};

describe.each(ESTILOS_EXPORTAR)("estilo %s", (estilo) => {
  it("genera un PDF válido que se vuelve a abrir", async () => {
    const { bytes, doc } = await armar(estilo, seccionesCompletas());
    expect(Buffer.from(bytes.slice(0, 5)).toString()).toBe("%PDF-");
    expect(doc.getPageCount()).toBeGreaterThan(PAGINAS_ADJUNTO);
    for (const p of doc.getPages()) expect(p.getSize()).toEqual(expect.objectContaining({ width: expect.any(Number) }));
  });

  it("con todo apagado quedan los títulos de unidades y clases en una sola hoja", async () => {
    const { doc, todo } = await armar(estilo, seccionesSoloTitulos());
    expect(doc.getPageCount()).toBe(1);
    // El minimalista escribe la unidad en mayúsculas: se compara sin distinguir.
    for (const t of ["Titulo1", "Titulo2", "Titulo3", "La colonia", "Independencia"]) expect(todo.toLowerCase()).toContain(t.toLowerCase());
    for (const m of Object.values(MARCA)) expect(todo).not.toContain(m);
  });

  it.each(Object.keys(MARCA) as (keyof typeof MARCA)[])("la casilla «%s» agrega y saca su sección", async (s) => {
    const con = await armar(estilo, { ...seccionesSoloTitulos(), [s]: true });
    const sin = await armar(estilo, { ...seccionesCompletas(), notasPrivadas: true, [s]: false });
    expect(con.todo).toContain(MARCA[s]);
    expect(sin.todo).not.toContain(MARCA[s]);
  });

  it("la casilla «índice» agrega y saca el índice", async () => {
    const con = await armar(estilo, { ...seccionesSoloTitulos(), indice: true });
    const sin = await armar(estilo, { ...seccionesCompletas(), indice: false });
    expect(con.todo).toContain("Índice");
    expect(sin.todo).not.toContain("Índice");
  });

  it("la casilla «archivos» mete las páginas del adjunto o lo deja como archivo aparte", async () => {
    const base = { ...seccionesSoloTitulos(), materiales: true };
    const con = await armar(estilo, { ...base, archivos: true });
    const sin = await armar(estilo, base);
    expect(con.doc.getPageCount() - sin.doc.getPageCount()).toBeGreaterThanOrEqual(PAGINAS_ADJUNTO);
    expect(con.todo).toContain("(incluido a continuación)");
    expect(sin.todo).toContain("archivo aparte: guia.pdf");
  });

  it("el índice apunta a la página donde empieza cada clase", async () => {
    const { paginas } = await armar(estilo, { ...seccionesCompletas(), notasPrivadas: true });
    const indice = paginas.find((p) => p.includes("Índice")) ?? "";
    for (const n of [1, 2, 3]) {
      const fila = indice.match(new RegExp(`Clase ${n} · Titulo${n} (\\d+)`));
      expect(fila, `fila de la clase ${n}`).not.toBeNull();
      const pagina = Number(fila![1]);
      expect(paginas[pagina - 1]).toContain(`Clase ${n} · Titulo${n}`);
    }
  });
});

it("los estilos se distinguen: fuentes y hojas distintas para el mismo contenido", async () => {
  const fuentes = new Set<string>();
  const hojas = new Map<string, number>();
  for (const e of ESTILOS_EXPORTAR) {
    const { doc } = await armar(e, seccionesCompletas());
    const nombres: string[] = [];
    for (const [, obj] of doc.context.enumerateIndirectObjects()) {
      if (obj instanceof PDFDict && obj.get(PDFName.of("Type")) === PDFName.of("Font")) nombres.push(String(obj.get(PDFName.of("BaseFont"))));
    }
    fuentes.add(nombres.sort().join(","));
    hojas.set(e, doc.getPageCount());
  }
  expect(fuentes.size).toBeGreaterThanOrEqual(2); // el clásico usa Times
  expect(hojas.get("compacto")!).toBeLessThan(hojas.get("calido")!);
});

it("las notas privadas y el TP no aparecen si no vienen en la entrada aunque la casilla esté marcada", async () => {
  const e = entrada();
  for (const u of e.unidades) for (const c of u.clases) {
    c.notasPrivadas = null;
    c.tpModelo = null;
  }
  const doc = await PDFDocument.load(await armarCuadernillo(e, leer, { estilo: "calido", secciones: { ...seccionesCompletas(), notasPrivadas: true } }));
  const todo = textoDePaginas(doc).join(" ");
  expect(todo).not.toContain("ZQNOTAS");
  expect(todo).not.toContain("ZQCONSIGNA");
});

it(`hay ${SECCIONES_EXPORTAR.length} casillas y todas están probadas`, () => {
  expect([...Object.keys(MARCA), "indice", "archivos"].sort()).toEqual([...SECCIONES_EXPORTAR].sort());
});
