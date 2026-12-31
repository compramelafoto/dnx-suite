import { admiteVersiones, llevaNota, NOMBRE_TIPO_DOCUMENTO, type TipoDocumento } from "./banco";
import type { DocumentoParaImprimir } from "./banco-servidor";
import { esWinAnsi } from "./texto-pdf";
import { armarVersion, type LetraVersion } from "./versiones";

/**
 * Maquetado de los documentos para imprimir (TP, pruebas, guías, cuadernillos). Módulo PURO: no dibuja,
 * arma cada hoja A4 como una lista de piezas que después se dibujan con pdf-lib. Las coordenadas son
 * las de pdf-lib: el origen está abajo a la izquierda y la `y` de un texto es su línea de base.
 */

export type Medidor = (texto: string, tamano: number, negrita: boolean) => number; // ancho en puntos
export type Encabezado = {
  escuela: string | null;
  curso: string | null;
  materia: string;
  docente: string | null;
  fecha: string | null;
  logo: boolean;
};
export type OpcionesImpresion = { letra: LetraVersion | null; conClave: boolean; encabezado: Encabezado };
export type Pieza =
  | { tipo: "texto"; x: number; y: number; texto: string; tamano: number; negrita: boolean }
  | { tipo: "linea"; x1: number; y1: number; x2: number; y2: number; grosor: number }
  | { tipo: "circulo"; x: number; y: number; r: number; relleno: boolean }
  | { tipo: "rect"; x: number; y: number; ancho: number; alto: number }
  | { tipo: "logo"; x: number; y: number; ancho: number; alto: number };
export type Pagina = { piezas: Pieza[] };

const ANCHO_HOJA = 595.28;
const ALTO_HOJA = 841.89;
const MARGEN = 50;
const ANCHO_UTIL = ANCHO_HOJA - 2 * MARGEN;
const TOPE = ALTO_HOJA - MARGEN;
const TAM_PIE = 9;
/** Lo más bajo que puede llegar el contenido: deja lugar al pie «Hoja N de M». */
const PISO = MARGEN + TAM_PIE + 13;
const TAM_CUERPO = 11;
const TAM_TITULO = 14;
const RENGLON = 22;
const LOGO = 60;
const NOTA_ANCHO = 90;
const NOTA_ALTO = 50;
const SANGRIA_OPCION = 30;
const RADIO = 5;
const RENGLONES_JUSTIFICACION = 3;

// ───────────────────────── Saneado ─────────────────────────

const REEMPLAZOS: Record<string, string> = {
  "→": "->",
  "←": "<-",
  "↔": "<->",
  "⇒": "=>",
  "⇐": "<=",
  "≈": "~",
  "≃": "~",
  "≠": "!=",
  "≤": "<=",
  "≥": ">=",
  "−": "-",
  "‐": "-",
  "‑": "-",
  "′": "'",
  "″": '"',
  "✓": "v",
  "✔": "v",
  "✗": "x",
  "✘": "x",
  "∞": "infinito",
  " ": " ",
};

/** Deja sólo lo que Helvetica (WinAnsi) dibuja: reemplaza flechas y símbolos, y saca emoji y demás. */
export function sanearWinAnsi(t: string): string {
  const base = t.normalize("NFC").replace(/\r\n?/g, "\n").replace(/\t/g, " ");
  let out = "";
  for (const ch of base) {
    const c = ch.codePointAt(0) ?? 0;
    if (esWinAnsi(ch)) out += ch;
    else if (REEMPLAZOS[ch] !== undefined) out += REEMPLAZOS[ch];
    else if (c >= 0x2000 && c <= 0x200a) out += " ";
    else {
      // Letras con signos que WinAnsi no tiene (ā, ő…) o ligaduras (ﬁ): se prueba la forma descompuesta.
      const simple = ch.normalize("NFKD").replace(/[̀-ͯ]/g, "");
      if (simple && simple !== ch && [...simple].every(esWinAnsi)) out += simple;
    }
  }
  return out
    .split("\n")
    .map((l) => l.replace(/ {2,}/g, " ").trim())
    .join("\n");
}

const sinTildes = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/**
 * El título sin el nombre del tipo adelante, si la docente ya lo escribió («Prueba escrita: la luz»
 * → «la luz»). Se compara sin mayúsculas ni tildes y sólo si después viene algo que no es letra.
 * Devuelve `null` si el título no empieza con el tipo.
 */
