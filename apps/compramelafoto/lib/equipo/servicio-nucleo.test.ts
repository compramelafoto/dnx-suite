import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { crearServicioDeEquipo, type DbDeEquipo, type FilaDispositivo } from "./servicio-nucleo";
import { DURACION_VINCULO_DIAS, MAX_CELULARES } from "./reglas";

const MIN = 60 * 1000;
const DIA = 24 * 60 * MIN;
const T0 = new Date("2027-03-17T12:00:00Z");

/** Base falsa en memoria; `canjear` emula el updateMany condicional de la base real. */
function dbFalsa() {
  const filas: FilaDispositivo[] = [];
  let seq = 0;
  const db: DbDeEquipo = {
    async contarVigentes(fotografoId, ahora) {
      return filas.filter((f) => f.fotografoId === fotografoId && f.bajaAt === null && (f.tokenHash === null ? (f.codigoVenceAt?.getTime() ?? 0) > ahora.getTime() : (f.venceAt?.getTime() ?? 0) > ahora.getTime())).length;
    },
    async crear(d) {
      const fila: FilaDispositivo = { id: ++seq, fotografoId: d.fotografoId, nombre: d.nombre, codigoHash: d.codigoHash, codigoVenceAt: d.codigoVenceAt, tokenHash: null, vinculadoAt: null, venceAt: null, ultimoUsoAt: null, bajaAt: null, createdAt: T0 };
      filas.push(fila);
      return { id: fila.id };
    },
    async canjear(d) {
      let count = 0;
      for (const f of filas) {
        if (f.codigoHash === d.codigoHash && f.codigoVenceAt !== null && f.codigoVenceAt.getTime() > d.ahora.getTime() && f.tokenHash === null && f.bajaAt === null) {
          f.tokenHash = d.tokenHash;
          f.vinculadoAt = d.ahora;
          f.venceAt = d.venceAt;
          f.codigoHash = null;
          count++;
        }
      }
      return count;
    },
    async porTokenHash(h) {
      return filas.find((f) => f.tokenHash === h) ?? null;
    },
    async nombreDelFotografo(id) {
      return id === 7 ? "Foto Siete" : "Tu fotógrafo";
    },
    async tocarUso(id, ahora) {
      const f = filas.find((x) => x.id === id);
      if (f) f.ultimoUsoAt = ahora;
    },
    async listar(fotografoId) {
      return filas.filter((f) => f.fotografoId === fotografoId);
    },
    async porId(fotografoId, id) {
      return filas.find((f) => f.id === id && f.fotografoId === fotografoId) ?? null;
    },
    async darDeBaja(fotografoId, id, ahora) {
      let count = 0;
      for (const f of filas) if (f.id === id && f.fotografoId === fotografoId && f.bajaAt === null) { f.bajaAt = ahora; count++; }
      return count > 0;
    },
  };
  return { db, filas };
}

