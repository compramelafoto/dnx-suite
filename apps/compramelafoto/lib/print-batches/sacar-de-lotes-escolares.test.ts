import assert from "node:assert/strict";
import { test } from "node:test";
import { sacarDeLotesEscolares } from "./sacar-de-lotes-escolares";

type Fila = { id: number; batchId: number; designProjectId?: number; schoolCopiesJobId?: number; quitadoAt: Date | null };
type Lote = { id: number; tipo: string; estado: string; pagadoAlLabAt: Date | null; cerradoAt?: Date };
const AHORA = new Date("2026-12-22T20:00:00Z");

/** Base de mentira: entiende sólo las consultas de `sacarDeLotesEscolares`. */
function base(lotes: Lote[], filas: Fila[], trabajos: Array<{ id: number; orderId: number }> = []) {
  const tx = {
    schoolCopiesPrintJob: {
      findMany: async ({ where }: any) => trabajos.filter((t) => where.orderId.in.includes(t.orderId)),
    },
    printBatchEntry: {
      findMany: async ({ where }: any) =>
        filas.filter((f) => {
          const l = lotes.find((x) => x.id === f.batchId)!;
          return (
            f.quitadoAt === where.quitadoAt &&
            l.tipo === where.batch.tipo &&
            !where.batch.estado.notIn.includes(l.estado) &&
            (where.OR[0].designProjectId.in.includes(f.designProjectId) ||
              where.OR[1].schoolCopiesJobId.in.includes(f.schoolCopiesJobId))
          );
        }),
      updateMany: async ({ where, data }: any) => {
        for (const f of filas) if (where.id.in.includes(f.id)) Object.assign(f, data);
      },
    },
    printBatch: {
      updateMany: async ({ where, data }: any) => {
        for (const l of lotes) {
          const vivos = filas.some((f) => f.batchId === l.id && f.quitadoAt == null);
          const pago = where.pagadoAlLabAt === null ? l.pagadoAlLabAt == null : l.pagadoAlLabAt != null;
          if (where.id.in.includes(l.id) && !where.estado.notIn.includes(l.estado) && !vivos && pago) Object.assign(l, data);
        }
      },
    },
  };
  return tx as unknown as Parameters<typeof sacarDeLotesEscolares>[0];
}
const lote = (id: number, extra: Partial<Lote> = {}): Lote => ({ id, tipo: "ESCOLAR", estado: "ENVIADO", pagadoAlLabAt: null, ...extra });

test("al sacar todas las copias, el lote queda anulado", async () => {
  const lotes = [lote(1)];
  const filas: Fila[] = [
    { id: 1, batchId: 1, schoolCopiesJobId: 10, quitadoAt: null },
    { id: 2, batchId: 1, schoolCopiesJobId: 11, quitadoAt: null },
  ];
  const tx = base(lotes, filas, [{ id: 10, orderId: 100 }, { id: 11, orderId: 101 }]);
  await sacarDeLotesEscolares(tx, { disenos: [], ordenes: [100, 101] }, AHORA);
  assert.ok(filas.every((f) => f.quitadoAt === AHORA));
  assert.equal(lotes[0].estado, "ANULADO");
});

test("si quedan trabajos, el lote sigue y sólo salen los elegidos", async () => {
  const lotes = [lote(1)];
  const filas: Fila[] = [
    { id: 1, batchId: 1, designProjectId: 7, quitadoAt: null },
    { id: 2, batchId: 1, designProjectId: 8, quitadoAt: null },
  ];
  await sacarDeLotesEscolares(base(lotes, filas), { disenos: [7], ordenes: [] }, AHORA);
  assert.deepEqual(filas.map((f) => f.quitadoAt), [AHORA, null]);
  assert.equal(lotes[0].estado, "ENVIADO");
});

test("un lote vacío que ya se pagó se cierra, no se anula", async () => {
  const lotes = [lote(1, { pagadoAlLabAt: new Date("2026-12-01T00:00:00Z") })];
  const filas: Fila[] = [{ id: 1, batchId: 1, designProjectId: 7, quitadoAt: null }];
  await sacarDeLotesEscolares(base(lotes, filas), { disenos: [7], ordenes: [] }, AHORA);
  assert.equal(lotes[0].estado, "CERRADO");
  assert.equal(lotes[0].cerradoAt, AHORA);
});

test("no toca otros lotes, ni los cerrados, ni los comunes", async () => {
  const lotes = [lote(1, { estado: "CERRADO" }), lote(2, { tipo: "COMUNES" }), lote(3)];
  const filas: Fila[] = [
    { id: 1, batchId: 1, designProjectId: 7, quitadoAt: null },
    { id: 2, batchId: 2, designProjectId: 7, quitadoAt: null },
    { id: 3, batchId: 3, designProjectId: 9, quitadoAt: null },
  ];
  await sacarDeLotesEscolares(base(lotes, filas), { disenos: [7], ordenes: [] }, AHORA);
  assert.ok(filas.every((f) => f.quitadoAt === null));
  assert.deepEqual(lotes.map((l) => l.estado), ["CERRADO", "ENVIADO", "ENVIADO"]);
});
