import { describe, expect, it } from "vitest";
import { AGENTES, INFO_AGENTE, agenteDelBoton } from "./catalogo";

describe("agenteDelBoton", () => {
  it("reconoce el agente por el prefijo del botón", () => {
    expect(agenteDelBoton("pe:p:abc")).toBe("PERIODISTA");
    expect(agenteDelBoton("ve:a:x")).toBe("VENDEDOR");
    expect(agenteDelBoton("sa:a:x")).toBe("SALUDOS");
    expect(agenteDelBoton("co:a:abc")).toBe("COBRANZAS");
    expect(agenteDelBoton("sc:a:abc")).toBe("SEGUIMIENTO");
    expect(agenteDelBoton("st:a:x")).toBe("STOCK");
  });

  it("devuelve null si el botón no es de un agente o no hay dato", () => {
    expect(agenteDelBoton("ap:1")).toBeNull();
    expect(agenteDelBoton("pe")).toBeNull();
    expect(agenteDelBoton("")).toBeNull();
    expect(agenteDelBoton(null)).toBeNull();
  });
});

describe("catálogo de agentes", () => {
  it("tiene los seis, cada uno con un prefijo de botón distinto", () => {
    expect([...AGENTES]).toEqual(["PERIODISTA", "VENDEDOR", "SALUDOS", "COBRANZAS", "SEGUIMIENTO", "STOCK"]);
    const prefijos = AGENTES.map((a) => INFO_AGENTE[a].prefijoBoton);
    expect(new Set(prefijos).size).toBe(AGENTES.length);
  });

  it("guarda el nombre y el plazo por omisión de cada uno", () => {
    expect(INFO_AGENTE).toEqual({
      PERIODISTA: { nombre: "Periodista (notas del blog)", plazoHorasPorOmision: 24, prefijoBoton: "pe" },
      VENDEDOR: { nombre: "Vendedor (correos a contactos)", plazoHorasPorOmision: 48, prefijoBoton: "ve" },
      SALUDOS: { nombre: "Saludos (aniversarios y cumpleaños)", plazoHorasPorOmision: null, prefijoBoton: "sa" },
      COBRANZAS: { nombre: "Cobranzas (cuotas vencidas)", plazoHorasPorOmision: 48, prefijoBoton: "co" },
      SEGUIMIENTO: { nombre: "Seguimiento de consultas", plazoHorasPorOmision: 48, prefijoBoton: "sc" },
      STOCK: { nombre: "Stock y compras", plazoHorasPorOmision: 48, prefijoBoton: "st" },
    });
    expect(INFO_AGENTE.SEGUIMIENTO).toEqual({ nombre: "Seguimiento de consultas", plazoHorasPorOmision: 48, prefijoBoton: "sc" });
    expect(INFO_AGENTE.STOCK.plazoHorasPorOmision).toBe(48);
    expect(INFO_AGENTE.COBRANZAS).toEqual({ nombre: "Cobranzas (cuotas vencidas)", plazoHorasPorOmision: 48, prefijoBoton: "co" });
  });
});