describe("servicio de vínculos del celular del equipo", () => {
  it("canjear dos veces: el segundo falla", async () => {
    const s = crearServicioDeEquipo(dbFalsa().db, () => T0);
    const c = await s.crearCodigo(7, "Celu Sabi");
    assert.equal(c.ok, true);
    if (!c.ok) return;
    const a = await s.canjearCodigo(c.codigo, T0);
    assert.equal(a.ok, true);
    const b = await s.canjearCodigo(c.codigo, T0);
    assert.deepEqual(b, { ok: false, error: "El código ya se usó o venció." });
  });

  it("canjear vencido (11 min) falla", async () => {
    const s = crearServicioDeEquipo(dbFalsa().db, () => T0);
    const c = await s.crearCodigo(7, "Celu");
    assert.ok(c.ok);
    if (!c.ok) return;
    const r = await s.canjearCodigo(c.codigo, new Date(T0.getTime() + 11 * MIN));
    assert.deepEqual(r, { ok: false, error: "El código ya se usó o venció." });
  });

  it("límite: con 10 vigentes falla; con 9 + 1 de baja anda", async () => {
    const { db } = dbFalsa();
    const s = crearServicioDeEquipo(db, () => T0);
    const ids: number[] = [];
    for (let i = 0; i < MAX_CELULARES; i++) {
      const c = await s.crearCodigo(7, `Celu ${i}`);
      assert.ok(c.ok);
      if (c.ok) ids.push(c.id);
    }
    const lleno = await s.crearCodigo(7, "Uno más");
    assert.deepEqual(lleno, { ok: false, error: "Ya tenés 10 celulares vinculados: dá de baja alguno." });
    assert.equal(await s.darDeBaja(7, ids[0]!), true);
    const ok = await s.crearCodigo(7, "Uno más");
    assert.equal(ok.ok, true);
    // otro fotógrafo no se ve afectado
    assert.equal((await s.crearCodigo(8, "Otro")).ok, true);
  });

  it("nombre inválido", async () => {
    const s = crearServicioDeEquipo(dbFalsa().db, () => T0);
    const r = await s.crearCodigo(7, "   ");
    assert.deepEqual(r, { ok: false, error: "Poné un nombre (hasta 40 letras)." });
    assert.deepEqual(await s.crearCodigo(7, "x".repeat(41)), { ok: false, error: "Poné un nombre (hasta 40 letras)." });
  });

  it("dispositivoDelToken: si tocarUso falla, igual devuelve el celular", async () => {
    const { db } = dbFalsa();
    const s = crearServicioDeEquipo(
      {
        ...db,
        async tocarUso() {
          throw new Error("base caída");
        },
      },
      () => T0,
    );
    const c = await s.crearCodigo(7, "Celu");
    assert.ok(c.ok);
    if (!c.ok) return;
    const r = await s.canjearCodigo(c.codigo, T0);
    assert.ok(r.ok);
    if (!r.ok) return;
    const original = console.warn;
    console.warn = () => {};
    try {
      const d = await s.dispositivoDelToken(r.token, new Date(T0.getTime() + 120 * MIN));
      assert.deepEqual(d, { id: c.id, fotografoId: 7, nombre: "Celu" });
    } finally {
      console.warn = original;
    }
  });

  it("token de baja: dispositivoDelToken devuelve null", async () => {
    const s = crearServicioDeEquipo(dbFalsa().db, () => T0);
    const c = await s.crearCodigo(7, "Celu");
    assert.ok(c.ok);
    if (!c.ok) return;
    const r = await s.canjearCodigo(c.codigo, T0);
    assert.ok(r.ok);
    if (!r.ok) return;
    assert.deepEqual(await s.dispositivoDelToken(r.token, T0), { id: c.id, fotografoId: 7, nombre: "Celu" });
    assert.equal(await s.darDeBaja(7, c.id), true);
    assert.equal(await s.dispositivoDelToken(r.token, T0), null);
  });

  it("dispositivoDelToken: formato inválido, undefined y vencido", async () => {
    const s = crearServicioDeEquipo(dbFalsa().db, () => T0);
    assert.equal(await s.dispositivoDelToken(undefined, T0), null);
    assert.equal(await s.dispositivoDelToken("corto", T0), null);
    const c = await s.crearCodigo(7, "Celu");
    assert.ok(c.ok);
    if (!c.ok) return;
    const r = await s.canjearCodigo(c.codigo, T0);
    assert.ok(r.ok);
    if (!r.ok) return;
    const tarde = new Date(T0.getTime() + (DURACION_VINCULO_DIAS + 1) * DIA);
    assert.equal(await s.dispositivoDelToken(r.token, tarde), null);
  });

  it("ultimoUsoAt se actualiza una vez por hora", async () => {
    const { db, filas } = dbFalsa();
    const s = crearServicioDeEquipo(db, () => T0);
    const c = await s.crearCodigo(7, "Celu");
    assert.ok(c.ok);
    if (!c.ok) return;
    const r = await s.canjearCodigo(c.codigo, T0);
    assert.ok(r.ok);
    if (!r.ok) return;
    await s.dispositivoDelToken(r.token, T0);
    assert.equal(filas[0]!.ultimoUsoAt?.getTime(), T0.getTime());
    await s.dispositivoDelToken(r.token, new Date(T0.getTime() + 30 * MIN));
    assert.equal(filas[0]!.ultimoUsoAt?.getTime(), T0.getTime());
    const dosHoras = new Date(T0.getTime() + 120 * MIN);
    await s.dispositivoDelToken(r.token, dosHoras);
    assert.equal(filas[0]!.ultimoUsoAt?.getTime(), dosHoras.getTime());
  });

  it("baja ajena devuelve false y no cambia nada", async () => {
    const { db, filas } = dbFalsa();
    const s = crearServicioDeEquipo(db, () => T0);
    const c = await s.crearCodigo(7, "Celu");
    assert.ok(c.ok);
    if (!c.ok) return;
    assert.equal(await s.darDeBaja(8, c.id), false);
    assert.equal(filas[0]!.bajaAt, null);
  });

  it("venceAt = vinculadoAt + 180 días exactos, y el fotógrafo sale con su nombre", async () => {
    const s = crearServicioDeEquipo(dbFalsa().db, () => T0);
    const c = await s.crearCodigo(7, "Celu");
    assert.ok(c.ok);
    if (!c.ok) return;
    assert.equal(c.venceAt.getTime(), T0.getTime() + 10 * MIN);
    const ahora = new Date(T0.getTime() + 3 * MIN);
    const r = await s.canjearCodigo(c.codigo, ahora);
    assert.ok(r.ok);
    if (!r.ok) return;
    assert.equal(r.dispositivo.venceAt.getTime(), ahora.getTime() + 180 * DIA);
    assert.equal(r.dispositivo.fotografo, "Foto Siete");
    assert.equal(r.dispositivo.nombre, "Celu");
  });

  it("celularesDe: estados; códigos vencidos sin usar no se listan; estadoDelCodigo", async () => {
    const { db } = dbFalsa();
    const s = crearServicioDeEquipo(db, () => T0);
    const esperando = await s.crearCodigo(7, "Esperando");
    const vinculado = await s.crearCodigo(7, "Vinculado");
    const baja = await s.crearCodigo(7, "Baja");
    const vencidoSinUsar = await s.crearCodigo(7, "Vencido sin usar");
    assert.ok(esperando.ok && vinculado.ok && baja.ok && vencidoSinUsar.ok);
    if (!(esperando.ok && vinculado.ok && baja.ok && vencidoSinUsar.ok)) return;
    await s.canjearCodigo(vinculado.codigo, T0);
    await s.canjearCodigo(baja.codigo, T0);
    await s.darDeBaja(7, baja.id);
    const ahora = new Date(T0.getTime() + 5 * MIN);
    let lista = await s.celularesDe(7, ahora);
    assert.deepEqual(lista.map((c) => [c.nombre, c.estado]), [["Esperando", "ESPERANDO"], ["Vinculado", "VINCULADO"], ["Baja", "BAJA"], ["Vencido sin usar", "ESPERANDO"]]);
    assert.equal(await s.estadoDelCodigo(7, esperando.id, ahora), "ESPERANDO");
    assert.equal(await s.estadoDelCodigo(7, vinculado.id, ahora), "VINCULADO");
    assert.equal(await s.estadoDelCodigo(8, vinculado.id, ahora), null);
    const tarde = new Date(T0.getTime() + 12 * MIN);
    lista = await s.celularesDe(7, tarde);
    assert.deepEqual(lista.map((c) => c.nombre), ["Vinculado", "Baja"]);
    assert.equal(await s.estadoDelCodigo(7, esperando.id, tarde), "VENCIDO");
    const muyTarde = new Date(T0.getTime() + 181 * DIA);
    assert.equal((await s.celularesDe(7, muyTarde)).find((c) => c.nombre === "Vinculado")?.estado, "VENCIDO");
    assert.equal(await s.estadoDelCodigo(7, vinculado.id, muyTarde), "VENCIDO");
  });
});