export function tituloSinTipo(tipo: TipoDocumento, titulo: string): string | null {
  const nombre = sinTildes(NOMBRE_TIPO_DOCUMENTO[tipo]);
  const limpio = titulo.trim();
  if (!sinTildes(limpio).startsWith(nombre)) return null;
  const resto = limpio.slice(nombre.length);
  if (/^[\p{L}\p{N}]/u.test(resto)) return null;
  return resto.replace(/^[\s:.\-–—]+/, "");
}

/** «Prueba escrita: la luz», sin repetir el tipo si el título ya empieza con él. */
export function tituloConTipo(tipo: TipoDocumento, titulo: string): string {
  return tituloSinTipo(tipo, titulo) === null ? `${NOMBRE_TIPO_DOCUMENTO[tipo]}: ${titulo}` : titulo.trim();
}

/** «(2 puntos)», «(1 punto)», «(2,5 puntos)»: decimales sólo si hacen falta. */
export function textoDePuntos(n: number): string {
  const r = Math.round(n * 100) / 100;
  const numero = Number.isInteger(r) ? String(r) : r.toFixed(2).replace(/0$/, "").replace(".", ",");
  return `(${numero} ${r === 1 ? "punto" : "puntos"})`;
}

// ───────────────────────── Partir en líneas ─────────────────────────

/** Parte un texto (ya saneado) por palabras; respeta los saltos de línea y corta las palabras que no entran. */
function partir(texto: string, anchoPrimera: number, ancho: number, tamano: number, negrita: boolean, medir: Medidor): string[] {
  const lineas: string[] = [];
  const disponible = () => (lineas.length === 0 ? anchoPrimera : ancho);
  const entra = (s: string) => medir(s, tamano, negrita) <= disponible();
  for (const parrafo of texto.split("\n")) {
    const palabras = parrafo.split(" ").filter(Boolean);
    if (palabras.length === 0) {
      lineas.push("");
      continue;
    }
    let actual = "";
    for (const palabra of palabras) {
      const candidata = actual ? `${actual} ${palabra}` : palabra;
      if (entra(candidata)) {
        actual = candidata;
        continue;
      }
      if (actual) {
        lineas.push(actual);
        actual = "";
      }
      if (entra(palabra)) {
        actual = palabra;
        continue;
      }
      // Palabra más ancha que la línea: se corta por caracteres.
      for (const ch of palabra) {
        if (actual && !entra(actual + ch)) {
          lineas.push(actual);
          actual = "";
        }
        actual += ch;
      }
    }
    lineas.push(actual);
  }
  return lineas;
}

// ───────────────────────── Filas y hojas ─────────────────────────

/** Una fila ocupa `alto` puntos desde `arriba` hacia abajo y no se parte entre hojas. */
type Fila = { alto: number; piezas: (arriba: number) => Pieza[] };

const interlineado = (tamano: number) => tamano * 1.4;

function filaTexto(texto: string, x: number, tamano: number, negrita: boolean): Fila {
  return {
    alto: interlineado(tamano),
    piezas: (arriba) => (texto ? [{ tipo: "texto", x, y: arriba - tamano, texto, tamano, negrita }] : []),
  };
}

function filasDeTexto(texto: string, x: number, ancho: number, tamano: number, negrita: boolean, medir: Medidor): Fila[] {
  return partir(sanearWinAnsi(texto), ancho, ancho, tamano, negrita, medir).map((l) => filaTexto(l, x, tamano, negrita));
}

/** «Etiqueta:» en negrita y después el texto, en la misma línea y siguiendo debajo. */
function filasConEtiqueta(etiqueta: string, texto: string, medir: Medidor): Fila[] {
  const tam = TAM_CUERPO;
  // El medidor real recorta los espacios de las puntas (pasa por `sanearWinAnsi`): el ancho del
  // espacio se calcula aparte, como diferencia entre «x x» y «xx».
  const espacio = medir("x x", tam, false) - medir("xx", tam, false);
  const corrida = medir(etiqueta, tam, true) + espacio;
  const lineas = partir(sanearWinAnsi(texto), ANCHO_UTIL - corrida, ANCHO_UTIL, tam, false, medir);
  return lineas.map((l, i) =>
    i === 0
      ? {
          alto: interlineado(tam),
          piezas: (arriba) => [
            { tipo: "texto", x: MARGEN, y: arriba - tam, texto: etiqueta, tamano: tam, negrita: true },
            ...(l ? [{ tipo: "texto" as const, x: MARGEN + corrida, y: arriba - tam, texto: l, tamano: tam, negrita: false }] : []),
          ],
        }
      : filaTexto(l, MARGEN, tam, false),
  );
}

const filaRenglon = (): Fila => ({
  alto: RENGLON,
  piezas: (arriba) => [{ tipo: "linea", x1: MARGEN, y1: arriba - RENGLON, x2: MARGEN + ANCHO_UTIL, y2: arriba - RENGLON, grosor: 0.5 }],
});

