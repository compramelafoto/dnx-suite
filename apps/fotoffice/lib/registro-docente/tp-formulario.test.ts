import { describe, expect, it } from "vitest";
import { getterDe } from "./formulario";
import { leerFormularioCorreccion, leerFormularioTp } from "./tp-formulario";

const fd = (campos: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(campos)) f.set(k, v);
  return f;
};

const base = { titulo: " TP Revolución de Mayo ", periodo: "T1", entregaHasta: "2026-12-20", consignaGeneral: "  Leé el capítulo 3. " };

describe("leerFormularioTp", () => {
  it("lee las consignas en orden, con id cuando lo traen y la respuesta opcional", () => {
    const r = leerFormularioTp(
      getterDe(
        fd({
          ...base,
          consignas_n: "2",
          consigna_0_id: "c1",
          consigna_0_texto: "¿Quiénes formaron la Primera Junta?",
          consigna_0_peso: "60",
          consigna_0_respuesta: "Saavedra, Moreno…",
          consigna_1_texto: "Explicá el Cabildo abierto.",
          consigna_1_peso: "40",
          consigna_1_respuesta: "  ",
        }),
      ),
    );
    expect(r).toEqual({
      ok: true,
      datos: {
        titulo: "TP Revolución de Mayo",
        tipo: "ESCRITO",
        periodo: "T1",
        entregaHasta: "2026-12-20",
        consignaGeneral: "Leé el capítulo 3.",
        consignas: [
          { id: "c1", texto: "¿Quiénes formaron la Primera Junta?", peso: 60, respuestaEsperada: "Saavedra, Moreno…" },
          { texto: "Explicá el Cabildo abierto.", peso: 40, respuestaEsperada: null },
        ],
      },
    });
  });

  it("sin «tipo» el TP es escrito; con «FOTOGRAFIA» es de fotografía; un valor raro es escrito", () => {
    const fila = { consignas_n: "1", consigna_0_texto: "a", consigna_0_peso: "100" };
    const tipoDe = (extra: Record<string, string>) => {
      const r = leerFormularioTp(getterDe(fd({ ...base, ...fila, ...extra })));
      return r.ok ? r.datos.tipo : null;
    };
    expect(tipoDe({})).toBe("ESCRITO");
    expect(tipoDe({ tipo: "FOTOGRAFIA" })).toBe("FOTOGRAFIA");
    expect(tipoDe({ tipo: "ESCRITO" })).toBe("ESCRITO");
    expect(tipoDe({ tipo: "otra cosa" })).toBe("ESCRITO");
  });

  it("los % tienen que sumar 100 (mensaje de validarPesos)", () => {
    const r = leerFormularioTp(
      getterDe(fd({ ...base, consignas_n: "2", consigna_0_texto: "a", consigna_0_peso: "50", consigna_1_texto: "b", consigna_1_peso: "40" })),
    );
    expect(r).toEqual({ ok: false, error: "Los pesos tienen que sumar 100 %, ahora suman 90 %." });
  });

  it("pide título, período y texto de cada consigna", () => {
    expect(leerFormularioTp(getterDe(fd({ ...base, titulo: " " })))).toEqual({ ok: false, error: "Poné el título del TP." });
    expect(leerFormularioTp(getterDe(fd({ ...base, periodo: "" })))).toEqual({ ok: false, error: "Elegí el período." });
    const sinTexto = leerFormularioTp(getterDe(fd({ ...base, consignas_n: "1", consigna_0_peso: "100" })));
    expect(sinTexto).toEqual({ ok: false, error: "La consigna 1 no tiene texto." });
  });

  it("un % que no es número da error y sin consignas pide al menos una", () => {
    const r = leerFormularioTp(getterDe(fd({ ...base, consignas_n: "1", consigna_0_texto: "a", consigna_0_peso: "mucho" })));
    expect(r).toEqual({ ok: false, error: "El % de la consigna 1 tiene que ser un número." });
    expect(leerFormularioTp(getterDe(fd({ ...base, consignas_n: "0" })))).toEqual({ ok: false, error: "Cargá al menos una consigna." });
  });

  it("ignora filas vacías y una fecha mal escrita queda sin fecha", () => {
    const r = leerFormularioTp(
      getterDe(fd({ ...base, entregaHasta: "20/12", consignas_n: "2", consigna_0_texto: "a", consigna_0_peso: "100" })),
    );
    expect(r.ok && r.datos.consignas.length).toBe(1);
    expect(r.ok && r.datos.entregaHasta).toBe(null);
  });
});

describe("leerFormularioCorreccion", () => {
  it("arma los puntajes por consigna y lee nota final y devolución", () => {
    const f = new FormData();
    f.set("entregaId", "e1");
    f.set("puntaje:c1", " 7,5 ");
    f.set("comentario:c1", " Bien ");
    f.set("puntaje:c2", "");
    f.set("notaFinal", " 8 ");
    f.set("devolucion", " Muy buen trabajo ");
    expect(leerFormularioCorreccion(f.entries())).toEqual({
      puntajes: { c1: { puntaje: "7,5", comentario: "Bien" }, c2: { puntaje: "", comentario: "" } },
      notaFinal: "8",
      devolucion: "Muy buen trabajo",
    });
  });

  it("lee las decisiones sobre lo que está fuera del apunte y descarta las que no existen", () => {
    const f = new FormData();
    f.set("puntaje:c1", "7");
    f.set("fuera_f1", "SUMA");
    f.set("fuera_f2", "OTRA");
    expect(leerFormularioCorreccion(f.entries()).decisionesFuera).toEqual({ f1: "SUMA" });
  });

  it("sin campos fuera_ no trae decisiones", () => {
    const f = new FormData();
    f.set("puntaje:c1", "7");
    expect(leerFormularioCorreccion(f.entries()).decisionesFuera).toBeUndefined();
  });
});
