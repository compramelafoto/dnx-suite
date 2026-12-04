import { describe, expect, it } from "vitest";
import { esFechaDeEntrega, proximoPaso, queCompro, resumenDelPedido, type CuotaResumen } from "./resumen";

const HOY = "2026-12-04";
const cuota = (position: number, dueDate: string, saldo: number, estado: CuotaResumen["estado"] = "PENDIENTE"): CuotaResumen => ({ position, dueDate, saldo, estado });
const enCurso = { abiertos: [{ etapa: "Grabado", suspendido: false }], cerrados: 0 };
const cerrados = { abiertos: [], cerrados: 2 };

describe("resumen de la ficha del pedido", () => {
  it("la fecha es de entrega en mostrador (etiqueta «Entrega» o sin etiqueta ni cotización)", () => {
    expect(esFechaDeEntrega({ eventLabel: "Entrega", presupuestoId: null })).toBe(true);
    expect(esFechaDeEntrega({ eventLabel: " entrega ", presupuestoId: "p1" })).toBe(true);
    expect(esFechaDeEntrega({ eventLabel: null, presupuestoId: null })).toBe(true);
    expect(esFechaDeEntrega({ eventLabel: null, presupuestoId: "p1" })).toBe(false);
    expect(esFechaDeEntrega({ eventLabel: "Boda de Ana", presupuestoId: null })).toBe(false);
  });

  it("qué compró, en una línea", () => {
    expect(queCompro([])).toBe("Sin ítems cargados");
    expect(queCompro([{ nombre: "Fotolibro 30x30", cantidad: 1 }])).toBe("Fotolibro 30x30");
    expect(queCompro([{ nombre: "Fotolibro", cantidad: 1 }, { nombre: "Copia 10x15", cantidad: 20 }])).toBe("Fotolibro y 20 × Copia 10x15");
    expect(queCompro([{ nombre: "A", cantidad: 1 }, { nombre: "B", cantidad: 1 }, { nombre: "C", cantidad: 1 }])).toBe("A y 2 más");
    expect(queCompro([{ nombre: "A", cantidad: 1 }, { nombre: "Extra", cantidad: 1, opcional: true }])).toBe("A");
  });

  it("primero lo vencido, aunque haya trabajos en producción", () => {
    const p = { estado: "EN_CURSO" as const, saldo: 194200, cuotas: [cuota(1, "2026-11-01", 0, "PAGADA"), cuota(2, "2026-11-28", 194200, "VENCIDA")] };
    expect(proximoPaso(p, enCurso, HOY)).toEqual({ texto: "Cobrar la cuota 2 de 2: venció el 28/11", accion: "cobrar", tono: "peligro" });
  });

  it("después los trabajos; después lo que falta cobrar", () => {
    const p = { estado: "EN_CURSO" as const, saldo: 1000, cuotas: [cuota(1, "2026-12-10", 1000)] };
    expect(proximoPaso(p, enCurso, HOY)).toEqual({ texto: "Trabajo en producción: Grabado", accion: "proyectos", tono: "trabajo" });
    expect(proximoPaso(p, cerrados, HOY)).toEqual({ texto: "Cobrar el pago: vence el 10/12", accion: "cobrar", tono: "alerta" });
    expect(proximoPaso({ ...p, cuotas: [cuota(1, HOY, 1000)] }, null, HOY).texto).toBe("Cobrar el pago: vence hoy");
  });

  it("todo cobrado y los trabajos cerrados: listo para cerrar", () => {
    const p = { estado: "EN_CURSO" as const, saldo: 0, cuotas: [cuota(1, "2026-11-01", 0, "PAGADA")] };
    expect(proximoPaso(p, cerrados, HOY)).toMatchObject({ accion: "completar", tono: "listo" });
    expect(proximoPaso(p, null, HOY)).toMatchObject({ accion: "completar" });
    expect(proximoPaso(p, { abiertos: [], cerrados: 0 }, HOY)).toMatchObject({ accion: "completar", texto: "Está todo cobrado. Si ya se entregó, se puede cerrar" });
    expect(proximoPaso({ ...p, estado: "COMPLETADO" }, cerrados, HOY)).toMatchObject({ accion: null, tono: "listo" });
    expect(proximoPaso({ ...p, estado: "CANCELADO" }, cerrados, HOY)).toMatchObject({ accion: null });
  });

  it("el resumen completo de un pedido de mostrador", () => {
    const r = resumenDelPedido(
      {
        estado: "EN_CURSO",
        eventDate: "2026-12-05",
        eventLabel: "Entrega",
        presupuestoId: null,
        items: [{ nombre: "Fotolibro", cantidad: 1 }],
        total: 388000,
        cobrado: 193800,
        saldo: 194200,
        vencido: 0,
        cuotas: [cuota(1, "2026-11-01", 0, "PAGADA"), cuota(2, "2026-12-20", 194200)],
      },
      cerrados,
      HOY,
    );
    expect(r).toMatchObject({ queCompro: "Fotolibro", etiquetaFecha: "Fecha de entrega", falta: 194200, cuando: { fecha: "Mañana", detalle: null } });
    expect(r.paso.accion).toBe("cobrar");
  });
});
