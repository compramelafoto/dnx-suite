import { describe, expect, it } from "vitest";
import { claveSegunEvento, correoDelCuestionario } from "./al-firmar-puro";
import { actualizarCopia, copiasParaActualizar, CUESTIONARIO_BODAS, CUESTIONARIO_XV, DEFINICION_BODAS_V1 } from "./de-fabrica";
import { personalizarDefinicion, personalizarTexto } from "./nombres";
import { normalizarRespuestas } from "./respuestas";

function etiquetas(valores: Record<string, string>): string[] {
  return personalizarDefinicion(CUESTIONARIO_BODAS.definicion, valores).secciones.flatMap((s) => s.preguntas.map((p) => p.etiqueta));
}

describe("bodas con los nombres de la pareja", () => {
  it("una pareja de novia y novio: cada pregunta dice su nombre", () => {
    const e = etiquetas({ novia_nombre: "Laura Gómez", novio_nombre: "Lucas Pérez" });
    expect(e).toContain("Número de WhatsApp de Laura");
    expect(e).toContain("Instagram de Lucas");
    expect(e).toContain("Nombres de los padres de Laura");
    expect(e).toContain("Hermanos de Lucas");
    expect(e).toContain("¿Dónde se prepara Laura? Lugar, horario aproximado y quiénes acompañan");
  });

  it("una pareja de dos varones funciona igual", () => {
    const e = etiquetas({ novia_nombre: "Alexis", novio_nombre: "Ulises" });
    expect(e).toContain("Nombres de los padres de Alexis");
    expect(e).toContain("Nombres de los padres de Ulises");
  });

  it("no queda ninguna «novia» ni «novio» a la vista, ni marcas sin reemplazar", () => {
    const todo = [...etiquetas({}), ...etiquetas({ novia_nombre: "Ana", novio_nombre: "Sol" })].join(" ").toLowerCase();
    expect(todo).not.toMatch(/\bnovi[ao]s?\b/);
    expect(todo).not.toContain("{");
  });

  it("sin nombres todavía, dice «la primera persona» y «la segunda persona»", () => {
    const e = etiquetas({});
    expect(e).toContain("Número de WhatsApp de la primera persona");
    expect(e).toContain("Hermanos de la segunda persona");
  });

  it("los nombres se piden primero", () => {
    const primeras = CUESTIONARIO_BODAS.definicion.secciones[0].preguntas.slice(0, 2).map((p) => p.id);
    expect(primeras).toEqual(["novia_nombre", "novio_nombre"]);
  });

  it("los ids no cambian, así se recuperan las respuestas viejas", () => {
    const ids = (d: typeof DEFINICION_BODAS_V1) => d.secciones.flatMap((s) => s.preguntas.map((p) => p.id)).sort();
    expect(ids(CUESTIONARIO_BODAS.definicion)).toEqual(ids(DEFINICION_BODAS_V1));
  });

  it("las respuestas se guardan con la etiqueta que vio el cliente", () => {
    const r = normalizarRespuestas(CUESTIONARIO_BODAS.definicion, { novia_nombre: "Laura", novio_nombre: "Lucas", padres_novio: "Marta y Juan" });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.respuestas.find((x) => x.preguntaId === "padres_novio")?.etiqueta).toBe("Nombres de los padres de Lucas");
  });

  it("el de quinceañeras no cambia", () => {
    expect(CUESTIONARIO_XV.definicion.secciones.flatMap((s) => s.preguntas.map((p) => p.etiqueta)).join(" ")).not.toContain("{");
  });

  it("un texto sin marcas queda igual", () => {
    expect(personalizarTexto("Salón del evento", { x: "y" })).toBe("Salón del evento");
  });
});