const centroCirculo = (arriba: number) => arriba - TAM_CUERPO + TAM_CUERPO * 0.35;

class Hojas {
  paginas: Pieza[][] = [[]];
  cursor = TOPE;

  private get hoja() {
    return this.paginas[this.paginas.length - 1];
  }
  private vacia() {
    return this.cursor >= TOPE;
  }
  nueva() {
    this.paginas.push([]);
    this.cursor = TOPE;
  }
  agregar(...p: Pieza[]) {
    this.hoja.push(...p);
  }
  colocar(f: Fila) {
    if (f.alto > this.cursor - PISO && !this.vacia()) this.nueva();
    this.hoja.push(...f.piezas(this.cursor));
    this.cursor -= f.alto;
  }
  /** Filas que van juntas: si no entran en lo que queda, empiezan hoja nueva (salvo que la hoja ya esté vacía). */
  colocarJuntas(filas: Fila[]) {
    const total = filas.reduce((s, f) => s + f.alto, 0);
    if (total > this.cursor - PISO && !this.vacia()) this.nueva();
    for (const f of filas) this.colocar(f);
  }
  espacio(alto: number) {
    if (!this.vacia()) this.cursor = Math.max(PISO, this.cursor - alto);
  }
}

// ───────────────────────── Documento ─────────────────────────

type Item = DocumentoParaImprimir["items"][number];
type ItemConsigna = Exclude<Item, { tipo: null }>;

function filasDeConsigna(c: ItemConsigna, numero: number, orden: number[] | null, conClave: boolean, medir: Medidor) {
  const cabeza: Fila[] = filasDeTexto(`${numero}. ${c.enunciado} ${textoDePuntos(c.puntos)}`, MARGEN, ANCHO_UTIL, TAM_CUERPO, false, medir);
  const resto: Fila[] = [];

  if (c.tipo === "OPCION_MULTIPLE" && c.opciones) {
    const indices = orden ?? c.opciones.map((_, i) => i);
    indices.forEach((original, lugar) => {
      const letra = String.fromCharCode(97 + lugar);
      const lineas = filasDeTexto(`${letra}) ${c.opciones![original]}`, MARGEN + SANGRIA_OPCION, ANCHO_UTIL - SANGRIA_OPCION, TAM_CUERPO, false, medir);
      const relleno = conClave && original === c.correcta;
      // Cada línea es su propia fila, para que una opción larga pueda seguir en la hoja siguiente.
      // El círculo para marcar va sólo en la primera línea.
      lineas.forEach((f, i) => {
        cabeza.push(
          i === 0
            ? {
                alto: f.alto,
                piezas: (arriba) => [
                  { tipo: "circulo", x: MARGEN + 16, y: centroCirculo(arriba), r: RADIO, relleno },
                  ...f.piezas(arriba),
                ],
              }
            : f,
        );
      });
    });
  }

  if (c.tipo === "VERDADERO_FALSO") {
    const marca = (valor: boolean) => conClave && c.verdadera === valor;
    cabeza.push({
      alto: interlineado(TAM_CUERPO) + 4,
      piezas: (arriba) => [
        { tipo: "circulo", x: MARGEN + 16, y: centroCirculo(arriba), r: RADIO, relleno: marca(true) },
        { tipo: "texto", x: MARGEN + 26, y: arriba - TAM_CUERPO, texto: "V", tamano: TAM_CUERPO, negrita: false },
        { tipo: "circulo", x: MARGEN + 66, y: centroCirculo(arriba), r: RADIO, relleno: marca(false) },
        { tipo: "texto", x: MARGEN + 76, y: arriba - TAM_CUERPO, texto: "F", tamano: TAM_CUERPO, negrita: false },
      ],
    });
    if (c.pideJustificacion) {
      if (conClave) {
        if (c.respuestaJustificacion) resto.push(...filasConEtiqueta("Justificación esperada:", c.respuestaJustificacion, medir));
      } else {
        cabeza.push(filaTexto("Si es falsa, justificá:", MARGEN, TAM_CUERPO, false));
        for (let i = 0; i < RENGLONES_JUSTIFICACION; i++) resto.push(filaRenglon());
      }
    }
  }

  if (c.tipo === "DESARROLLO") {
    if (conClave) resto.push(...filasConEtiqueta("Respuesta esperada:", c.respuestaEsperada ?? "—", medir));
    else for (let i = 0; i < c.renglones; i++) resto.push(filaRenglon());
  }

  // El primer renglón acompaña al enunciado, para que no quede solo al pie de una hoja.
  if (resto.length) cabeza.push(resto.shift()!);
  return { cabeza, resto };
}

