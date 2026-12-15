import { describe, expect, it } from "vitest";
import type { BloqueUsuario } from "../agentes/claude";
import {
  armarPedidoCorreccion,
  armarPedidoSugerencia,
  type AdjuntoIa,
  type ContextoTpIa,
} from "./tp-ia-pedido";
import { CRITERIOS_GENERALES_POR_DEFECTO, resolverCriterios } from "./tp-ia";

const IDS = ["cons_a1b2c3d4", "cons_e5f6g7h8"];

function contexto(cambios: Partial<ContextoTpIa> = {}): ContextoTpIa {
  return {
    materia: "Historia",
    consignaGeneral: "Leé el capítulo 3 y respondé.",
    expectativas: "Que expliquen causas y consecuencias.",
    consignas: [
      { numero: 1, texto: "¿Qué fue la Revolución de Mayo?", peso: 2, respuestaEsperada: "El primer gobierno patrio de 1810." },
      { numero: 2, texto: "Nombrá dos consecuencias.", peso: 1, respuestaEsperada: null },
    ],
    criterios: resolverCriterios(null, null),
    criteriosGenerales: CRITERIOS_GENERALES_POR_DEFECTO,
    reglas: ["Si nombra a Moreno sin explicar, no suma."],
    ejemplos: [
      { consignaTexto: "¿Qué fue la Revolución de Mayo?", respuesta: "Fue en 1810 el cabildo", puntaje: 6, comentario: "Le faltó el porqué." },
    ],
    ...cambios,
  };
}

const pdf: AdjuntoIa = { tipo: "pdf", mediaType: "application/pdf", base64: "UERG", titulo: "Capítulo 3" };
const foto1: AdjuntoIa = { tipo: "imagen", mediaType: "image/jpeg", base64: "Rk9UTzE=" };
const foto2: AdjuntoIa = { tipo: "imagen", mediaType: "image/jpeg", base64: "Rk9UTzI=" };

function textos(bloques: BloqueUsuario[]): string {
  return bloques.map((b) => (b.type === "text" ? b.text : "")).join("\n");
}

