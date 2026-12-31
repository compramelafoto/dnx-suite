import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { contextoDelSobreCon, userIdParaElHistorial, vistaDelSobreCon, type DepsDeVista, type SesionDelQr } from "./vista-nucleo";
import type { PedidoDelSobre, ResultadoDelCodigo } from "./resolver";
import type { Paso, TipoDePedido } from "./reglas";

function pedido(tipo: TipoDePedido, paso: Paso, extra: Partial<PedidoDelSobre> = {}): PedidoDelSobre {
  const escolar = tipo !== "COMUN";
  return {
    tipo,
    codigo: "abc",
    reglas: {
      tipo,
      paso,
      pasoEscolar: escolar ? (paso === "PARA_ENTREGAR" ? "PARA_ENTREGAR" : "PARA_IMPRIMIR") : null,
      retiraCliente: false,
      statusComun: escolar ? null : "READY_TO_PICKUP",
    },
    textoDelEstado: "Listo para entregar",
    fotografo: "Ana Gómez",
    duenoId: 10,
    albumId: 3,
    album: "Egresados",
    schoolId: escolar ? 5 : null,
    escuela: escolar ? "Escuela Mitre" : null,
    curso: escolar ? "5° B" : null,
    alumno: escolar ? "Lucía Fernández" : null,
    cliente: "Juan Pérez",
    comprador: { userId: 20, email: "juan@x.com" },
    pedido: 77,
    contenido: "2× 13x18",
    fotos: [{ photoId: 1, tipos: ["13x18 ×2"] }],
    disenos: [100],
    dondeRetirar: null,
    orderConDigitales: null,
    interno: {
      printOrderId: tipo === "COMUN" ? 7 : null,
      itemTiendaId: tipo === "ESCOLAR_TIENDA" ? 8 : null,
      orderCanjeId: tipo === "ESCOLAR_CANJE" ? 9 : null,
      batchId: 1,
      labId: null,
      tokenHash: null,
    },
    ...extra,
  };
}

function sesion(parcial: Partial<SesionDelQr> = {}): SesionDelQr {
  return { id: 99, role: "USER", email: "otro@x.com", emailVerifiedAt: new Date(), labId: undefined, ...parcial };
}

function deps(p: ResultadoDelCodigo, s: SesionDelQr | null, parcial: Partial<DepsDeVista> = {}) {
  const registros: Array<{ userId: number; mover: boolean }> = [];
  const d: DepsDeVista = {
    resolver: async () => p,
    sesion: async () => s,
    escuelasOrganizadas: async () => [5],
    cookieDelLoteValida: () => false,
    registrarEnEscuela: async (_p, userId, mover) => {
      registros.push({ userId, mover });
      return { registrado: true };
    },
    enEscuelaDe: async () => ({ nombre: "María José Gómez", at: new Date("2026-12-01T15:00:00Z") }),
    descargasDe: async () => ({ url: "/descargas/tok" }),
    equipoDeLaCookie: async () => null,
    ...parcial,
  };
  return { d, registros };
}

