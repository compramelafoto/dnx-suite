import { describe, expect, it } from "vitest";
import { pesosPedido } from "./pantalla";
import { paraCuando, queFalta, type TrabajosDelPedido } from "./que-falta";

/** El formato de pesos usa espacio duro: las pruebas lo arman igual. */
const falta = (n: number) => `Falta cobrar ${pesosPedido(n)}`;

const sinTrabajos: TrabajosDelPedido = { abiertos: [], cerrados: 0 };
const base = { estado: "EN_CURSO" as const, aCobrar: 0, vencido: 0 };

describe("queFalta", () => {
  it("cancelado", () => {
    expect(queFalta({ ...base, estado: "CANCELADO", aCobrar: 500 }, sinTrabajos)).toEqual({ texto: "Cancelado", tono: "neutro", detalle: null });
  });

  it("con un trabajo en producción dice la etapa y, si hay saldo, lo que falta cobrar", () => {
    const t: TrabajosDelPedido = { abiertos: [{ etapa: "Capturar video", suspendido: false }], cerrados: 0 };
    expect(queFalta({ ...base, aCobrar: 21250 }, t)).toEqual({ texto: "En producción: Capturar video", tono: "trabajo", detalle: falta(21250) });
    expect(queFalta(base, t)).toEqual({ texto: "En producción: Capturar video", tono: "trabajo", detalle: null });
  });

  it("con varios trabajos abiertos los cuenta; sin etapa dice sólo «En producción»", () => {
    const t: TrabajosDelPedido = { abiertos: [{ etapa: "A", suspendido: false }, { etapa: "B", suspendido: false }], cerrados: 1 };
    expect(queFalta(base, t).texto).toBe("2 trabajos en producción");
    expect(queFalta(base, { abiertos: [{ etapa: null, suspendido: false }], cerrados: 0 }).texto).toBe("En producción");
  });

  it("si todos los abiertos están suspendidos, «Suspendido»", () => {
    const t: TrabajosDelPedido = { abiertos: [{ etapa: "A", suspendido: true }], cerrados: 0 };
    expect(queFalta(base, t)).toMatchObject({ texto: "Suspendido", tono: "alerta" });
  });

  it("sin producción y con saldo: falta cobrar (en rojo si hay cuotas vencidas)", () => {
    expect(queFalta({ ...base, aCobrar: 45000 }, sinTrabajos)).toEqual({ texto: falta(45000), tono: "alerta", detalle: null });
    expect(queFalta({ ...base, aCobrar: 45000, vencido: 45000 }, sinTrabajos).tono).toBe("peligro");
  });

  it("abierto, cobrado y con todos los trabajos cerrados: listo para cerrar", () => {
    expect(queFalta(base, { abiertos: [], cerrados: 2 })).toEqual({ texto: "Listo para cerrar", tono: "listo", detalle: null });
  });

  it("abierto, cobrado y sin trabajos", () => {
    expect(queFalta(base, sinTrabajos)).toMatchObject({ texto: "Sin trabajos cargados", tono: "neutro" });
    expect(queFalta({ ...base, estado: "CONFIRMADO" }, sinTrabajos).texto).toBe("Sin trabajos cargados");
  });

  it("completado: terminado, o falta cobrar si quedó saldo", () => {
    expect(queFalta({ ...base, estado: "COMPLETADO" }, sinTrabajos)).toMatchObject({ texto: "Terminado", tono: "listo" });
    expect(queFalta({ ...base, estado: "COMPLETADO", aCobrar: 1000 }, sinTrabajos).texto).toBe(falta(1000));
  });

  it("sin datos de proyectos (no los puede ver) usa sólo el dinero", () => {
    expect(queFalta(base, null)).toMatchObject({ texto: "Cobrado", tono: "listo" });
    expect(queFalta({ ...base, aCobrar: 300 }, null).texto).toBe(falta(300));
  });
});

describe("paraCuando", () => {
  const hoy = "2026-12-04";
  it("sin fecha", () => {
    expect(paraCuando(null, null, "EN_CURSO", hoy)).toEqual({ fecha: "Sin fecha", detalle: null, tono: "neutro" });
    expect(paraCuando(null, "Pedido por WhatsApp", "EN_CURSO", hoy).detalle).toBe("Pedido por WhatsApp");
  });
  it("hoy y mañana", () => {
    expect(paraCuando("2026-12-04", "Entrega", "EN_CURSO", hoy)).toEqual({ fecha: "Hoy", detalle: "Entrega", tono: "hoy" });
    expect(paraCuando("2026-12-05", null, "EN_CURSO", hoy)).toEqual({ fecha: "Mañana", detalle: null, tono: "neutro" });
  });
  it("atrasado sólo si el pedido sigue abierto", () => {
    expect(paraCuando("2026-12-03", "Entrega", "EN_CURSO", hoy)).toEqual({ fecha: "03/12/2026", detalle: "Entrega · atrasado", tono: "atrasado" });
    expect(paraCuando("2026-12-03", "Entrega", "CONFIRMADO", hoy).tono).toBe("atrasado");
    expect(paraCuando("2026-12-03", "Entrega", "COMPLETADO", hoy)).toEqual({ fecha: "03/12/2026", detalle: "Entrega", tono: "neutro" });
    expect(paraCuando("2026-12-03", null, "CANCELADO", hoy).tono).toBe("neutro");
  });
  it("una fecha futura va en dd/mm/aaaa", () => {
    expect(paraCuando("2026-12-20", "Boda", "EN_CURSO", hoy)).toEqual({ fecha: "20/12/2026", detalle: "Boda", tono: "neutro" });
  });
  it("atrasado sin etiqueta", () => {
    expect(paraCuando("2026-11-30", null, "EN_CURSO", hoy).detalle).toBe("Atrasado");
  });
});
