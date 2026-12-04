import { describe, expect, it } from "vitest";
import { textoAvisoPagos } from "./aviso-pagos-texto";
import type { PagoPendiente } from "./cronograma";

const pago = (clave: string, fecha: string, importe: number, proveedor: string | null = "Lab"): PagoPendiente => ({
  clave, pedidoId: "p", numero: "1", concepto: "Álbum", proveedor, evento: "XV de Sofía", fecha, importe,
});

const VIERNES = "2026-12-04";
const LUNES = "2026-12-07";

describe("textoAvisoPagos", () => {
  it("sin nada para hoy ni próximos no avisa (salvo atrasados los lunes)", () => {
    const base = { hoy: [], proximos: [], atrasados: [pago("a", "2026-11-30", 100)], cobrosVencidos: 0, organizacion: "DNX" };
    expect(textoAvisoPagos(base, VIERNES)).toBeNull();
    const t = textoAvisoPagos(base, LUNES)!;
    expect(t.asunto).toBe("Pagos atrasados · DNX");
    expect(t.lineas[0]).toMatch(/^Ya vencido, sin pagar \(\$\s?100\):$/);
  });

  it("arma los bloques y el asunto de hoy", () => {
    const t = textoAvisoPagos(
      { hoy: [pago("a", VIERNES, 95000)], proximos: [pago("b", "2026-12-06", 1000, null)], atrasados: [], cobrosVencidos: 180000, organizacion: "DNX" },
      VIERNES,
    )!;
    expect(t.asunto).toBe("Hoy vence 1 pago · DNX");
    expect(t.lineas[1]).toMatch(/^• Álbum \(Lab\): \$\s?95\.000 · XV de Sofía$/);
    expect(t.lineas.some((l) => /^• Álbum: \$\s?1\.000 · XV de Sofía · 06\/12$/.test(l))).toBe(true);
    expect(t.lineas.some((l) => l.startsWith("Además, tus clientes deben"))).toBe(true);
  });

  it("corta las listas largas", () => {
    const muchos = Array.from({ length: 20 }, (_, i) => pago(`x${i}`, VIERNES, 1));
    const t = textoAvisoPagos({ hoy: muchos, proximos: [], atrasados: [], cobrosVencidos: 0, organizacion: "DNX" }, VIERNES)!;
    expect(t.asunto).toBe("Hoy vencen 20 pagos · DNX");
    expect(t.lineas).toContain("• y 5 más");
  });
});
