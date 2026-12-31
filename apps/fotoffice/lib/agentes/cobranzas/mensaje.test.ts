import { describe, expect, it } from "vitest";
import {
  bloqueTransferencia,
  mensajeDeCobranza,
  montoCobranza,
  plantillaDeCobranza,
  tecladoDeCobranza,
  textoParaEnviar,
  type DatosMensajeCobranza,
} from "./mensaje";

const datos = {
  alias: "dnx.estudio",
  cbuCvu: "0000003100012345678901",
  titular: "Daniel Cuart",
  cuit: "20123456789",
  banco: "Mercado Pago",
};
const sinNada = { alias: null, cbuCvu: null, titular: null, cuit: null, banco: null };

describe("montoCobranza", () => {
  it("usa punto de miles y sólo muestra centavos si los hay", () => {
    expect(montoCobranza(150000)).toBe("$150.000");
    expect(montoCobranza(150000.5)).toBe("$150.000,50");
    expect(montoCobranza(1234567.89)).toBe("$1.234.567,89");
    expect(montoCobranza(1500)).toBe("$1.500");
  });
});

describe("bloqueTransferencia", () => {
  it("arma el bloque completo", () => {
    expect(bloqueTransferencia(150000, datos)).toBe(
      [
        "Monto a transferir: $150.000",
        "Alias: dnx.estudio",
        "CBU/CVU: 0000003100012345678901",
        "Titular: Daniel Cuart · CUIT: 20123456789 · Banco: Mercado Pago",
        "Cuando transfieras, mandanos el comprobante por acá. 🙌",
      ].join("\n"),
    );
  });

  it("omite las líneas de los datos que faltan", () => {
    expect(bloqueTransferencia(150000, { ...sinNada, alias: "dnx.estudio" })).toBe(
      "Monto a transferir: $150.000\nAlias: dnx.estudio\nCuando transfieras, mandanos el comprobante por acá. 🙌",
    );
    expect(bloqueTransferencia(150000, { ...datos, alias: null })).not.toContain("Alias");
  });

  it("une sólo los datos del titular que estén", () => {
    expect(bloqueTransferencia(1, { ...datos, cuit: null })).toContain("\nTitular: Daniel Cuart · Banco: Mercado Pago\n");
    expect(bloqueTransferencia(1, { ...sinNada, banco: "Nación" })).toContain("\nBanco: Nación\n");
  });
});

describe("textoParaEnviar", () => {
  it("sin texto de Claude (una fila vieja) queda sólo el bloque", () => {
    expect(textoParaEnviar("", 150000, datos).startsWith("Monto a transferir: $150.000")).toBe(true);
  });

  it("pega el bloque después del texto, con una línea en blanco", () => {
    expect(textoParaEnviar("Hola Ana, ¿cómo estás?", 150000, datos)).toBe(
      `Hola Ana, ¿cómo estás?\n\n${bloqueTransferencia(150000, datos)}`,
    );
  });
});

describe("plantillaDeCobranza", () => {
  const x = { nombre: "Ana", trabajo: "XV de Ana", montoArs: 150000, datos };

  it("arma la plantilla del primer paso", () => {
    expect(plantillaDeCobranza(1, x)).toEqual({
      nombre: "recordatorio_cuota",
      idioma: "es_AR",
      cuerpo: ["Ana", "XV de Ana", "$150.000", "dnx.estudio", "0000003100012345678901", "Daniel Cuart"],
    });
  });

  it("usa la segunda plantilla en el paso 2 y pone una raya en lo que falta", () => {
    const p = plantillaDeCobranza(2, { ...x, datos: { ...datos, cbuCvu: null, titular: null } });
    expect(p.nombre).toBe("segundo_aviso_cuota");
    expect(p.cuerpo.slice(3)).toEqual(["dnx.estudio", "—", "—"]);
  });
});

describe("tecladoDeCobranza", () => {
  it("ofrece aprobar o descartar en los pasos con envío", () => {
    for (const paso of [1, 2] as const) {
      expect(tecladoDeCobranza("x", paso).inline_keyboard).toEqual([[
        { text: "✅ Aprobar y enviar", callback_data: "co:a:x" },
        { text: "❌ Descartar", callback_data: "co:d:x" },
      ]]);
    }
  });

  it("sin teléfono ofrece copiar el mensaje en lugar de enviarlo", () => {
    expect(tecladoDeCobranza("x", 1, { copiar: true }).inline_keyboard).toEqual([[
      { text: "📋 Copiar el mensaje", callback_data: "co:a:x" },
      { text: "❌ Descartar", callback_data: "co:d:x" },
    ]]);
  });

  it("en el paso 3 pide confirmar el llamado", () => {
    expect(tecladoDeCobranza("x", 3).inline_keyboard).toEqual([[
      { text: "📞 Ya llamé", callback_data: "co:a:x" },
      { text: "❌ Descartar", callback_data: "co:d:x" },
    ]]);
  });
});

describe("mensajeDeCobranza", () => {
  const base: DatosMensajeCobranza = {
    paso: 1,
    nombre: "Ana <B> & Co",
    trabajo: "XV de <Ana>",
    telefono: "341 555-1234",
    montoArs: 150000,
    diasDeAtraso: 5,
    contenido: "Hola <Ana> & familia",
    via: "TEXTO",
  };

  it("escapa el HTML y detalla atraso y monto", () => {
    const m = mensajeDeCobranza(base);
    expect(m).toContain("Ana &lt;B&gt; &amp; Co");
    expect(m).toContain("XV de &lt;Ana&gt;");
    expect(m).toContain("Hola &lt;Ana&gt; &amp; familia");
    expect(m).toContain("5 días de atraso · $150.000");
    expect(m).toContain("Para corregir, respondé a este mensaje.");
    expect(m).not.toContain("Meta");
  });

  it("usa el singular con un día y numera las correcciones", () => {
    const m = mensajeDeCobranza({ ...base, diasDeAtraso: 1, version: 1 });
    expect(m).toContain("1 día de atraso");
    expect(m).toContain("versión 2");
  });

  it("avisa que la plantilla no se puede corregir", () => {
    const m = mensajeDeCobranza({ ...base, paso: 2, via: "PLANTILLA" });
    expect(m).toContain("Sale con el texto fijo aprobado por Meta: no se puede corregir.");
    expect(m).not.toContain("Para corregir");
  });

  it("sin teléfono avisa que hay que copiarlo y se puede corregir", () => {
    const m = mensajeDeCobranza({ ...base, via: "COPIAR" });
    expect(m).toContain("Hola &lt;Ana&gt; &amp; familia");
    expect(m).toContain("No tiene teléfono cargado: copiá el mensaje y mandalo por otro lado.");
    expect(m).toContain("Para corregir, respondé a este mensaje.");
    expect(m).not.toContain("Meta");
  });

  it("en el paso 3 muestra el teléfono y la deuda, sin texto para enviar", () => {
    const d: DatosMensajeCobranza = { ...base, paso: 3, via: "LLAMADO" };
    const m = mensajeDeCobranza(d);
    expect(m).toContain("Teléfono: 341 555-1234");
    expect(m).toContain("$150.000");
    expect(m).not.toContain("Hola");
    expect(m).not.toContain("Para corregir");
    expect(mensajeDeCobranza({ ...d, telefono: null })).toContain("Sin teléfono cargado");
  });
});
