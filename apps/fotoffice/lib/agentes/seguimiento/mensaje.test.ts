import { describe, expect, it } from "vitest";
import { sugerirValores } from "@/lib/bandeja/plantillas-puro";
import {
  botonAprobar,
  mensajeDeSeguimiento,
  notaDeContesto,
  PLANTILLAS_SEGUIMIENTO,
  plantillaDeSeguimiento,
  tecladoDeSeguimiento,
  textoParaEnviar,
  type DatosMensajeSeguimiento,
} from "./mensaje";

const datos = { nombre: "Laura Gómez", categoria: "15 años", rutaPresupuesto: "w/dnx/presupuesto/abc" };

const base: DatosMensajeSeguimiento = {
  paso: 1,
  nombre: "Laura Gómez",
  categoria: "15 años",
  fechaEvento: "2027-03-20",
  vio: true,
  vencidoEl: null,
  contenido: "¡Hola Laura! ¿Pudiste verlo?",
  via: "TEXTO",
};

const CORREGIR = "Para corregir, respondé a este mensaje.";
const PERDIDA = "Para marcarla como perdida, entrá a «Mi día» (pide el motivo).";

describe("plantillaDeSeguimiento", () => {
  it("arma la plantilla del paso 1 con el nombre de pila, el evento y el enlace", () => {
    expect(plantillaDeSeguimiento(1, datos)).toEqual({
      nombre: "seguimiento_cotizacion",
      idioma: "es_AR",
      cuerpo: ["Laura", "tus 15"],
      boton: "w/dnx/presupuesto/abc",
    });
  });
  it("el paso 2 usa la segunda plantilla", () => {
    expect(plantillaDeSeguimiento(2, datos)?.nombre).toBe("segundo_seguimiento_cotizacion");
    expect(PLANTILLAS_SEGUIMIENTO).toEqual({ 1: "seguimiento_cotizacion", 2: "segundo_seguimiento_cotizacion" });
  });
  it("los valores salen de lo que propone la Bandeja, en los dos pasos", () => {
    for (const categoria of ["Sesión de Fotos", "Cumpleaños Infantiles/adultos", "Egresados", "Impresiones", "15 años"]) {
      const esperado = sugerirValores(
        { nombre: "seguimiento_cotizacion", variables: 2 },
        { nombre: datos.nombre, categoria, fechaEvento: null, proximaCita: null },
      );
      for (const paso of [1, 2] as const) expect(plantillaDeSeguimiento(paso, { ...datos, categoria })?.cuerpo).toEqual(esperado);
    }
  });
  it("sin nombre no hay plantilla (Meta rechaza valores vacíos)", () => {
    for (const nombre of [null, "   "]) {
      expect(plantillaDeSeguimiento(1, { ...datos, nombre })).toBeNull();
      expect(plantillaDeSeguimiento(2, { ...datos, nombre, categoria: null })).toBeNull();
    }
  });
});

describe("textoParaEnviar", () => {
  it("agrega el enlace al final del texto", () => {
    expect(textoParaEnviar("Hola", "https://x.ar/p/abc")).toBe("Hola\n\nhttps://x.ar/p/abc");
  });
  it("sin texto queda sólo el enlace", () => {
    expect(textoParaEnviar("", "https://x.ar/p/abc")).toBe("https://x.ar/p/abc");
  });
});

