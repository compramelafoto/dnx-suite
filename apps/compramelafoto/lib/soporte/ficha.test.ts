import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ ticket: vi.fn(), notas: vi.fn(), acciones: vi.fn(), historia: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    supportTicket: { findUnique: (...a: unknown[]) => m.ticket(...a) },
    supportMessage: { findMany: (...a: unknown[]) => m.notas(...a) },
    botAction: { findMany: (...a: unknown[]) => m.acciones(...a) },
  },
}));
vi.mock("./caso-bot", () => ({ historiaDeCaso: (...a: unknown[]) => m.historia(...a) }));
import { cargarFicha } from "./ficha";

const now = new Date("2026-10-26T12:00:00Z");

type Fila = Record<string, unknown>;
/**
 * Evalúa un `where` como lo hace la base: comparar contra null no da ni verdadero ni falso (null),
 * y sólo pasan las filas que dan verdadero. Un mock que ignora el filtro no detecta notas perdidas.
 */
function cumple(where: Fila, fila: Fila): boolean | null {
  const y = (xs: (boolean | null)[]) => (xs.includes(false) ? false : xs.includes(null) ? null : true);
  const no = (x: boolean | null) => (x === null ? null : !x);
  const igual = (a: unknown, b: unknown) => (b === null ? a === null : a === null ? null : a === b);
  return y(
    Object.entries(where).map(([campo, v]) => {
      if (campo === "NOT") return no(cumple(v as Fila, fila));
      if (campo === "OR") {
        const rs = (v as Fila[]).map((w) => cumple(w, fila));
        return rs.includes(true) ? true : rs.includes(null) ? null : false;
      }
      if (v !== null && typeof v === "object") {
        if (Object.keys(v).join() !== "not") throw new Error(`Filtro no contemplado en la prueba: ${JSON.stringify(v)}`);
        return no(igual(fila[campo], (v as { not: unknown }).not));
      }
      return igual(fila[campo], v);
    }),
  );
}
beforeEach(() => {
  Object.values(m).forEach((f) => f.mockReset());
  m.ticket.mockResolvedValue({
    id: 60, status: "OPEN", reason: "PAYMENT_FAILED", description: "No puede pagar", requesterName: "Ana", requesterEmail: "ana@x.com", requesterRole: "CUSTOMER",
    createdAt: new Date("2026-10-25T17:00:00Z"), slaDesde: null,
    diagnostico: { estado: "LISTO", categoria: "SE_ACLARA_CON_DATOS", resumen: "r", hallazgos: "h", respuestaSugerida: "s", acciones: [{ herramienta: "reenviar_link_pack", input: {}, motivo: "m", tildada: true }], confianza: "ALTA", mailSinVerificar: true, error: null },
  });
  m.notas.mockResolvedValue([{ message: "Derivado por DNX Bot.\n\nUsuario: hola", authorName: "DNX Bot", createdAt: new Date(0) }]);
  m.acciones.mockResolvedValue([{ toolName: "reenviar_link_pack", status: "EXECUTED", resultMessage: "Listo", createdAt: new Date(1) }]);
  m.historia.mockResolvedValue({ ticket: { id: 60, estado: "OPEN" }, items: [{ rol: "usuario", texto: "hola", autor: null, fecha: "x" }] });
});

describe("cargarFicha", () => {
  it("junta el ticket, el reloj, el diagnóstico, la historia, las notas internas y lo aplicado", async () => {
    const f = await cargarFicha(60, now);
    expect(f).toMatchObject({
      ticket: { id: 60, requesterEmail: "ana@x.com" },
      reloj: { color: "amarillo" },
      diagnostico: { estado: "LISTO", mailSinVerificar: true, acciones: [{ herramienta: "reenviar_link_pack" }] },
      historia: [{ rol: "usuario", texto: "hola" }],
      notas: [{ texto: "Derivado por DNX Bot.\n\nUsuario: hola", autor: "DNX Bot" }],
      acciones: [{ toolName: "reenviar_link_pack", status: "EXECUTED" }],
    });
    expect(m.acciones.mock.calls[0]![0].where.summary).toEqual({ endsWith: "desde el ticket #60" });
  });
  it("trae las notas internas sin origen y deja afuera sólo la reserva de una respuesta en curso", async () => {
    const fila = (message: string, extra: Fila) => ({ ticketId: 60, isInternal: true, origen: null, authorName: "DNX Bot", createdAt: new Date(0), message, ...extra });
    const filas = [
      fila("nota del bot sin origen", {}),
      fila("nota con origen", { origen: "ADMIN" }),
      fila("(enviando respuesta…)", { origen: "SISTEMA" }),
      fila("mensaje público", { isInternal: false }),
      fila("nota de otro reclamo", { ticketId: 61 }),
    ];
    m.notas.mockImplementation(async ({ where }: { where: Fila }) => filas.filter((f) => cumple(where, f) === true));
    const f = await cargarFicha(60, now);
    expect(f?.notas.map((n) => n.texto)).toEqual(["nota del bot sin origen", "nota con origen"]);
  });
  it("inexistente → null", async () => {
    m.ticket.mockResolvedValue(null);
    expect(await cargarFicha(1, now)).toBeNull();
  });
});