describe("armarPedidoCorreccion", () => {
  it("material primero (PDF como documento, con caché al final), después el TP y las fotos en orden", () => {
    const { bloques } = armarPedidoCorreccion(contexto(), [pdf], [foto1, foto2]);
    expect(bloques[0]?.type).toBe("document");
    expect(bloques[0]).toMatchObject({ source: { type: "base64", media_type: "application/pdf", data: "UERG" }, title: "Capítulo 3" });
    expect(bloques[0]).toHaveProperty("cache_control", { type: "ephemeral" });

    const iTp = bloques.findIndex((b) => b.type === "text" && (b as { text: string }).text.includes("¿Qué fue la Revolución de Mayo?"));
    const iFoto1 = bloques.findIndex((b) => b.type === "image" && JSON.stringify(b).includes("Rk9UTzE="));
    const iFoto2 = bloques.findIndex((b) => b.type === "image" && JSON.stringify(b).includes("Rk9UTzI="));
    expect(iTp).toBeGreaterThan(0);
    expect(iFoto1).toBeGreaterThan(iTp);
    expect(iFoto2).toBeGreaterThan(iFoto1);
    // Sólo el último bloque del material lleva la marca de caché.
    expect(bloques.filter((b) => "cache_control" in b && b.cache_control)).toHaveLength(1);
    // Las instrucciones de la respuesta van al final.
    expect(bloques.at(-1)?.type).toBe("text");
    expect(textos(bloques.slice(-1))).toContain('"consignas"');
  });

  it("con varias piezas de material, la caché va en la última (una imagen)", () => {
    const imagenMaterial: AdjuntoIa = { tipo: "imagen", mediaType: "image/png", base64: "TUFU" };
    const { bloques } = armarPedidoCorreccion(contexto(), [pdf, imagenMaterial], [foto1]);
    expect(bloques[0]).not.toHaveProperty("cache_control");
    expect(bloques[1]).toMatchObject({ type: "image", source: { media_type: "image/png", data: "TUFU" }, cache_control: { type: "ephemeral" } });
  });

  it("muestra cada consigna con número y peso; sin respuesta esperada, pide sacarla del material", () => {
    const t = textos(armarPedidoCorreccion(contexto(), [pdf], [foto1]).bloques);
    expect(t).toMatch(/Consigna 1 \(peso 2\)/);
    expect(t).toMatch(/Consigna 2 \(peso 1\)/);
    expect(t).toContain("El primer gobierno patrio de 1810.");
    expect(t).toMatch(/sacala del material/);
    expect(t).toContain("Que expliquen causas y consecuencias.");
    expect(t).toContain("Leé el capítulo 3 y respondé.");
  });

  it("pone los criterios en palabras y los criterios generales", () => {
    const t = textos(armarPedidoCorreccion(contexto(), [pdf], [foto1]).bloques);
    expect(t).toContain("La ortografía no baja el puntaje.");
    expect(t).toContain("Se exige el vocabulario propio de la materia.");
    expect(t).toContain("Se corrige con una escala de 1 a 10 y se aprueba desde 7.");
  });

  it("sin fuentes externas sólo marca lo que está fuera del material; con ellas, puede verificarlo", () => {
    const sin = textos(armarPedidoCorreccion(contexto(), [pdf], [foto1]).bloques);
    expect(sin).toContain("Sólo marcá lo que está fuera del material");
    const con = textos(
      armarPedidoCorreccion(contexto({ criterios: resolverCriterios(null, { fuentesExternas: true }) }), [pdf], [foto1]).bloques,
    );
    expect(con).not.toContain("Sólo marcá lo que está fuera del material");
    expect(con).toMatch(/hasta 3 búsquedas/);
  });

  it("incluye las reglas y los ejemplos de la docente", () => {
    const t = textos(armarPedidoCorreccion(contexto(), [pdf], [foto1]).bloques);
    expect(t).toContain("Si nombra a Moreno sin explicar, no suma.");
    expect(t).toContain("Fue en 1810 el cabildo");
    expect(t).toContain("Le faltó el porqué.");
    expect(t).toMatch(/6/);
  });

  it("sin reglas ni ejemplos no deja secciones vacías", () => {
    const t = textos(armarPedidoCorreccion(contexto({ reglas: [], ejemplos: [] }), [pdf], [foto1]).bloques);
    expect(t).not.toMatch(/Reglas de la docente/);
    expect(t).not.toMatch(/Ejemplos de correcciones/);
  });

  it("no lleva ningún id de consigna (sólo números)", () => {
    const pedido = armarPedidoCorreccion(contexto(), [pdf], [foto1, foto2]);
    const todo = JSON.stringify(pedido);
    for (const id of IDS) expect(todo).not.toContain(id);
  });

  it("el sistema pide no inventar, no transcribir nombres y puntaje por consigna sin nota final", () => {
    const { sistema } = armarPedidoCorreccion(contexto(), [pdf], [foto1]);
    expect(sistema).toContain("[[palabra?]]");
    expect(sistema).toContain("[nombre]");
    expect(sistema).toMatch(/de 0 a 10/);
    expect(sistema).toMatch(/nota final/);
  });

  it("sin material no marca caché y arranca por el TP", () => {
    const { bloques } = armarPedidoCorreccion(contexto(), [], [foto1]);
    expect(bloques[0]?.type).toBe("text");
    expect(JSON.stringify(bloques)).not.toContain("cache_control");
  });
});

describe("armarPedidoSugerencia", () => {
  it("material con caché, las consignas y la forma de la respuesta; sin fotos", () => {
    const { reglas: _r, ejemplos: _e, ...ctx } = contexto();
    const { sistema, bloques } = armarPedidoSugerencia(ctx, [pdf]);
    expect(bloques[0]).toMatchObject({ type: "document", cache_control: { type: "ephemeral" } });
    expect(bloques.some((b) => b.type === "image")).toBe(false);
    const t = textos(bloques);
    expect(t).toMatch(/Consigna 1 \(peso 2\)/);
    expect(t).toContain('"respuestaEsperada"');
    expect(sistema.length).toBeGreaterThan(0);
  });
});
