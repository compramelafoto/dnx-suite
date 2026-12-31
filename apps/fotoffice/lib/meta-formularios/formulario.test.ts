import { describe, expect, it } from "vitest";
import {
  bloqueParaElBot, campoDe, leerAvisosDeFormulario, leerMetaFormulario, leerRespuestas, mensajeDeLaConsulta, renglones, tipoDeConsulta,
} from "./formulario";

const FIELD_DATA = [
  { name: "full_name", values: ["Sofía Pérez"] },
  { name: "phone_number", values: ["+5493415551234"] },
  { name: "email", values: ["sofi@example.com"] },
  { name: "¿qué_tipo_de_evento_es?", values: ["xv"] },
  { name: "¿en_qué_mes_es_la_fiesta?", values: ["marzo_2027"] },
  { name: "¿qué_necesitás?", values: ["fotos_y_video"] },
  { name: "¿cuánto_pensás_invertir?", values: ["$500.000_a_$750.000"] },
  { name: "¿cómo_nos_conociste?", values: ["instagram"] },
];

describe("leerAvisosDeFormulario", () => {
  it("toma los leadgen y descarta repetidos y otros campos", () => {
    const payload = {
      object: "page",
      entry: [{
        changes: [
          { field: "leadgen", value: { leadgen_id: "111", page_id: "9", form_id: "7", ad_id: "5" } },
          { field: "leadgen", value: { leadgen_id: "111", page_id: "9" } },
          { field: "feed", value: { post_id: "x" } },
          { field: "leadgen", value: { leadgen_id: "no-numero" } },
        ],
      }],
    };
    expect(leerAvisosDeFormulario(payload)).toEqual([{ leadId: "111", pageId: "9", formId: "7", adId: "5" }]);
    expect(leerAvisosDeFormulario(null)).toEqual([]);
    expect(leerAvisosDeFormulario({ entry: "x" })).toEqual([]);
  });
});

describe("campoDe", () => {
  it("reconoce las preguntas por sus palabras", () => {
    expect(campoDe("¿cuánto_pensás_invertir?")).toBe("presupuesto");
    expect(campoDe("¿qué_presupuesto_tenés_para_el_evento?")).toBe("presupuesto");
    expect(campoDe("¿en_qué_mes_es_el_evento?")).toBe("mes");
    expect(campoDe("¿qué_tipo_de_evento_es?")).toBe("tipo");
    expect(campoDe("¿solo_fotos_o_también_video?")).toBe("servicio");
    expect(campoDe("mensaje")).toBeNull();
    expect(campoDe("first_name")).toBe("nombrePila");
  });
});

describe("leerRespuestas", () => {
  it("arma los datos y deja legibles las opciones", () => {
    const f = leerRespuestas(FIELD_DATA);
    expect(f).toMatchObject({
      nombre: "Sofía Pérez",
      email: "sofi@example.com",
      telefono: "+5493415551234",
      waId: "5493415551234",
      tipoDeEvento: "Xv",
      mes: "Marzo 2027",
      servicio: "Fotos y video",
      presupuesto: "$500.000 a $750.000",
    });
    expect(f.otras).toEqual([{ pregunta: "¿cómo nos conociste?", respuesta: "Instagram" }]);
  });
  it("junta nombre y apellido sueltos y tolera basura", () => {
    const f = leerRespuestas([{ name: "first_name", values: ["Ana"] }, { name: "last_name", values: ["Gómez"] }, { name: "x", values: [] }, null]);
    expect(f.nombre).toBe("Ana Gómez");
    expect(leerRespuestas("nada").nombre).toBeNull();
  });
});

describe("tipoDeConsulta", () => {
  it("XV por omisión; boda y otros", () => {
    expect(tipoDeConsulta(null)).toBe("XV");
    expect(tipoDeConsulta("Cumple de 15")).toBe("XV");
    expect(tipoDeConsulta("Xv")).toBe("XV");
    expect(tipoDeConsulta("Casamiento")).toBe("BODA");
    expect(tipoDeConsulta("Bautismo")).toBe("OTRO_EVENTO");
  });
});

describe("textos", () => {
  const f = leerRespuestas(FIELD_DATA);
  it("mensaje de la consulta con el anuncio", () => {
    const m = mensajeDeLaConsulta(f, "XV-11 Sin sorpresas");
    expect(m).toContain("«XV-11 Sin sorpresas»");
    expect(m).toContain("Qué necesita: Fotos y video");
    expect(m).toContain("Presupuesto que piensa invertir: $500.000 a $750.000");
  });
  it("bloque del bot: dice la cotización en preparación sólo si lo está", () => {
    const m = { renglones: renglones(f) };
    expect(bloqueParaElBot(m, true)).toContain("ya está en preparación");
    expect(bloqueParaElBot(m, false)).not.toContain("ya está en preparación");
    expect(bloqueParaElBot(m, false)).toContain("- Fecha o mes de la fiesta: Marzo 2027");
  });
  it("leerMetaFormulario ignora lo que no es un formulario", () => {
    expect(leerMetaFormulario(null)).toBeNull();
    expect(leerMetaFormulario({ otra: 1 })).toBeNull();
    expect(leerMetaFormulario({ metaFormulario: { leadId: "1", renglones: ["a", 2] } })?.renglones).toEqual(["a"]);
  });
});