export function maquetarDocumento(doc: DocumentoParaImprimir, op: OpcionesImpresion, medir: Medidor): Pagina[] {
  const conVersiones = admiteVersiones(doc.tipo) && doc.versiones > 1;
  const letra: LetraVersion = conVersiones && op.letra ? op.letra : "A";
  const conNota = llevaNota(doc.tipo) && !op.conClave;
  const enc = op.encabezado;
  const h = new Hojas();

  // Encabezado: logo a la izquierda, recuadro de nota a la derecha, datos en el medio.
  const xDatos = MARGEN + (enc.logo ? LOGO + 12 : 0);
  const anchoDatos = MARGEN + ANCHO_UTIL - (conNota ? NOTA_ANCHO + 10 : 0) - xDatos;
  if (enc.logo) h.agregar({ tipo: "logo", x: MARGEN, y: TOPE - LOGO, ancho: LOGO, alto: LOGO });
  const datos: [string | null, boolean][] = [
    // Sin curso elegido quedan renglones para completar a mano.
    [enc.escuela ?? "Escuela: ____________________", !!enc.escuela],
    [`Curso: ${enc.curso ?? "__________"}`, false],
    [`Materia: ${enc.materia}`, false],
    [enc.docente ? `Docente: ${enc.docente}` : null, false],
    [`Fecha: ${enc.fecha ?? "____________"}`, false],
  ];
  for (const [texto, negrita] of datos)
    if (texto) for (const f of filasDeTexto(texto, xDatos, anchoDatos, TAM_CUERPO, negrita, medir)) h.colocar(f);
  if (conNota) {
    const x = MARGEN + ANCHO_UTIL - NOTA_ANCHO;
    h.agregar(
      { tipo: "rect", x, y: TOPE - NOTA_ALTO, ancho: NOTA_ANCHO, alto: NOTA_ALTO },
      { tipo: "texto", x: x + 6, y: TOPE - 14, texto: "Nota", tamano: 10, negrita: true },
    );
  }
  if (h.paginas.length === 1) {
    const bajo = Math.min(h.cursor, enc.logo ? TOPE - LOGO : TOPE, conNota ? TOPE - NOTA_ALTO : TOPE);
    h.cursor = bajo;
  }
  h.espacio(12);

  const titulo = `${tituloConTipo(doc.tipo, doc.titulo)}${op.conClave ? " — Clave" : ""}`;
  for (const f of filasDeTexto(titulo, MARGEN, ANCHO_UTIL, TAM_TITULO, true, medir)) h.colocar(f);
  if (!op.conClave) {
    h.espacio(4);
    h.colocar(filaTexto("Nombre y apellido: ________________________________", MARGEN, TAM_CUERPO, false));
  }
  if (conVersiones && op.letra) h.colocar(filaTexto(`Versión ${op.letra}`, MARGEN, TAM_CUERPO, true));
  h.espacio(10);

  if (doc.instrucciones?.trim()) {
    for (const f of filasDeTexto(doc.instrucciones, MARGEN, ANCHO_UTIL, TAM_CUERPO, false, medir)) h.colocar(f);
    h.espacio(10);
  }

  // Cuerpo, en el orden de la versión.
  const porId = new Map(doc.items.map((i) => [i.id, i]));
  const version = armarVersion(
    doc.items.map((i) => ({ id: i.id, tipo: i.tipo, opciones: i.tipo === null ? null : i.opciones })),
    doc.semilla,
    letra,
  );
  let numero = 0;
  for (const v of version) {
    const item = porId.get(v.id);
    if (!item) continue;
    if (item.tipo === null) {
      for (const f of filasDeTexto(item.texto, MARGEN, ANCHO_UTIL, TAM_CUERPO, false, medir)) h.colocar(f);
    } else {
      numero++;
      const { cabeza, resto } = filasDeConsigna(item, numero, v.ordenOpciones, op.conClave, medir);
      h.colocarJuntas(cabeza);
      for (const f of resto) h.colocar(f);
    }
    h.espacio(12);
  }

  // Pie en todas las hojas.
  const total = h.paginas.length;
  return h.paginas.map((piezas, i) => {
    const pie = `Hoja ${i + 1} de ${total}`;
    const x = (ANCHO_HOJA - medir(pie, TAM_PIE, false)) / 2;
    return { piezas: [...piezas, { tipo: "texto", x, y: MARGEN, texto: pie, tamano: TAM_PIE, negrita: false }] };
  });
}
