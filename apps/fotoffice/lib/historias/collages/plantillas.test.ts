import { describe, expect, it } from "vitest";
import type { DesignBlock } from "@repo/design-studio";
import type { TipoEvento } from "../tipo-evento";
import {
  PLANTILLAS,
  PLANTILLAS_LLENAS,
  TAPADO_ARRIBA,
  elegirLlena,
  huecosParaEncuadre,
  SEGURA,
  STORY_H,
  STORY_W,
  LOGO_REF,
  LOGO_REF_OSCURO,
  LOGO_ASPECTO,
  asignarFotos,
  elegirPlantilla,
  elegirPlantillaDedicatoria,
  leerRecursoHistoria,
  refLogo,
  type Aspecto,
  type PlantillaHistoria,
} from "./plantillas";

const TIPOS: TipoEvento[] = ["XV", "BODA", "CUMPLE", "SESION", "BAUTISMO", "EMPRESA", "OTRO"];
const EVENTO = PLANTILLAS.filter((p) => p.uso === "EVENTO");
const DEDICATORIA = PLANTILLAS.filter((p) => p.uso === "DEDICATORIA");
const SOBRIAS = PLANTILLAS.filter((p) => p.estilo === "SOBRIO");
const NEON = PLANTILLAS.filter((p) => p.estilo === "NEON");
const porId = new Map(PLANTILLAS.map((p) => [p.id, p]));

function bloques(p: PlantillaHistoria): DesignBlock[] {
  return p.document.sides.flatMap((s) => s.blocks);
}

/** Caja que ocupa un bloque ya girado alrededor de su centro. */
function cajaGirada(b: DesignBlock): { x0: number; y0: number; x1: number; y1: number } {
  const rad = ((b.rotation ?? 0) * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rad));
  const sen = Math.abs(Math.sin(rad));
  const w = b.width * cos + b.height * sen;
  const h = b.width * sen + b.height * cos;
  const cx = b.x + b.width / 2;
  const cy = b.y + b.height / 2;
  return { x0: cx - w / 2, y0: cy - h / 2, x1: cx + w / 2, y1: cy + h / 2 };
}

function esTextoOLogo(b: DesignBlock): boolean {
  return b.type === "text" || (b.type === "image" && b.variableKey === "logo");
}

/** Colores sin tinte: blanco, negro, grises y crema (los tres canales casi iguales). */
function esNeutro(hex: string): boolean {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) return false;
  const c = [m[1], m[2], m[3]].map((h) => parseInt(h!, 16));
  return Math.max(...c) - Math.min(...c) <= 0x20;
}

function rgb(hex: string): [number, number, number] {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
}