describe("pasar las copias viejas a la versión nueva", () => {
  it("una copia sin tocar queda igual a la nueva", () => {
    expect(copiasParaActualizar([{ id: "c1", clave: "bodas", definicion: structuredClone(DEFINICION_BODAS_V1) }])).toEqual([
      { id: "c1", definicion: CUESTIONARIO_BODAS.definicion },
    ]);
  });

  it("lo que el estudio editó se respeta y el resto se actualiza", () => {
    const editada = structuredClone(DEFINICION_BODAS_V1);
    const prov = editada.secciones.find((s) => s.id === "proveedores")!;
    prov.descripcion = "Pongan la cuenta de Instagram de cada proveedor.";
    editada.secciones[0].preguntas.find((p) => p.id === "novio_instagram")!.etiqueta = "IG del novio";
    const r = actualizarCopia("bodas", editada)!;
    expect(r.secciones.find((s) => s.id === "proveedores")!.descripcion).toBe("Pongan la cuenta de Instagram de cada proveedor.");
    const primera = r.secciones[0];
    expect(primera.titulo).toBe("Ustedes");
    expect(primera.preguntas.map((p) => p.id).slice(0, 2)).toEqual(["novia_nombre", "novio_nombre"]);
    expect(primera.preguntas.find((p) => p.id === "novio_instagram")!.etiqueta).toBe("IG del novio");
    expect(primera.preguntas.find((p) => p.id === "novia_whatsapp")!.etiqueta).toBe("Número de WhatsApp de {novia_nombre|la primera persona}");
    expect(r.secciones.find((s) => s.id === "familia")!.preguntas[0].etiqueta).toBe("Nombres de los padres de {novia_nombre|la primera persona}");
  });

  it("la que ya está nueva y la de quinceañeras no se tocan", () => {
    expect(
      copiasParaActualizar([
        { id: "c1", clave: "bodas", definicion: CUESTIONARIO_BODAS.definicion },
        { id: "c2", clave: "xv", definicion: CUESTIONARIO_XV.definicion },
      ]),
    ).toEqual([]);
  });
});

describe("qué cuestionario va según el nombre del pedido", () => {
  it.each([
    ["Fiesta Cumpleaños de 15 de Pilar", "xv"],
    ["Cumple de XV de Juana + Plataforma + Glitter", "xv"],
    ["Sesión Previa y Fiesta Cumpleaños de 15 - Clara Galimberti", "xv"],
    ["Cobertura Fotográfica 15 Años y Plataforma 360°", "xv"],
    ["XV de Uma", "xv"],
    ["Boda Andrea y Mauro", "bodas"],
    ["Cobertura de boda (Civil, ceremonia y fiesta)", "bodas"],
    ["BODA de JAVIERA y NAHUEL", "bodas"],
  ])("«%s» → %s", (nombre, clave) => {
    expect(claveSegunEvento(nombre)).toBe(clave);
  });

  it.each([
    "Alquiler de plataforma 360 para cumple de 15 En Arroyo Seco",
    "ALquiler PLataforma 360 para BodaDamian Quaglia",
    "Plataforma en Cumple de 15 - Lola Night Club",
    "Curso de Fotografía de XV MAYO 2024",
    "Cobertura 2da cámara con RT en BODA",
    "Cumpleaños de 40 de Belén",
    "Cobertura de evento - 100 años",
    "Bautismo",
    "",
    null,
  ])("«%s» no lleva cuestionario", (nombre) => {
    expect(claveSegunEvento(nombre)).toBeNull();
  });
});

describe("el correo del cuestionario", () => {
  it("bodas habla en plural y trae el enlace y el logo", () => {
    const c = correoDelCuestionario({ estudio: "DNX Estudio", nombre: "Laura", clave: "bodas", url: "https://x.test/cuestionario/abc", contacto: "WhatsApp 341", logoUrl: "https://img.test/logo.png" });
    expect(c.subject).toBe("Contanos de ustedes y de su boda · DNX Estudio");
    expect(c.text).toContain("https://x.test/cuestionario/abc");
    expect(c.html).toContain('src="https://img.test/logo.png"');
    expect(c.html).toContain("Completar el cuestionario");
  });

  it("XV habla de la quinceañera y escapa lo que viene de la base", () => {
    const c = correoDelCuestionario({ estudio: "<b>Estudio</b>", nombre: "", clave: "xv", url: "https://x.test/c", contacto: null });
    expect(c.subject).toContain("tu fiesta");
    expect(c.text.startsWith("¡Hola!")).toBe(true);
    expect(c.html).not.toContain("<b>Estudio</b>");
  });
});
