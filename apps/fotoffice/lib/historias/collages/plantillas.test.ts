import { describe, expect, it } from "vitest";
import type { DesignBlock } from "@repo/design-studio";
import type { TipoEvento } from "../tipo-evento";
import {
  PLANTILLAS,
  SEGURA,
  STORY_H,
  STORY_W,
  LOGO_REF,
  elegirPlantilla,
  leerRecursoHistoria,
  type PlantillaHistoria,
} from "./plantillas";

const TIPOS: TipoEvento[] = ["XV", "BODA", "CUMPLE", "SESION", "BAUTISMO", "EMPRESA", "OTRO"];
type Aspecto = "VERTICAL" | "HORIZONTAL";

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

describe("PLANTILLAS", () => {
  it("hay al menos 20, con ids únicos", () => {
    expect(PLANTILLAS.length).toBeGreaterThanOrEqual(20);
    expect(new Set(PLANTILLAS.map((p) => p.id)).size).toBe(PLANTILLAS.length);
  });

  it("todas son historias de 1080×1920", () => {
    expect(STORY_W).toBe(1080);
    expect(STORY_H).toBe(1920);
    for (const p of PLANTILLAS) {
      expect(p.document.format).toMatchObject({ medium: "SCREEN", width: 1080, height: 1920 });
    }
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

  it("cada una usa foto1..fotoN (N = fotos), frase, nombre y logo, y el contrato los declara", () => {
    for (const p of PLANTILLAS) {
      const claves = new Set(bloques(p).flatMap((b) => (b.type === "image" && b.variableKey ? [b.variableKey] : [])));
      const esperadas = Array.from({ length: p.fotos }, (_, i) => `foto${i + 1}`);
      for (const k of esperadas) expect(claves, `${p.id} usa ${k}`).toContain(k);
      expect(claves.has(`foto${p.fotos + 1}`), `${p.id} no usa más fotos que las que dice`).toBe(false);
      expect(claves, `${p.id} tiene logo`).toContain("logo");
      const textos = bloques(p).flatMap((b) => (b.type === "text" ? [b.content] : [])).join(" ");
      expect(textos, `${p.id} muestra la frase`).toContain("{{frase}}");
      expect(textos, `${p.id} muestra el nombre`).toContain("{{nombre}}");
      const declaradas = p.contract.variables.map((v) => v.key).sort();
      expect(declaradas).toEqual([...esperadas, "frase", "logo", "nombre"].sort());
      expect(p.contract.variables.find((v) => v.key === "nombre")?.required).toBe(false);
    }
  });

  it("sólo usa tipografías incrustadas (nada de Google)", () => {
    const permitidas = ["dmSans", "inter", "playfairDisplay", "merriweather", "cinzel", "greatVibes", "barlowCondensed"];
    for (const p of PLANTILLAS) {
      for (const b of bloques(p)) if (b.type === "text") expect(permitidas, `${p.id}/${b.id}`).toContain(b.fontId);
    }
  });

  it("todo recurso fijo que usa (degradados, formas) lo resuelve leerRecursoHistoria", () => {
    for (const p of PLANTILLAS) {
      for (const b of bloques(p)) {
        if (b.type === "image" && b.resourceRef) expect(leerRecursoHistoria(b.resourceRef), `${p.id}/${b.id}`).not.toBeNull();
      }
    }
  });

  it("para cada tipo, cantidad de fotos y forma hay al menos 3 opciones (así nunca se repite)", () => {
    for (const tipo of TIPOS) {
      for (let n = 1; n <= 5; n++) {
        for (const a of ["VERTICAL", "HORIZONTAL"] as Aspecto[]) {
          const opciones = PLANTILLAS.filter(
            (p) => p.fotos === n && p.aspectos.includes(a) && (p.tipos === "TODOS" || p.tipos.includes(tipo)),
          );
          expect(opciones.length, `${tipo} · ${n} · ${a}`).toBeGreaterThanOrEqual(3);
        }
      }
    }
  });
});

describe("elegirPlantilla", () => {
  it("es determinista: la misma semilla da la misma plantilla", () => {
    const entrada = { tipo: "XV" as const, aspectos: ["VERTICAL", "VERTICAL", "HORIZONTAL"] as Aspecto[], ultimasDeLaCuenta: [], semilla: 42 };
    expect(elegirPlantilla(entrada).id).toBe(elegirPlantilla(entrada).id);
  });

  it("nunca devuelve ninguna de las dos últimas de la cuenta", () => {
    for (const tipo of TIPOS) {
      for (let n = 1; n <= 5; n++) {
        for (const a of ["VERTICAL", "HORIZONTAL"] as Aspecto[]) {
          const aspectos = Array<Aspecto>(n).fill(a);
          for (let semilla = 0; semilla < 40; semilla++) {
            // Las dos últimas son justo las que saldrían con esta semilla y con la siguiente.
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

  it("con 3 verticales devuelve una de 3 fotos que admite verticales", () => {
    for (const tipo of TIPOS) {
      for (let semilla = 0; semilla < 50; semilla++) {
        const p = elegirPlantilla({ tipo, aspectos: ["VERTICAL", "VERTICAL", "VERTICAL"], ultimasDeLaCuenta: [], semilla });
        expect(p.fotos).toBe(3);
        expect(p.aspectos).toContain("VERTICAL");
        expect(p.tipos === "TODOS" || p.tipos.includes(tipo)).toBe(true);
      }
    }
  });

  it("nunca pide más fotos que las que hay y respeta la forma de las que usa", () => {
    for (const tipo of TIPOS) {
      for (let semilla = 0; semilla < 30; semilla++) {
        const aspectos: Aspecto[] = ["HORIZONTAL", "VERTICAL"];
        const p = elegirPlantilla({ tipo, aspectos, ultimasDeLaCuenta: [], semilla });
        expect(p.fotos).toBeLessThanOrEqual(2);
        aspectos.slice(0, p.fotos).forEach((a) => expect(p.aspectos).toContain(a));
      }
    }
  });

  it("con más de 5 fotos usa una de 5", () => {
    const p = elegirPlantilla({ tipo: "BODA", aspectos: Array<Aspecto>(8).fill("HORIZONTAL"), ultimasDeLaCuenta: [], semilla: 3 });
    expect(p.fotos).toBe(5);
  });

  it("varía: con semillas distintas salen varias plantillas", () => {
    const ids = new Set(
      Array.from({ length: 30 }, (_, s) => elegirPlantilla({ tipo: "OTRO", aspectos: ["VERTICAL", "VERTICAL"], ultimasDeLaCuenta: [], semilla: s }).id),
    );
    expect(ids.size).toBeGreaterThanOrEqual(3);
  });
});

describe("leerRecursoHistoria", () => {
  it("devuelve un PNG para cada logo y null para lo desconocido", () => {
    for (const ref of Object.values(LOGO_REF)) {
      const bytes = leerRecursoHistoria(ref);
      expect(bytes).not.toBeNull();
      expect(Array.from(bytes!.slice(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47]);
    }
    expect(LOGO_REF.ESTUDIO).not.toBe(LOGO_REF.FOTOGRAFIA);
    expect(leerRecursoHistoria("cualquier-cosa")).toBeNull();
    expect(leerRecursoHistoria("dnx:lineal:roto")).toBeNull();
  });
});
