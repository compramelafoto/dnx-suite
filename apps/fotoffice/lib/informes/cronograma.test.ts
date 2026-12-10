import { describe, expect, it } from "vitest";
import { armarCronograma, lunesDe, pagosParaAvisar, tituloDeSemana, type CobroPendiente, type PagoPendiente } from "./cronograma";

const HOY = "2026-12-04"; // viernes

const cobro = (clave: string, fecha: string, importe: number): CobroPendiente => ({
  clave, pedidoId: `p-${clave}`, numero: "2026-0001", cliente: "Laura", evento: "XV", cuota: "Cuota 2 de 3", fecha, importe,
});
const pago = (clave: string, fecha: string | null, importe: number): PagoPendiente => ({
  clave, pedidoId: null, numero: null, concepto: "Álbum", proveedor: "Lab", evento: null, fecha, importe,
});

describe("cronograma", () => {
  it("lunes de la semana y títulos", () => {
    expect(lunesDe(HOY)).toBe("2026-11-30");
    expect(lunesDe("2026-11-30")).toBe("2026-11-30");
    expect(lunesDe("2026-12-06")).toBe("2026-11-30");
    expect(tituloDeSemana("2026-11-30", "2026-12-06", 0)).toBe("Esta semana (hasta el 06/12)");
    expect(tituloDeSemana("2026-12-07", "2026-12-13", 1)).toBe("Semana que viene (07/12 al 13/12)");
    expect(tituloDeSemana("2026-12-14", "2026-12-20", 2)).toBe("Del 14/12 al 20/12");
  });

  it("agrupa atrasado, semanas y sin fecha, con totales y neto", () => {
    const c = armarCronograma(
      {
        cobros: [cobro("a", "2026-11-28", 180000), cobro("b", "2026-12-04", 100000), cobro("c", "2026-12-10", 50000), cobro("lejos", "2027-03-01", 1)],
        pagos: [pago("x", "2026-12-01", 20000), pago("y", "2026-12-06", 30000), pago("z", null, 5000), pago("cero", "2026-12-05", 0)],
      },
      HOY,
    );
    expect(c.hasta).toBe("2027-01-24");
    expect(c.grupos.map((g) => [g.clave, g.entra, g.sale, g.neto])).toEqual([
      ["atrasado", 180000, 20000, 160000],
      ["semana-0", 100000, 30000, 70000],
      ["semana-1", 50000, 0, 50000],
      ["sin-fecha", 0, 5000, -5000],
    ]);
    expect(c.totalEntra).toBe(330000);
    expect(c.totalSale).toBe(55000);
  });

  it("con desde, lo atrasado más viejo queda afuera y se cuenta", () => {
    const c = armarCronograma({ cobros: [cobro("viejo", "2024-01-01", 10), cobro("a", "2026-11-28", 5)], pagos: [pago("v", "2023-05-05", 3), pago("s", null, 1)] }, HOY, { desde: "2025-12-04" });
    expect(c.anteriores).toBe(2);
    expect(c.grupos.find((g) => g.clave === "atrasado")!.cobros.map((x) => x.clave)).toEqual(["a"]);
    expect(c.grupos.find((g) => g.clave === "sin-fecha")!.pagos.map((x) => x.clave)).toEqual(["s"]);
  });

  it("esta semana sale aunque esté vacía; las demás vacías no", () => {
    const c = armarCronograma({ cobros: [], pagos: [] }, HOY);
    expect(c.grupos.map((g) => g.clave)).toEqual(["semana-0"]);
  });

  it("pagos para avisar: atrasados, hoy y próximos 3 días", () => {
    const p = pagosParaAvisar([pago("a", "2026-12-01", 1), pago("b", HOY, 2), pago("c", "2026-12-07", 3), pago("d", "2026-12-08", 4), pago("e", null, 5)], HOY);
    expect(p.atrasados.map((x) => x.clave)).toEqual(["a"]);
    expect(p.hoy.map((x) => x.clave)).toEqual(["b"]);
    expect(p.proximos.map((x) => x.clave)).toEqual(["c"]);
  });
});