describe("vistaDelSobreCon", () => {
  it("código desconocido -> INVALIDO; sin secreto -> SIN_SECRETO", async () => {
    assert.equal(await vistaDelSobreCon(deps(null, null).d, "x", { abrir: true }), "INVALIDO");
    assert.equal(await vistaDelSobreCon(deps({ sinSecreto: true }, null).d, "x", { abrir: true }), "SIN_SECRETO");
  });

  it("sin sesión: sólo estado, fotógrafo y nombre abreviado; detalle null; nada se marca", async () => {
    const { d, registros } = deps(pedido("ESCOLAR_TIENDA", "PARA_ENTREGAR"), null);
    const v = await vistaDelSobreCon(d, "abc", { abrir: true });
    assert.notEqual(v, "INVALIDO");
    if (typeof v === "string") return;
    assert.equal(v.actor, "ANONIMO");
    assert.deepEqual(v.acciones, []);
    assert.equal(v.detalle, null);
    assert.equal(v.nombre, "Lucía F.");
    assert.equal(v.fotografo, "Ana Gómez");
    assert.equal(registros.length, 0);
    const json = JSON.stringify(v);
    assert.ok(!json.includes("Egresados") && !json.includes("5° B") && !json.includes("Escuela Mitre") && !json.includes("77"));
  });

  it("cliente: ve todo menos diseños; nunca correo, teléfono ni total", async () => {
    const p = pedido("COMUN", "PARA_ENTREGAR", { disenos: [] });
    const { d } = deps(p, sesion({ id: 20 }));
    const v = await vistaDelSobreCon(d, "abc", { abrir: true });
    assert.ok(typeof v !== "string");
    if (typeof v === "string") return;
    assert.equal(v.actor, "CLIENTE");
    assert.deepEqual(v.acciones, ["RECIBIDO"]);
    assert.equal(v.detalle?.cliente, "Juan Pérez");
    assert.deepEqual(v.detalle?.disenos, []);
    const json = JSON.stringify(v);
    assert.ok(!json.includes("juan@x.com") && !/total|phone|telefono|email|comprador/i.test(json));
  });

  it("fotógrafo ve los diseños", async () => {
    const { d } = deps(pedido("ESCOLAR_CANJE", "PARA_ENTREGAR"), sesion({ id: 10 }));
    const v = await vistaDelSobreCon(d, "abc", { abrir: false });
    assert.ok(typeof v !== "string");
    if (typeof v === "string") return;
    assert.equal(v.actor, "FOTOGRAFO");
    assert.deepEqual(v.detalle?.disenos, [100]);
  });

  it("escuela con sesión: abrir registra y mueve; enEscuela va abreviado", async () => {
    const { d, registros } = deps(pedido("ESCOLAR_TIENDA", "PARA_IMPRIMIR"), sesion());
    const v = await vistaDelSobreCon(d, "abc", { abrir: true });
    assert.ok(typeof v !== "string");
    if (typeof v === "string") return;
    assert.equal(v.actor, "ESCUELA");
    assert.deepEqual(registros, [{ userId: 99, mover: true }]);
    assert.equal(v.detalle?.enEscuela?.nombre, "María G.");
    assert.equal(v.detalle?.enEscuela?.at, "2026-12-01T15:00:00.000Z");
    assert.deepEqual(v.detalle?.disenos, []);
  });

  it("escuela con abrir=false no registra; con correo sin verificar sigue siendo escuela", async () => {
    const a = deps(pedido("ESCOLAR_TIENDA", "PARA_IMPRIMIR"), sesion());
    await vistaDelSobreCon(a.d, "abc", { abrir: false });
    assert.equal(a.registros.length, 0);
    const b = deps(pedido("ESCOLAR_TIENDA", "PARA_IMPRIMIR"), sesion({ emailVerifiedAt: null }));
    const v = await vistaDelSobreCon(b.d, "abc", { abrir: true });
    assert.ok(typeof v !== "string");
    if (typeof v !== "string") assert.equal(v.actor, "ESCUELA");
    assert.equal(b.registros.length, 1);
  });

  it("pedido común no registra en escuela aunque haya sesión", async () => {
    const { d, registros } = deps(pedido("COMUN", "PARA_ENTREGAR"), sesion({ id: 10 }));
    await vistaDelSobreCon(d, "abc", { abrir: true });
    assert.equal(registros.length, 0);
  });

  it("laboratorio por cookie del lote", async () => {
    const { d } = deps(pedido("COMUN", "EN_LABORATORIO"), null, { cookieDelLoteValida: () => true });
    const v = await vistaDelSobreCon(d, "abc", { abrir: true });
    assert.ok(typeof v !== "string");
    if (typeof v !== "string") assert.equal(v.actor, "LAB");
  });

  it("descargas: sólo el cliente con digitales; vencidas pasan tal cual", async () => {
    const conDigitales = { orderConDigitales: { orderId: 4, albumId: 3 } };
    const cliente = deps(pedido("COMUN", "PARA_ENTREGAR", conDigitales), sesion({ id: 20 }));
    const v = await vistaDelSobreCon(cliente.d, "abc", { abrir: true });
    assert.ok(typeof v !== "string");
    if (typeof v !== "string") assert.deepEqual(v.detalle?.descargas, { url: "/descargas/tok" });

    const vencidas = deps(pedido("COMUN", "PARA_ENTREGAR", conDigitales), sesion({ id: 20 }), { descargasDe: async () => ({ vencidas: true }) });
    const w = await vistaDelSobreCon(vencidas.d, "abc", { abrir: true });
    assert.ok(typeof w !== "string");
    if (typeof w !== "string") assert.deepEqual(w.detalle?.descargas, { vencidas: true });

    let llamadas = 0;
    const foto = deps(pedido("COMUN", "PARA_ENTREGAR", conDigitales), sesion({ id: 10 }), {
      descargasDe: async () => {
        llamadas++;
        return { url: "x" };
      },
    });
    const x = await vistaDelSobreCon(foto.d, "abc", { abrir: true });
    assert.ok(typeof x !== "string");
    if (typeof x !== "string") assert.equal(x.detalle?.descargas, null);
    assert.equal(llamadas, 0);

    const sin = deps(pedido("COMUN", "PARA_ENTREGAR"), sesion({ id: 20 }));
    const y = await vistaDelSobreCon(sin.d, "abc", { abrir: true });
    assert.ok(typeof y !== "string");
    if (typeof y !== "string") assert.equal(y.detalle?.descargas, null);
  });

  it("paso y retiraCliente viajan en la vista; el anónimo sólo recibe el paso", async () => {
    const comun = pedido("COMUN", "PARA_ENTREGAR", {
      reglas: { tipo: "COMUN", paso: "PARA_ENTREGAR", pasoEscolar: null, retiraCliente: true, statusComun: "READY_TO_PICKUP" },
    });
    const cli = await vistaDelSobreCon(deps(comun, sesion({ id: 20 })).d, "abc", { abrir: false });
    assert.ok(typeof cli !== "string");
    if (typeof cli !== "string") {
      assert.equal(cli.paso, "PARA_ENTREGAR");
      assert.equal(cli.detalle?.retiraCliente, true);
    }
    const anon = await vistaDelSobreCon(deps(comun, null).d, "abc", { abrir: false });
    assert.ok(typeof anon !== "string");
    if (typeof anon !== "string") {
      assert.equal(anon.paso, "PARA_ENTREGAR");
      assert.equal(anon.detalle, null);
      assert.ok(!JSON.stringify(anon).includes("retiraCliente"));
    }
    const esc = await vistaDelSobreCon(deps(pedido("ESCOLAR_TIENDA", "ENTREGADO"), sesion({ id: 20 })).d, "abc", { abrir: false });
    assert.ok(typeof esc !== "string");
    if (typeof esc !== "string") {
      assert.equal(esc.paso, "ENTREGADO");
      assert.equal(esc.detalle?.retiraCliente, false);
    }
  });

  it("si el historial falla (tabla sin migrar) la vista se muestra igual, sin «en poder de la escuela»", async () => {
    const original = console.warn;
    console.warn = () => {};
    try {
      const { d } = deps(pedido("ESCOLAR_TIENDA", "PARA_ENTREGAR"), sesion({ id: 99 }), {
        enEscuelaDe: async () => {
          throw new Error("relation EntregaEvento does not exist");
        },
        registrarEnEscuela: async () => {
          throw new Error("relation EntregaEvento does not exist");
        },
      });
      const v = await vistaDelSobreCon(d, "abc", { abrir: true });
      assert.notEqual(typeof v, "string");
      if (typeof v === "string") return;
      assert.equal(v.detalle?.enEscuela ?? null, null);
    } finally {
      console.warn = original;
    }
  });
});