/** Tono (0–360) de un color con tinte. */
function tono(hex: string): number {
  const [r, g, b] = rgb(hex).map((v) => v / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

/** Colores de rectángulos y líneas de una plantilla. */
function coloresDeTrazos(p: PlantillaHistoria): string[] {
  return bloques(p).flatMap((b) =>
    b.type === "rect" ? [b.fillColor, b.strokeColor].filter((c): c is string => !!c) : b.type === "line" ? [b.strokeColor] : [],
  );
}

type Caja = { x0: number; y0: number; x1: number; y1: number };
const seTocan = (a: Caja, b: Caja) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
const adentro = (a: Caja, b: Caja) => a.x0 >= b.x0 && a.y0 >= b.y0 && a.x1 <= b.x1 && a.y1 <= b.y1;

describe("PLANTILLAS", () => {
  it("hay al menos 12 de evento y 3 de dedicatoria, con ids únicos", () => {
    expect(EVENTO.length).toBeGreaterThanOrEqual(12);
    expect(DEDICATORIA.length).toBeGreaterThanOrEqual(3);
    expect(EVENTO.length + DEDICATORIA.length).toBe(PLANTILLAS.length);
    expect(new Set(PLANTILLAS.map((p) => p.id)).size).toBe(PLANTILLAS.length);
  });

  it("todas son historias de 1080×1920", () => {
    expect(STORY_W).toBe(1080);
    expect(STORY_H).toBe(1920);
    for (const p of PLANTILLAS) expect(p.document.format).toMatchObject({ medium: "SCREEN", width: 1080, height: 1920 });
  });

  it("ningún texto ni logo cae en la franja que tapa Instagram (y < 250 o y + alto > 1670)", () => {
    expect(SEGURA).toBe(250);
    const fuera: string[] = [];
    for (const p of PLANTILLAS) {
      for (const b of bloques(p).filter(esTextoOLogo)) {
        const c = cajaGirada(b);
        if (c.y0 < SEGURA - 0.5 || c.y1 > STORY_H - SEGURA + 0.5) fuera.push(`${p.id}/${b.id} (${Math.round(c.y0)}–${Math.round(c.y1)})`);
        if (c.x0 < -0.5 || c.x1 > STORY_W + 0.5) fuera.push(`${p.id}/${b.id} se sale de costado`);
      }
    }
    expect(fuera).toEqual([]);
  });

  it("las de evento usan foto1..fotoN, nombre y logo, sin frase, y el contrato los declara", () => {
    for (const p of EVENTO) {
      expect([1, 2, 3, 4]).toContain(p.fotos);
      const claves = new Set(bloques(p).flatMap((b) => (b.type === "image" && b.variableKey ? [b.variableKey] : [])));
      const esperadas = Array.from({ length: p.fotos }, (_, i) => `foto${i + 1}`);
      for (const k of esperadas) expect(claves, `${p.id} usa ${k}`).toContain(k);
      expect(claves.has(`foto${p.fotos + 1}`), `${p.id} no usa más fotos que las que dice`).toBe(false);
      expect(claves, `${p.id} tiene logo`).toContain("logo");
      const textos = bloques(p).flatMap((b) => (b.type === "text" ? [b.content] : [])).join(" ");
      expect(textos, `${p.id} muestra el nombre`).toContain("{{nombre}}");
      expect(textos).not.toContain("{{frase}}");
      expect(p.contract.variables.map((v) => v.key).sort()).toEqual([...esperadas, "logo", "nombre"].sort());
    }
  });

  it("las de dedicatoria usan una foto, título, nombre y logo", () => {
    for (const p of DEDICATORIA) {
      expect(p.fotos).toBe(1);
      expect(p.huecos).toEqual(["VERTICAL"]);
      const textos = bloques(p).flatMap((b) => (b.type === "text" ? [b.content] : [])).join(" ");
      expect(textos, p.id).toContain("{{titulo}}");
      expect(textos, p.id).toContain("{{nombre}}");
      expect(p.contract.variables.map((v) => v.key).sort()).toEqual(["foto1", "logo", "nombre", "titulo"]);
    }
  });

  it("no hay frases ni palabras fijas: los textos son sólo las variables", () => {
    for (const p of PLANTILLAS) {
      for (const b of bloques(p)) {
        if (b.type !== "text") continue;
        expect(b.content.replace(/\{\{\w+\}\}/g, "").trim(), `${p.id}/${b.id}`).toBe("");
        expect(b.content.toLowerCase()).not.toContain("princesa");
      }
    }
  });

  it("cada hueco tiene exactamente la proporción de la foto que recibe (2:3 o 3:2, ±1 %)", () => {
    for (const p of PLANTILLAS) {
      expect(p.huecos.length, p.id).toBe(p.fotos);
      p.huecos.forEach((aspecto, i) => {
        const b = bloques(p).find((x) => x.type === "image" && x.variableKey === `foto${i + 1}`)!;
        const esperada = aspecto === "VERTICAL" ? 2 / 3 : 3 / 2;
        const real = b.width / b.height;
        expect(Math.abs(real / esperada - 1), `${p.id}/foto${i + 1} ${b.width}×${b.height}`).toBeLessThanOrEqual(0.01);
      });
    }
  });

  it("las fotos van derechas, enteras dentro de la historia y sin formas redondas", () => {
    for (const p of PLANTILLAS) {
      for (const b of bloques(p)) {
        if (b.type === "image") expect(b.mask ?? "rect", `${p.id}/${b.id}`).toBe("rect");
        if (b.type === "image" && b.variableKey?.startsWith("foto")) {
          expect(b.rotation ?? 0, `${p.id}/${b.id}`).toBe(0);
          expect(b.x).toBeGreaterThanOrEqual(-0.5);
          expect(b.x + b.width).toBeLessThanOrEqual(STORY_W + 0.5);
        }
      }
    }
  });

  it("cada una tiene estilo: las dedicatorias son sobrias y hay al menos 8 de neón de evento", () => {
    for (const p of PLANTILLAS) expect(["SOBRIO", "NEON"]).toContain(p.estilo);
    for (const p of DEDICATORIA) expect(p.estilo).toBe("SOBRIO");
    expect(NEON.filter((p) => p.uso === "EVENTO").length).toBeGreaterThanOrEqual(8);
    expect(SOBRIAS.filter((p) => p.uso === "EVENTO").length).toBeGreaterThanOrEqual(12);
  });

  it("todas: sin degradados ni pinturas, una tipografía recta sin cursiva, texto neutro o claro", () => {
    for (const p of PLANTILLAS) {
      const fuentes = new Set<string>();
      for (const b of bloques(p)) {
        if (b.type === "image") expect(b.resourceRef, `${p.id}/${b.id} no usa pinturas`).toBeUndefined();
        if (b.type === "text") {
          expect(b.fontStyle ?? "normal").toBe("normal");
          expect(["montserrat", "poppins", "outfit"]).toContain(b.fontId);
          fuentes.add(b.fontId);
        }
      }
      expect(fuentes.size, `${p.id} usa una sola tipografía`).toBe(1);
    }
  });

  it("neón: fondo liso oscuro, a lo sumo 2 colores de luz y la luz nunca cae sobre una foto", () => {
    for (const p of NEON) {
      const fondo = p.document.sides[0]!.background!;
      expect(esNeutro(fondo), `${p.id} fondo`).toBe(true);
      expect(Math.max(...rgb(fondo)), `${p.id} fondo oscuro`).toBeLessThan(0x30);
      const tonos = new Set(coloresDeTrazos(p).filter((c) => !esNeutro(c)).map((c) => Math.round(tono(c) / 30)));
      expect(tonos.size, `${p.id} colores de neón`).toBeGreaterThanOrEqual(1);
      expect(tonos.size, `${p.id} colores de neón`).toBeLessThanOrEqual(2);
      const fotos = bloques(p).filter((b) => b.type === "image" && b.variableKey?.startsWith("foto"));
      for (const b of bloques(p)) {
        if (b.type !== "rect") continue;
        // El renderizador dibuja el borde hacia adentro de la caja (ver render/pdf.ts).
        const g = b.strokeWidth ?? 0;
        const afuera = { x0: b.x, y0: b.y, x1: b.x + b.width, y1: b.y + b.height };
        const hueco = { x0: b.x + g, y0: b.y + g, x1: b.x + b.width - g, y1: b.y + b.height - g };
        for (const f of fotos) {
          const foto = { x0: f.x, y0: f.y, x1: f.x + f.width, y1: f.y + f.height };
          const ok = b.fillColor ? !seTocan(afuera, foto) : !seTocan(afuera, foto) || adentro(foto, hueco);
          expect(ok, `${p.id}/${b.id} toca ${f.id}`).toBe(true);
        }
      }
    }
  });

  it("sobrias: colores neutros", () => {
    for (const p of SOBRIAS) {
      for (const s of p.document.sides) if (s.background) expect(esNeutro(s.background), `${p.id} fondo ${s.background}`).toBe(true);
      for (const b of bloques(p)) {
        if (b.type === "rect") {
          if (b.fillColor) expect(esNeutro(b.fillColor), `${p.id}/${b.id}`).toBe(true);
          if (b.strokeColor) expect(esNeutro(b.strokeColor), `${p.id}/${b.id}`).toBe(true);
        }
        if (b.type === "line") expect(esNeutro(b.strokeColor), `${p.id}/${b.id}`).toBe(true);
        if (b.type === "text") expect(esNeutro(b.color), `${p.id}/${b.id} ${b.color}`).toBe(true);
      }
    }
  });

  it("hay muchas opciones para horizontales (la mayoría de las fotos de un evento)", () => {
    for (let n = 1; n <= 4; n++) {
      const soloH = EVENTO.filter((p) => p.estilo === "SOBRIO").filter((p) => p.fotos === n && p.huecos.every((a) => a === "HORIZONTAL"));
      expect(soloH.length, `${n} horizontales`).toBeGreaterThanOrEqual(n === 1 ? 3 : 2);
    }
    expect(EVENTO.filter((p) => p.estilo === "SOBRIO" && p.fotos === 1 && p.huecos[0] === "VERTICAL").length).toBeGreaterThanOrEqual(3);
    const neonEvento = NEON.filter((p) => p.uso === "EVENTO");
    for (let n = 1; n <= 4; n++) {
      expect(neonEvento.some((p) => p.fotos === n && p.huecos.every((a) => a === "HORIZONTAL")), `neón ${n}H`).toBe(true);
    }
    expect(neonEvento.some((p) => p.fotos === 1 && p.huecos[0] === "VERTICAL"), "neón 1V").toBe(true);
    expect(EVENTO.filter((p) => new Set(p.huecos).size === 2).length).toBeGreaterThanOrEqual(2);
  });
});

describe("asignarFotos", () => {
  it("da a cada hueco una foto distinta de su misma forma", () => {
    const fotos: Aspecto[] = ["HORIZONTAL", "VERTICAL", "HORIZONTAL", "HORIZONTAL", "VERTICAL", "HORIZONTAL", "VERTICAL"];
    for (const p of EVENTO) {
      const asignadas = asignarFotos(p, fotos);
      expect(asignadas, p.id).not.toBeNull();
      expect(new Set(asignadas).size).toBe(p.fotos);
      asignadas!.forEach((i, k) => expect(fotos[i], `${p.id}/foto${k + 1}`).toBe(p.huecos[k]));
    }
  });

  it("null si no alcanzan las fotos de la forma pedida", () => {
    const p = EVENTO.find((x) => x.huecos.includes("VERTICAL"))!;
    expect(asignarFotos(p, Array<Aspecto>(4).fill("HORIZONTAL"))).toBeNull();
  });
});

describe("elegirPlantilla", () => {
  it("es determinista: la misma semilla da la misma plantilla", () => {
    const entrada = { tipo: "XV" as const, aspectos: ["VERTICAL", "HORIZONTAL", "HORIZONTAL"] as Aspecto[], ultimasDeLaCuenta: [], semilla: 42 };
    expect(elegirPlantilla(entrada).id).toBe(elegirPlantilla(entrada).id);
  });

  it("sólo elige plantillas de evento", () => {
    for (let semilla = 0; semilla < 60; semilla++) {
      expect(elegirPlantilla({ tipo: "XV", aspectos: ["VERTICAL"], ultimasDeLaCuenta: [], semilla }).uso).toBe("EVENTO");
    }
  });

  it("nunca devuelve ninguna de las dos últimas de la cuenta", () => {
    for (const tipo of TIPOS) {
      for (let n = 1; n <= 5; n++) {
        for (const a of ["VERTICAL", "HORIZONTAL"] as Aspecto[]) {
          const aspectos = Array<Aspecto>(n).fill(a);
          for (let semilla = 0; semilla < 40; semilla++) {
            const nocturna = semilla % 2 === 0;
            const primera = elegirPlantilla({ tipo, aspectos, ultimasDeLaCuenta: [], semilla, nocturna }).id;
            const segunda = elegirPlantilla({ tipo, aspectos, ultimasDeLaCuenta: [primera], semilla, nocturna }).id;
            const elegida = elegirPlantilla({ tipo, aspectos, ultimasDeLaCuenta: [primera, segunda, "otra"], semilla, nocturna });
            expect(elegida.id).not.toBe(primera);
            expect(elegida.id).not.toBe(segunda);
          }
        }
      }
    }
  });

  it("siempre devuelve una que se puede llenar con las fotos que hay, con la mayor cantidad posible", () => {
    const formas: Aspecto[][] = [
      ["HORIZONTAL"],
      ["VERTICAL"],
      ["HORIZONTAL", "HORIZONTAL"],
      ["VERTICAL", "HORIZONTAL"],
      ["HORIZONTAL", "HORIZONTAL", "HORIZONTAL"],
      ["HORIZONTAL", "VERTICAL", "HORIZONTAL", "HORIZONTAL"],
      Array<Aspecto>(4).fill("HORIZONTAL"),
      Array<Aspecto>(4).fill("VERTICAL"),
      Array<Aspecto>(6).fill("HORIZONTAL"),
    ];
    for (const tipo of TIPOS) {
      for (const aspectos of formas) {
        for (let semilla = 0; semilla < 25; semilla++) {
          const p = elegirPlantilla({ tipo, aspectos, ultimasDeLaCuenta: [], semilla, nocturna: semilla % 3 === 0 });
          expect(asignarFotos(p, aspectos), `${tipo} ${aspectos.join(",")} → ${p.id}`).not.toBeNull();
          if (aspectos.filter((a) => a === "HORIZONTAL").length >= 4) expect(p.fotos).toBe(4);
        }
      }
    }
  });

  it("varía: con semillas distintas salen varias plantillas", () => {
    const ids = new Set(
      Array.from({ length: 40 }, (_, s) => elegirPlantilla({ tipo: "BODA", aspectos: Array<Aspecto>(4).fill("HORIZONTAL"), ultimasDeLaCuenta: [], semilla: s }).id),
    );
    expect(ids.size).toBeGreaterThanOrEqual(2);
  });
});

describe("elegirPlantilla: estilo según el evento", () => {
  const formas: Aspecto[][] = [["HORIZONTAL"], ["VERTICAL"], ["HORIZONTAL", "HORIZONTAL", "HORIZONTAL"], Array<Aspecto>(4).fill("HORIZONTAL"), ["VERTICAL", "HORIZONTAL", "HORIZONTAL"]];

  it("bodas y los demás tipos (salvo XV y sesiones de noche): sólo sobrias, de noche o de día", () => {
    for (const tipo of ["BODA", "CUMPLE", "BAUTISMO", "EMPRESA", "OTRO"] as TipoEvento[]) {
      for (const aspectos of formas) {
        for (let semilla = 0; semilla < 30; semilla++) {
          for (const nocturna of [true, false]) {
            const ultima = NEON[semilla % NEON.length]!.id;
            expect(elegirPlantilla({ tipo, aspectos, ultimasDeLaCuenta: [ultima], semilla, nocturna }).estilo, tipo).toBe("SOBRIO");
          }
        }
      }
    }
  });

  it("sesiones: neón si son de noche, sobrias si son de día", () => {
    for (const aspectos of formas) {
      for (let semilla = 0; semilla < 30; semilla++) {
        expect(elegirPlantilla({ tipo: "SESION", aspectos, ultimasDeLaCuenta: [], semilla, nocturna: true }).estilo).toBe("NEON");
        expect(elegirPlantilla({ tipo: "SESION", aspectos, ultimasDeLaCuenta: [], semilla, nocturna: false }).estilo).toBe("SOBRIO");
        expect(elegirPlantilla({ tipo: "SESION", aspectos, ultimasDeLaCuenta: [], semilla }).estilo).toBe("SOBRIO");
      }
    }
  });

  it("XV: mezcla los dos estilos y alterna con la última de la cuenta", () => {
    const aspectos = Array<Aspecto>(4).fill("HORIZONTAL");
    const estilos = new Set(Array.from({ length: 40 }, (_, semilla) => elegirPlantilla({ tipo: "XV", aspectos, ultimasDeLaCuenta: [], semilla }).estilo));
    expect(estilos).toEqual(new Set(["SOBRIO", "NEON"]));
    for (let semilla = 0; semilla < 30; semilla++) {
      const trasNeon = elegirPlantilla({ tipo: "XV", aspectos, ultimasDeLaCuenta: [NEON[0]!.id], semilla });
      expect(trasNeon.estilo).toBe("SOBRIO");
      const trasSobria = elegirPlantilla({ tipo: "XV", aspectos, ultimasDeLaCuenta: [SOBRIAS[0]!.id], semilla });
      expect(trasSobria.estilo).toBe("NEON");
      expect(porId.get(trasSobria.id)!.uso).toBe("EVENTO");
    }
  });
});

describe("elegirPlantillaDedicatoria", () => {
  it("devuelve una de dedicatoria, determinista y variada", () => {
    expect(elegirPlantillaDedicatoria(7).id).toBe(elegirPlantillaDedicatoria(7).id);
    for (let s = 0; s < 30; s++) expect(elegirPlantillaDedicatoria(s).uso).toBe("DEDICATORIA");
    const ids = new Set(Array.from({ length: 30 }, (_, s) => elegirPlantillaDedicatoria(s).id));
    expect(ids.size).toBeGreaterThanOrEqual(3);
  });
});

describe("leerRecursoHistoria", () => {
  it("devuelve un PNG para cada logo (blanco y negro) y null para lo desconocido", () => {
    for (const ref of [...Object.values(LOGO_REF), ...Object.values(LOGO_REF_OSCURO)]) {
      const bytes = leerRecursoHistoria(ref);
      expect(bytes, ref).not.toBeNull();
      expect(Array.from(bytes!.slice(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47]);
    }
    expect(Buffer.from(leerRecursoHistoria(LOGO_REF_OSCURO.ESTUDIO)!).equals(Buffer.from(leerRecursoHistoria(LOGO_REF.ESTUDIO)!))).toBe(false);
    expect(LOGO_REF.ESTUDIO).not.toBe(LOGO_REF.FOTOGRAFIA);
    expect(leerRecursoHistoria("cualquier-cosa")).toBeNull();
    expect(leerRecursoHistoria("dnx:lineal:100x100:ff0000:00ff00")).toBeNull();
  });

  it("el logo es la firma «Dnx» sola (más ancha que alta), la misma para las dos cuentas", () => {
    const png = Buffer.from(leerRecursoHistoria(LOGO_REF.ESTUDIO)!);
    const ancho = png.readUInt32BE(16);
    const alto = png.readUInt32BE(20);
    expect(ancho / alto).toBeCloseTo(LOGO_ASPECTO, 2);
    expect(ancho / alto).toBeGreaterThan(1.1);
    expect(png.equals(Buffer.from(leerRecursoHistoria(LOGO_REF.FOTOGRAFIA)!))).toBe(true);
  });

  it("refLogo da el logo negro en fondos claros y el blanco en oscuros", () => {
    for (const p of PLANTILLAS) {
      expect(refLogo(p, "FOTOGRAFIA")).toBe(p.tintaLogo === "NEGRA" ? LOGO_REF_OSCURO.FOTOGRAFIA : LOGO_REF.FOTOGRAFIA);
    }
  });
});

describe("plantillas llenas (spec 12)", () => {
  const cara = { left: 0.45, top: 0.25, width: 0.08, height: 0.1 };
  const fotosConCara = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ ancho: i % 3 ? 3000 : 2000, alto: i % 3 ? 2000 : 3000, caras: [cara] }));

  it("hay 14, con ids únicos, sobrias, de evento y de 2 a 5 fotos; no están entre las de siempre", () => {
    expect(PLANTILLAS_LLENAS).toHaveLength(14);
    expect(new Set(PLANTILLAS_LLENAS.map((p) => p.id)).size).toBe(14);
    for (const p of PLANTILLAS_LLENAS) {
      expect(p.lleno).toBe(true);
      expect(p.uso).toBe("EVENTO");
      expect(p.estilo).toBe("SOBRIO");
      expect(p.fotos).toBeGreaterThanOrEqual(2);
      expect(p.fotos).toBeLessThanOrEqual(5);
      expect(porId.has(p.id)).toBe(false);
    }
  });

  it("el nombre y el logo quedan dentro de la zona segura", () => {
    for (const p of PLANTILLAS_LLENAS) {
      for (const b of bloques(p).filter(esTextoOLogo)) {
        expect(b.y, `${p.id}/${b.id}`).toBeGreaterThanOrEqual(SEGURA);
        expect(b.y + b.height, `${p.id}/${b.id}`).toBeLessThanOrEqual(STORY_H - SEGURA);
        expect(b.x + b.width).toBeLessThanOrEqual(STORY_W);
      }
    }
  });

  it("las fotos ocupan casi toda la historia por encima del pie, sin pisarse ni salirse", () => {
    for (const p of PLANTILLAS_LLENAS) {
      const fotos = bloques(p).filter((b) => b.type === "image" && b.variableKey?.startsWith("foto"));
      expect(fotos).toHaveLength(p.fotos);
      const area = fotos.reduce((a, b) => a + b.width * b.height, 0);
      expect(area / (STORY_W * 1550), p.id).toBeGreaterThan(0.85);
      for (const [i, a] of fotos.entries()) {
        expect(a.x).toBeGreaterThanOrEqual(0);
        expect(a.y).toBeGreaterThanOrEqual(0);
        expect(a.x + a.width).toBeLessThanOrEqual(STORY_W);
        for (const b of fotos.slice(i + 1)) {
          const pisan = a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
          expect(pisan, `${p.id}: ${a.id} y ${b.id}`).toBe(false);
        }
      }
    }
  });

  it("huecosParaEncuadre marca cuánto de cada hueco tapa Instagram arriba", () => {
    for (const p of PLANTILLAS_LLENAS) {
      const hs = huecosParaEncuadre(p);
      expect(hs).toHaveLength(p.fotos);
      for (const h of hs) expect(h.tapadoArriba).toBeLessThanOrEqual(TAPADO_ARRIBA);
      expect(Math.max(...hs.map((h) => h.tapadoArriba))).toBeGreaterThan(0);
    }
  });

  it("elegirLlena: determinista, no repite las dos últimas de la cuenta y reparte una foto por hueco", () => {
    const fotos = fotosConCara(5);
    const a = elegirLlena({ fotos, ultimasDeLaCuenta: [], semilla: 7 })!;
    expect(a).not.toBeNull();
    expect(elegirLlena({ fotos, ultimasDeLaCuenta: [], semilla: 7 })!.plantilla.id).toBe(a.plantilla.id);
    expect(new Set(a.reparto.orden).size).toBe(a.plantilla.fotos);
    expect(a.reparto.recortes).toHaveLength(a.plantilla.fotos);
    const b = elegirLlena({ fotos, ultimasDeLaCuenta: [a.plantilla.id, "otra"], semilla: 7 })!;
    expect(b.plantilla.id).not.toBe(a.plantilla.id);
  });

  it("elegirLlena: prefiere el collage con más fotos y varía el color con la semilla", () => {
    const ids = new Set(Array.from({ length: 30 }, (_, s) => elegirLlena({ fotos: fotosConCara(5), ultimasDeLaCuenta: [], semilla: s })!.plantilla.id));
    for (const id of ids) expect(PLANTILLAS_LLENAS.find((p) => p.id === id)!.fotos).toBe(5);
    expect(ids.size).toBeGreaterThan(1);
  });

  it("elegirLlena: no repite el diseño de las dos últimas aunque cambie el color", () => {
    const a = elegirLlena({ fotos: fotosConCara(4), ultimasDeLaCuenta: [], semilla: 3 })!;
    const diseno = a.plantilla.id.replace(/-(blanca|negra|crema|grafito)$/, "");
    for (let s = 0; s < 20; s++) {
      const b = elegirLlena({ fotos: fotosConCara(4), ultimasDeLaCuenta: ["otra", a.plantilla.id], semilla: s })!;
      expect(b.plantilla.id.startsWith(diseno + "-")).toBe(false);
    }
  });

  it("elegirLlena: null si las fotos no tienen caras (no se recorta a ciegas)", () => {
    const sinCaras = Array.from({ length: 5 }, () => ({ ancho: 3000, alto: 2000, caras: [] }));
    expect(elegirLlena({ fotos: sinCaras, ultimasDeLaCuenta: [], semilla: 1 })).toBeNull();
  });
});
