import { describe, expect, it } from "vitest";
import type { DesignBlock } from "@repo/design-studio";
import type { TipoEvento } from "../tipo-evento";
import {
  PLANTILLAS,
  SEGURA,
  STORY_H,
  STORY_W,
  LOGO_REF,
  LOGO_REF_OSCURO,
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

  it("sobrias: colores neutros, sin degradados ni pinturas, una tipografía recta sin cursiva", () => {
    for (const p of PLANTILLAS) {
      const fuentes = new Set<string>();
      for (const s of p.document.sides) if (s.background) expect(esNeutro(s.background), `${p.id} fondo ${s.background}`).toBe(true);
      for (const b of bloques(p)) {
        if (b.type === "image") expect(b.resourceRef, `${p.id}/${b.id} no usa pinturas`).toBeUndefined();
        if (b.type === "rect") {
          if (b.fillColor) expect(esNeutro(b.fillColor), `${p.id}/${b.id}`).toBe(true);
          if (b.strokeColor) expect(esNeutro(b.strokeColor), `${p.id}/${b.id}`).toBe(true);
        }
        if (b.type === "line") expect(esNeutro(b.strokeColor), `${p.id}/${b.id}`).toBe(true);
        if (b.type === "text") {
          expect(esNeutro(b.color), `${p.id}/${b.id} ${b.color}`).toBe(true);
          expect(b.fontStyle ?? "normal").toBe("normal");
          expect(["dmSans", "inter", "playfairDisplay"]).toContain(b.fontId);
          fuentes.add(b.fontId);
        }
      }
      expect(fuentes.size, `${p.id} usa una sola tipografía`).toBe(1);
    }
  });

  it("hay muchas opciones para horizontales (la mayoría de las fotos de un evento)", () => {
    for (let n = 1; n <= 4; n++) {
      const soloH = EVENTO.filter((p) => p.fotos === n && p.huecos.every((a) => a === "HORIZONTAL"));
      expect(soloH.length, `${n} horizontales`).toBeGreaterThanOrEqual(n === 1 ? 3 : 2);
    }
    expect(EVENTO.filter((p) => p.fotos === 1 && p.huecos[0] === "VERTICAL").length).toBeGreaterThanOrEqual(3);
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
            const primera = elegirPlantilla({ tipo, aspectos, ultimasDeLaCuenta: [], semilla }).id;
            const segunda = elegirPlantilla({ tipo, aspectos, ultimasDeLaCuenta: [primera], semilla }).id;
            const elegida = elegirPlantilla({ tipo, aspectos, ultimasDeLaCuenta: [primera, segunda, "otra"], semilla });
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
          const p = elegirPlantilla({ tipo, aspectos, ultimasDeLaCuenta: [], semilla });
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

  it("refLogo da el logo negro en fondos claros y el blanco en oscuros", () => {
    for (const p of PLANTILLAS) {
      expect(refLogo(p, "FOTOGRAFIA")).toBe(p.tintaLogo === "NEGRA" ? LOGO_REF_OSCURO.FOTOGRAFIA : LOGO_REF.FOTOGRAFIA);
    }
  });
});