describe("celular del equipo", () => {
  const sabina = { id: 3, fotografoId: 10, nombre: "Sabina" };

  it("celular del dueño y sin sesión: actor EQUIPO con el dispositivo", async () => {
    const { d } = deps(pedido("COMUN", "PREPARACION"), null, { equipoDeLaCookie: async () => sabina });
    const c = await contextoDelSobreCon(d, "abc");
    assert.ok(typeof c !== "string");
    if (typeof c === "string") return;
    assert.equal(c.actor, "EQUIPO");
    assert.equal(c.dispositivo?.nombre, "Sabina");
    assert.equal(c.dispositivo?.id, 3);
  });

  it("celular de otro fotógrafo: ANONIMO y sin dispositivo", async () => {
    const { d } = deps(pedido("COMUN", "PREPARACION"), null, { equipoDeLaCookie: async () => ({ ...sabina, fotografoId: 11 }) });
    const c = await contextoDelSobreCon(d, "abc");
    assert.ok(typeof c !== "string");
    if (typeof c === "string") return;
    assert.equal(c.actor, "ANONIMO");
    assert.equal(c.dispositivo, null);
  });

  it("celular dado de baja (cookie sin dispositivo): ANONIMO", async () => {
    const { d } = deps(pedido("COMUN", "PREPARACION"), null, { equipoDeLaCookie: async () => null });
    const c = await contextoDelSobreCon(d, "abc");
    assert.ok(typeof c !== "string");
    if (typeof c === "string") return;
    assert.equal(c.actor, "ANONIMO");
    assert.equal(c.dispositivo, null);
  });

  it("celular del equipo con sesión de cliente abierta: manda EQUIPO", async () => {
    const { d } = deps(pedido("COMUN", "PREPARACION"), sesion({ id: 20 }), { equipoDeLaCookie: async () => sabina });
    const c = await contextoDelSobreCon(d, "abc");
    assert.ok(typeof c !== "string");
    if (typeof c === "string") return;
    assert.equal(c.actor, "EQUIPO");
    assert.equal(userIdParaElHistorial(c.actor, c.p, c.sesion), null);
  });

  it("userIdParaElHistorial: EQUIPO nunca lleva el id de otra sesión", () => {
    assert.equal(userIdParaElHistorial("EQUIPO", pedido("COMUN", "PREPARACION"), sesion({ id: 20 })), null);
  });
});
