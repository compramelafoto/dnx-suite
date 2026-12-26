import { describe, expect, it } from "vitest";
import { agrupar, cuotaAtrasada, resumenDeFicha, textoCuota, type ItemMiDia } from "./vista";

const HOY = "2026-12-22";

const item = (id: string, vence: string, titulo = id): ItemMiDia => ({
  tipo: "TAREA", id, titulo, detalle: null, vence, enlace: null, obligatoria: false, puedeNoAplica: true,
});

describe("agrupar", () => {
  it("separa atrasadas, hoy y semana, y deja afuera lo que vence después de hoy + 7", () => {
    const g = agrupar([item("d30", "2026-12-30"), item("d29", "2026-12-29"), item("d22", "2026-12-22"), item("d21", "2026-12-21")], HOY);
    expect(g.atrasadas.map((i) => i.id)).toEqual(["d21"]);
    expect(g.hoy.map((i) => i.id)).toEqual(["d22"]);
    expect(g.semana.map((i) => i.id)).toEqual(["d29"]);
  });

  it("ordena cada grupo por vencimiento y después por título", () => {
    const g = agrupar(
      [item("c", "2026-12-20", "Zeta"), item("b", "2026-12-20", "Árbol"), item("a", "2026-12-19", "Zeta"), item("e", "2026-12-24", "A"), item("d", "2026-12-23", "B")],
      HOY,
    );
    expect(g.atrasadas.map((i) => i.id)).toEqual(["a", "b", "c"]);
    expect(g.semana.map((i) => i.id)).toEqual(["d", "e"]);
  });

  it("una cuota pasa a atrasadas recién al tercer día de vencida; una tarea, al día siguiente", () => {
    const cuota = (id: string, vence: string): ItemMiDia => ({ ...item(id, vence), tipo: "CUOTA" });
    const g = agrupar([cuota("c0", "2026-12-22"), cuota("c1", "2026-12-21"), cuota("c2", "2026-12-20"), cuota("c3", "2026-12-19"), item("t1", "2026-12-21")], HOY);
    expect(g.atrasadas.map((i) => i.id)).toEqual(["c3", "t1"]);
    expect(g.hoy.map((i) => i.id)).toEqual(["c2", "c1", "c0"]);
  });

  it("cuotaAtrasada: desde el tercer día argentino después del vencimiento", () => {
    expect([cuotaAtrasada("2026-12-22", HOY), cuotaAtrasada("2026-12-20", HOY), cuotaAtrasada("2026-12-19", HOY)]).toEqual([false, false, true]);
    // Cruza el fin de mes.
    expect(cuotaAtrasada("2026-11-29", "2026-12-01")).toBe(false);
    expect(cuotaAtrasada("2026-11-28", "2026-12-01")).toBe(true);
  });

  it("no cambia la lista que recibe", () => {
    const items = [item("b", "2026-12-21"), item("a", "2026-12-20")];
    agrupar(items, HOY);
    expect(items.map((i) => i.id)).toEqual(["b", "a"]);
  });
});

describe("textoCuota", () => {
  const cuota = (vence: string, saldo = 250_000) => textoCuota({ numero: 2, total: 3, cliente: "Martina", saldo, vence, hoy: HOY });

  it("vence hoy", () => {
    expect(cuota("2026-12-22")).toBe("Cuota 2 de 3 de Martina, $250.000, vence hoy");
  });
  it("venció ayer", () => {
    expect(cuota("2026-12-21")).toBe("Cuota 2 de 3 de Martina, $250.000, venció ayer");
  });
  it("venció", () => {
    expect(cuota("2026-12-20")).toBe("Cuota 2 de 3 de Martina, $250.000, venció el 20/12");
    expect(cuota("2026-12-18")).toBe("Cuota 2 de 3 de Martina, $250.000, venció el 18/12");
  });
  it("vence más adelante", () => {
    expect(cuota("2026-12-30")).toBe("Cuota 2 de 3 de Martina, $250.000, vence el 30/12");
  });
  it("escribe el dinero con punto de miles y sin decimales", () => {
    expect(cuota("2026-12-22", 1500)).toContain("$1.500,");
    expect(cuota("2026-12-22", 1_083_333.33)).toContain("$1.083.333,");
  });
});

describe("resumenDeFicha", () => {
  const ficha = {
    sujeto: "Proyecto", titulo: "XV de Uma", numero: "2026-0115", href: "/proyectos/p1", cliente: "Ileana Eberhardt", telefono: null,
    whatsapp: null, email: null, tipoEvento: null, evento: "2027-03-14", lugar: null, entrega: null, pedido: null, etapa: null,
    responsable: null, nota: null,
  };
  it("cliente y fecha del evento", () => {
    expect(resumenDeFicha(ficha)).toBe("Ileana Eberhardt · Evento 14/03/2027");
  });
  it("sin fecha, sólo el cliente; sin ficha, nada", () => {
    expect(resumenDeFicha({ ...ficha, evento: null })).toBe("Ileana Eberhardt");
    expect(resumenDeFicha(null)).toBeNull();
  });
  it("una consulta cuyo nombre es el del cliente no lo repite", () => {
    expect(resumenDeFicha({ ...ficha, titulo: "Ileana Eberhardt", evento: null })).toBeNull();
  });
});
