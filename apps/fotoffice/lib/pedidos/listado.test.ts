import { describe, expect, it, vi } from "vitest";

vi.mock("@repo/db", () => ({ prisma: {} }));

import { resolverPeriodo } from "@/lib/listado/periodos";
import type { ConsultaResuelta } from "@/lib/listado/tipos";
import { listadoPedidos, rangoDeDias, wherePedidos } from "./listado";

const base = { q: "", filtros: {}, periodos: {}, etiquetasRelacion: {}, orden: { campo: "alta", desc: true }, pagina: 1, filas: 25, ver: null } as ConsultaResuelta;

describe("lista de Pedidos: filtros nuevos", () => {
  it("«Sin terminar» es confirmado o en curso; «Terminados», completado o cancelado", () => {
    expect(wherePedidos("w1", { ...base, filtros: { pendiente: "si" } }, null)).toEqual({ workspaceId: "w1", AND: [{ status: { in: ["CONFIRMADO", "EN_CURSO"] } }] });
    expect(wherePedidos("w1", { ...base, filtros: { pendiente: "no" } }, null)).toEqual({ workspaceId: "w1", AND: [{ status: { in: ["COMPLETADO", "CANCELADO"] } }] });
  });

  it("«Para cuándo» compara la fecha (DATE) por día de calendario: el lunes entra entero", () => {
    // Jueves 04/12/2026: «esta semana» va del lunes 30/11 al domingo 06/12.
    const semana = resolverPeriodo("esta-semana", "2026-12-04")!;
    expect(rangoDeDias(semana)).toEqual({ gte: new Date("2026-11-30T00:00:00.000Z"), lte: new Date("2026-12-06T00:00:00.000Z") });
    expect(wherePedidos("w1", { ...base, filtros: { fecha: "esta-semana" }, periodos: { fecha: semana } }, null)).toEqual({
      workspaceId: "w1",
      AND: [{ eventDate: { gte: new Date("2026-11-30T00:00:00.000Z"), lte: new Date("2026-12-06T00:00:00.000Z") } }],
    });
  });

  it("los filtros nuevos están declarados en la lista", () => {
    expect(listadoPedidos.filtros.map((f) => f.clave)).toEqual(["estado", "saldo", "vencidas", "fecha", "pendiente"]);
  });

  it("las columnas: «Para cuándo» y «Qué falta» a la vista; estado, cobrado y vencimiento secundarias", () => {
    expect(listadoPedidos.columnas.map((c) => [c.titulo, Boolean(c.secundaria)])).toEqual([
      ["N°", false],
      ["Contacto", false],
      ["Para cuándo", false],
      ["Qué falta", false],
      ["Estado", true],
      ["Total", false],
      ["Cobrado", true],
      ["Saldo", false],
      ["Próximo vencimiento", true],
    ]);
  });
});