describe("mensajeDeSeguimiento", () => {
  it("muestra los datos de la consulta y el texto a corregir", () => {
    expect(mensajeDeSeguimiento(base)).toBe(
      [
        "📨 <b>Seguimiento para aprobar</b>",
        "Laura Gómez",
        "15 años · 20/03",
        "Ya vio el presupuesto",
        "",
        "¡Hola Laura! ¿Pudiste verlo?",
        "",
        `<i>${CORREGIR}</i>`,
      ].join("\n"),
    );
  });
  it("escapa el HTML", () => {
    const t = mensajeDeSeguimiento({ ...base, nombre: "A <b> & B", categoria: "<x>", contenido: "1 < 2" });
    expect(t).toContain("A &lt;b&gt; &amp; B");
    expect(t).toContain("&lt;x&gt;");
    expect(t).toContain("1 &lt; 2");
  });
  it("sin fecha y sin vista lo dice", () => {
    const t = mensajeDeSeguimiento({ ...base, fechaEvento: null, vio: false });
    expect(t).toContain("\n15 años\n");
    expect(t).toContain("Todavía no abrió el presupuesto");
  });
  it("avisa si el presupuesto venció", () => {
    expect(mensajeDeSeguimiento({ ...base, vencidoEl: "2026-12-12" })).toContain("El presupuesto venció el 12/12");
    expect(mensajeDeSeguimiento(base)).not.toContain("venció");
  });
  it("con plantilla, correo o copia no ofrece corregir", () => {
    const plantilla = mensajeDeSeguimiento({ ...base, via: "PLANTILLA" });
    expect(plantilla).toContain("Sale con el texto fijo aprobado por Meta: no se puede corregir.");
    expect(plantilla).not.toContain(CORREGIR);
    expect(mensajeDeSeguimiento({ ...base, via: "CORREO" })).toContain("Sale por correo");
    expect(mensajeDeSeguimiento({ ...base, via: "CORREO" })).not.toContain(CORREGIR);
    expect(mensajeDeSeguimiento({ ...base, via: "COPIA" })).toContain("copiá el mensaje");
    expect(mensajeDeSeguimiento({ ...base, via: "COPIA" })).not.toContain(CORREGIR);
  });
  it("numera las correcciones", () => {
    expect(mensajeDeSeguimiento({ ...base, version: 1 })).toContain("Seguimiento · versión 2");
  });
  it("la corrección del segundo seguimiento lo sigue diciendo", () => {
    expect(mensajeDeSeguimiento({ ...base, paso: 2, version: 1 })).toContain("Segundo seguimiento · versión 2");
  });
  it("el paso 3 pregunta, sin mensaje, y explica cómo marcarla perdida", () => {
    const t = mensajeDeSeguimiento({ ...base, paso: 3, via: "PREGUNTA", contenido: "no va" });
    expect(t).toContain("¿La damos por perdida?");
    expect(t).toContain(PERDIDA);
    expect(t).not.toContain("no va");
    expect(mensajeDeSeguimiento(base)).not.toContain(PERDIDA);
  });
});

describe("botones", () => {
  it("el botón de aprobar cambia si el presupuesto venció", () => {
    expect(botonAprobar(1, false, "TEXTO")).toBe("✅ Aprobar y enviar");
    expect(botonAprobar(1, false, "PLANTILLA")).toBe("✅ Aprobar y enviar");
    expect(botonAprobar(2, true, "PLANTILLA")).toBe("🔁 Renovar 15 días y mandar");
    expect(botonAprobar(3, true, "PREGUNTA")).toBe("🗓 Seguir 7 días más");
  });
  it("sin WhatsApp el botón dice por dónde: a mano o por correo", () => {
    expect(botonAprobar(1, false, "COPIA")).toBe("✅ Ya lo mandé yo");
    expect(botonAprobar(2, true, "COPIA")).toBe("🔁 Renovar 15 días · ya lo mandé yo");
    expect(botonAprobar(1, false, "CORREO")).toBe("✅ Aprobar y mandar por correo");
    expect(botonAprobar(1, true, "CORREO")).toBe("🔁 Renovar 15 días y mandar por correo");
    expect(tecladoDeSeguimiento("x", 1, { vencido: false, via: "COPIA" }).inline_keyboard[0]![0]).toEqual({ text: "✅ Ya lo mandé yo", callback_data: "sc:a:x" });
  });
  it("pasos 1 y 2: aprobar y descartar", () => {
    expect(tecladoDeSeguimiento("x", 1, { vencido: false, via: "TEXTO" })).toEqual({
      inline_keyboard: [[
        { text: "✅ Aprobar y enviar", callback_data: "sc:a:x" },
        { text: "❌ Descartar", callback_data: "sc:d:x" },
      ]],
    });
    expect(tecladoDeSeguimiento("x", 2, { vencido: true, via: "PLANTILLA" }).inline_keyboard[0]![0]).toEqual({ text: "🔁 Renovar 15 días y mandar", callback_data: "sc:a:x" });
  });
  it("paso 3: posponer y descartar, sin botón de perdida", () => {
    expect(tecladoDeSeguimiento("x", 3, { vencido: false, via: "PREGUNTA" })).toEqual({
      inline_keyboard: [[
        { text: "🗓 Seguir 7 días más", callback_data: "sc:p:x" },
        { text: "❌ Descartar", callback_data: "sc:d:x" },
      ]],
    });
  });
});

describe("notaDeContesto", () => {
  it("dice quién contestó y a quién pasa", () => {
    expect(notaDeContesto("Laura Gómez", "Sabi")).toBe("Laura Gómez contestó el seguimiento: pasa a Sabi");
  });
});
