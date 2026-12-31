import assert from "node:assert/strict";
import { test } from "node:test";
import { tomarParaElLote, YaEnOtroLoteError } from "./tomar-para-el-lote";

type Diseno = { id: number; photographerUserId: number; sentToPrintAt: Date | null; printBatchName?: string | null };
type Trabajo = { id: number; orderId: number; photographerUserId: number; sentToPrintAt: Date | null; printBatchName?: string | null };

/** Base de mentira: entiende sólo las consultas de `tomarParaElLote`. */
function base(disenos: Diseno[], trabajos: Trabajo[] = []) {
  const actualizar = (filas: any[], campo: string) => async ({ where, data }: any) => {
    const elegidas = filas.filter(
      (f) =>
        where[campo].in.includes(f[campo]) &&
        (!("sentToPrintAt" in where) || f.sentToPrintAt === where.sentToPrintAt) &&
        (where.photographerUserId === undefined || f.photographerUserId === where.photographerUserId),
    );
    elegidas.forEach((f) => Object.assign(f, data));
    return { count: elegidas.length };
  };
  const crear = (data: any) => {
    const fila = { id: 900 + trabajos.length, sentToPrintAt: null, ...data };
    trabajos.push(fila);
    return fila;
  };
  const tx = {
    designProject: { updateMany: actualizar(disenos, "id") },
    schoolCopiesPrintJob: {
      updateMany: actualizar(trabajos, "orderId"),
      findMany: async ({ where }: any) => trabajos.filter((t) => where.orderId.in.includes(t.orderId)),
      createMany: async ({ data }: any) => {
        for (const d of data) if (!trabajos.some((t) => t.orderId === d.orderId)) crear(d);
      },
      upsert: async ({ where, create, update }: any) => {
        const ya = trabajos.find((t) => t.orderId === where.orderId);
        return ya ? Object.assign(ya, update) : crear(create);
      },
    },
  };
  return tx as unknown as Parameters<typeof tomarParaElLote>[0];
}
const lote = (n: number) => ({ photographerId: 1, nombre: `Lote ${n}`, ahora: new Date(`2026-12-30T1${n}:00:00Z`) });
const diseno = (id: number): Diseno => ({ id, photographerUserId: 1, sentToPrintAt: null });

test("toma los libritos y las copias, y devuelve el trabajo de cada pedido de copias", async () => {
  const disenos = [diseno(1), diseno(2)];
  const trabajos: Trabajo[] = [];
  const r = await tomarParaElLote(base(disenos, trabajos), { disenos: [1, 2], ordenes: [50, 51] }, lote(1));
  assert.ok(disenos.every((d) => d.printBatchName === "Lote 1"));
  assert.ok(trabajos.every((t) => t.printBatchName === "Lote 1" && t.photographerUserId === 1));
  assert.deepEqual([...r.keys()], [50, 51]);
  assert.equal(r.get(50), trabajos.find((t) => t.orderId === 50)!.id);
});

test("un librito que ya se llevó otro envío frena el segundo", async () => {
  const disenos = [diseno(1), diseno(2)];
  const tx = base(disenos);
  await tomarParaElLote(tx, { disenos: [1], ordenes: [] }, lote(1));
  await assert.rejects(tomarParaElLote(tx, { disenos: [1, 2], ordenes: [] }, lote(2)), YaEnOtroLoteError);
  assert.equal(disenos[0].printBatchName, "Lote 1");
});

test("un pedido de sólo copias que ya se llevó otro envío frena el segundo, sin pisar el primero", async () => {
  const trabajos: Trabajo[] = [];
  const tx = base([], trabajos);
  await tomarParaElLote(tx, { disenos: [], ordenes: [50] }, lote(1));
  await assert.rejects(tomarParaElLote(tx, { disenos: [], ordenes: [50] }, lote(2)), YaEnOtroLoteError);
  assert.equal(trabajos[0].printBatchName, "Lote 1");
});

test("lo que volvió a «Para imprimir» se puede mandar de nuevo", async () => {
  const trabajos: Trabajo[] = [{ id: 7, orderId: 50, photographerUserId: 1, sentToPrintAt: null, printBatchName: null }];
  const r = await tomarParaElLote(base([diseno(1)], trabajos), { disenos: [1], ordenes: [50] }, lote(2));
  assert.equal(r.get(50), 7);
  assert.equal(trabajos[0].printBatchName, "Lote 2");
});

test("un número repetido en la lista no se confunde con un envío doble", async () => {
  await tomarParaElLote(base([diseno(1)]), { disenos: [1, 1], ordenes: [50, 50] }, lote(1));
});
