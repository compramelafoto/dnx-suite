import { afterEach, beforeEach, describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { PrismaClient } from "@prisma/client";
import { tabla, type Consulta, type Fila } from "./prisma-falso";
import { registerAdminTools } from "./register-admin-tools";

const NOW = new Date("2026-12-22T15:00:00Z");
const DIA = 86_400_000;
const enDias = (n: number) => new Date(NOW.getTime() + n * DIA);
const HERRAMIENTAS = [
  "cambiar_seguridad_selfie",
  "extender_vencimiento_album",
  "marcar_album_de_prueba",
  "bloquear_usuario",
  "desbloquear_usuario",
];

const errores: unknown[][] = [];
beforeEach(() => {
  errores.length = 0;
  mock.method(console, "error", (...a: unknown[]) => void errores.push(a));
});
afterEach(() => mock.restoreAll());

const usuario = (id: number, cambios: Fila = {}): Fila => ({
  id,
  name: "Laura Gómez",
  companyName: null,
  email: "laura.foto@gmail.com",
  role: "PHOTOGRAPHER",
  globalRole: "USER",
  isBlocked: false,
  blockedAt: null,
  blockedReason: null,
  ...cambios,
});

const album = (id: number, cambios: Fila = {}): Fila => ({
  id,
  title: `Torneo ${id}`,
  user: usuario(7),
  hiddenPhotosEnabled: true,
  isTest: false,
  isHidden: false,
  expiresAt: enDias(5),
  schoolId: null,
  mode: "SIMPLE",
  type: null,
  deletedAt: null,
  cleanupStatus: "NONE",
  firstPhotoDate: enDias(-60),
  expirationExtensionDays: 0,
  reactivatedAt: null,
  ...cambios,
});

type Opciones = {
  albumes?: Fila[];
  usuarios?: Fila[];
  fotos?: Fila[];
  pedidos?: Fila[];
  descargas?: Fila[];
  encolarAnalisis?: (albumId: number) => Promise<number>;
  /** Corre justo antes de la transacción, o entre su lectura y su escritura. */
  antesDeLaTransaccion?: () => void;
  antesDeEscribir?: (registros: Fila[]) => void;
  fallaElHistorial?: boolean;
};

async function conectar(o: Opciones = {}) {
  const { albumes = [], usuarios = [], fotos = [], pedidos = [], descargas = [] } = o;
  const escrituras: Fila[] = [];
  const historial: Fila[] = [];
  /** Las filas de `AdminLog`, con id; `historial` tiene sólo lo que escribió la herramienta. */
  const registros: Fila[] = [];
  const conRegistro = (filas: Fila[]) => {
    const t = tabla(filas);
    return {
      ...t,
      updateMany: async (q: Consulta & { data: Fila }) => {
        o.antesDeEscribir?.(registros);
        const r = await t.updateMany(q);
        if (r.count > 0) escrituras.push(q.data);
        return r;
      },
    };
  };
  const tablas = {
    album: conRegistro(albumes),
    user: conRegistro(usuarios),
    photo: tabla(fotos),
    order: tabla(pedidos),
    orderDownloadToken: tabla(descargas),
    adminLog: {
      ...tabla(registros),
      create: async ({ data }: { data: Fila }) => {
        if (o.fallaElHistorial) throw new Error("no se pudo escribir el historial");
        historial.push(data);
        registros.push({ id: registros.length + 1, ...data });
      },
    },
  };
  const prisma = {
    ...tablas,
    $transaction: async <T,>(fn: (tx: typeof tablas) => Promise<T>) => {
      o.antesDeLaTransaccion?.();
      const escritas = escrituras.length;
      const copias = [...albumes, ...usuarios].map((f) => [f, { ...f }] as const);
      try {
        return await fn(tablas);
      } catch (err) {
        for (const [fila, copia] of copias) Object.assign(fila, copia);
        escrituras.length = escritas;
        throw err;
      }
    },
  };
  const reloj = { ahora: NOW };
  const encolados: number[] = [];
  const server = new McpServer({ name: "test", version: "1" });
  registerAdminTools(server, {
    prisma: prisma as unknown as PrismaClient,
    admin: { id: 1, role: "ADMIN" },
    tokenId: "tok-secreto",
    now: () => reloj.ahora,
    consultar: null,
    encolarAnalisis:
      o.encolarAnalisis ??
      (async (id) => {
        encolados.push(id);
        return 3;
      }),
  });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "c", version: "1" });
  await Promise.all([server.connect(a), client.connect(b)]);
  const llamar = async (name: string, args: Fila) => {
    const r = (await client.callTool({ name, arguments: { motivo: "Lo pidió Daniel", ...args } })) as {
      content: Array<{ text: string }>;
      isError?: boolean;
    };
    const texto = r.content.map((c) => c.text).join("\n");
    assert.doesNotMatch(texto, /tok-secreto|@/);
    return { texto, error: r.isError === true, codigo: /codigo: "([^"]+)"/.exec(texto)?.[1] };
  };
  /** Pide el resumen y lo confirma con su código. */
  const hacer = async (name: string, args: Fila) => {
    const { codigo } = await llamar(name, args);
    assert.ok(codigo, "el resumen trae un código");
    return llamar(name, { ...args, confirmar: true, codigo });
  };
  return { client, llamar, hacer, escrituras, historial, encolados, reloj };
}

const nadaEscrito = (c: { escrituras: Fila[]; historial: Fila[] }) => {
  assert.deepEqual(c.escrituras, []);
  assert.deepEqual(c.historial, []);
};

const BLOQUEAR = ["bloquear_usuario", { usuario: 7 }] as const;

describe("registro de los cambios", () => {
  it("las cinco avisan que modifican y piden números, nunca texto", async () => {
    const c = await conectar({ albumes: [album(5)], usuarios: [usuario(7)] });
    const { tools } = await c.client.listTools();
    for (const nombre of HERRAMIENTAS) {
      const t = tools.find((x) => x.name === nombre);
      assert.ok(t, nombre);
      assert.equal(t.annotations?.readOnlyHint, false);
      assert.equal(t.annotations?.destructiveHint, true);
      assert.ok(t.inputSchema.required?.includes("motivo"), nombre);
    }
    const porTexto = { album: "Torneo 5", usuario: "7", encender: false, dias: 3, de_prueba: true };
    for (const nombre of HERRAMIENTAS) assert.equal((await c.llamar(nombre, porTexto)).error, true, nombre);
    nadaEscrito(c);
  });

  it("el motivo y los días tienen límites", async () => {
    const c = await conectar({ albumes: [album(5)], usuarios: [usuario(7)] });
    for (const motivo of ["  a ", "x".repeat(301)]) {
      assert.equal((await c.llamar("bloquear_usuario", { usuario: 7, motivo })).error, true);
    }
    for (const dias of [0, 366, 1.5]) {
      assert.equal((await c.llamar("extender_vencimiento_album", { album: 5, dias })).error, true);
    }
  });
});

describe("los dos pasos", () => {
  it("sin confirmar no escribe nada y pide esperar el sí de la persona", async () => {
    const c = await conectar({ usuarios: [usuario(7)] });
    const { texto, error } = await c.llamar(...BLOQUEAR);
    assert.equal(error, false);
    assert.match(texto, /todavía no se cambió nada/);
    assert.match(texto, /Mostrale este resumen a la persona y esperá su «sí» explícito/);
    assert.match(texto, /Motivo: Lo pidió Daniel/);
    nadaEscrito(c);
  });

  it("con el código escribe una vez, y repetirlo no vuelve a escribir", async () => {
    const c = await conectar({ usuarios: [usuario(7)] });
    const { codigo } = await c.llamar(...BLOQUEAR);
    const confirmado = { usuario: 7, confirmar: true, codigo };
    assert.match((await c.llamar("bloquear_usuario", confirmado)).texto, /^Listo/);
    assert.match((await c.llamar("bloquear_usuario", confirmado)).texto, /^Ya estaba así/);
    assert.equal(c.escrituras.length, 1);
    assert.equal(c.historial.length, 1);
  });

  it("repetir el código de una extensión no suma los días otra vez", async () => {
    const c = await conectar({ albumes: [album(5)] });
    const datos = { album: 5, dias: 30 };
    const { codigo } = await c.llamar("extender_vencimiento_album", datos);
    await c.llamar("extender_vencimiento_album", { ...datos, confirmar: true, codigo });
    const otra = await c.llamar("extender_vencimiento_album", { ...datos, confirmar: true, codigo });
    assert.equal(otra.error, true);
    assert.match(otra.texto, /puede que ese cambio ya esté hecho/);
    assert.equal(c.escrituras.length, 1);
  });

  it("confirmar sin código, con uno inventado o con otros datos no hace nada", async () => {
    const c = await conectar({ usuarios: [usuario(7), usuario(8)] });
    const { codigo } = await c.llamar(...BLOQUEAR);
    for (const args of [{ usuario: 7 }, { usuario: 7, codigo: "abc.1.000000000000" }, { usuario: 8, codigo }, { usuario: 7, codigo, motivo: "Otro motivo" }]) {
      assert.equal((await c.llamar("bloquear_usuario", { ...args, confirmar: true })).error, true);
    }
    nadaEscrito(c);
  });

  it("a los 11 minutos el código venció", async () => {
    const c = await conectar({ usuarios: [usuario(7)] });
    const { codigo } = await c.llamar(...BLOQUEAR);
    c.reloj.ahora = new Date(NOW.getTime() + 11 * 60_000);
    assert.match((await c.llamar("bloquear_usuario", { usuario: 7, confirmar: true, codigo })).texto, /10 minutos/);
    nadaEscrito(c);
  });

  it("si el álbum cambió entre el resumen y el «sí», no se toca", async () => {
    const fila = album(5);
    const c = await conectar({ albumes: [fila] });
    const { codigo } = await c.llamar("extender_vencimiento_album", { album: 5, dias: 30 });
    fila.expiresAt = enDias(60);
    const r = await c.llamar("extender_vencimiento_album", { album: 5, dias: 30, confirmar: true, codigo });
    assert.equal(r.error, true);
    nadaEscrito(c);
  });

  it("un código usado no revive aunque el cambio se deshaga", async () => {
    const casos: Array<[string, Fila, string, Fila]> = [
      ["cambiar_seguridad_selfie", { album: 5, encender: false }, "cambiar_seguridad_selfie", { album: 5, encender: true }],
      ["marcar_album_de_prueba", { album: 5, de_prueba: true }, "marcar_album_de_prueba", { album: 5, de_prueba: false }],
      ["bloquear_usuario", { usuario: 7 }, "desbloquear_usuario", { usuario: 7 }],
    ];
    for (const [nombre, args, contrario, argsContrario] of casos) {
      const c = await conectar({ albumes: [album(5)], usuarios: [usuario(7)] });
      const { codigo } = await c.llamar(nombre, args);
      assert.match((await c.llamar(nombre, { ...args, confirmar: true, codigo })).texto, /^Listo/);
      assert.match((await c.hacer(contrario, argsContrario)).texto, /^Listo/);
      const r = await c.llamar(nombre, { ...args, confirmar: true, codigo });
      assert.equal(r.error, true, nombre);
      assert.match(r.texto, /No hice nada/, nombre);
      assert.equal(c.escrituras.length, 2, nombre);
      assert.equal(c.historial.length, 2, nombre);
    }
  });

  it("si otro cambio se registra justo antes de escribir, se deshace", async () => {
    const fila = album(5);
    const c = await conectar({
      albumes: [fila],
      antesDeEscribir: (r) => void r.push({ id: 99, entity: "Album", entityId: 5, action: "MCP_ALBUM_PRUEBA" }),
    });
    assert.equal((await c.hacer("cambiar_seguridad_selfie", { album: 5, encender: false })).error, true);
    assert.equal(fila.hiddenPhotosEnabled, true);
    nadaEscrito(c);
  });

  it("los registros del panel y los de otras fichas no invalidan el código", async () => {
    const c = await conectar({
      usuarios: [usuario(7)],
      antesDeEscribir: (r) =>
        void r.push(
          { id: 98, entity: "User", entityId: 7, action: "UPDATE_USER_FEE" },
          { id: 99, entity: "Album", entityId: 7, action: "MCP_ALBUM_PRUEBA" },
        ),
    });
    assert.match((await c.hacer(...BLOQUEAR)).texto, /^Listo/);
  });

  it("si cambia mientras se está confirmando, tampoco", async () => {
    for (const momento of ["antesDeLaTransaccion", "antesDeEscribir"] as const) {
      const fila = album(5);
      const c = await conectar({ albumes: [fila], [momento]: () => (fila.cleanupStatus = "PROCESSING") });
      const r = await c.hacer("extender_vencimiento_album", { album: 5, dias: 30 });
      assert.equal(r.error, true, momento);
      assert.match(r.texto, /No hice nada/, momento);
      nadaEscrito(c);
    }
  });
});

describe("cambiar_seguridad_selfie", () => {
  const FOTOS = [1, 2, 3].map((id) => ({ id, albumId: 5, isRemoved: id === 3 }));
  const APAGAR = { album: 5, encender: false };

  it("en un álbum común alcanza una confirmación, y dice cuántas fotos quedan a la vista", async () => {
    const c = await conectar({ albumes: [album(5)], fotos: FOTOS });
    const { texto } = await c.llamar("cambiar_seguridad_selfie", APAGAR);
    assert.match(texto, /Torneo 5/);
    assert.match(texto, /2 fotos quedan a la vista/);
    assert.match(texto, /No está marcado como escolar/);
    assert.match((await c.hacer("cambiar_seguridad_selfie", APAGAR)).texto, /^Listo/);
    assert.deepEqual(c.escrituras, [{ hiddenPhotosEnabled: false }]);
    assert.deepEqual(c.encolados, []);
  });

  it("en uno escolar pide dos confirmaciones", async () => {
    const c = await conectar({ albumes: [album(5, { schoolId: 9 })], fotos: FOTOS });
    const primero = await c.llamar("cambiar_seguridad_selfie", APAGAR);
    assert.match(primero.texto, /ES UN ÁLBUM ESCOLAR/);
    const segundo = await c.llamar("cambiar_seguridad_selfie", { ...APAGAR, confirmar: true, codigo: primero.codigo });
    assert.match(segundo.texto, /SEGUNDA CONFIRMACIÓN/);
    assert.notEqual(segundo.codigo, primero.codigo);
    // El primer código no sirve para saltear la segunda pregunta.
    await c.llamar("cambiar_seguridad_selfie", { ...APAGAR, confirmar: true, codigo: primero.codigo });
    nadaEscrito(c);
    const r = await c.llamar("cambiar_seguridad_selfie", { ...APAGAR, confirmar: true, codigo: segundo.codigo });
    assert.match(r.texto, /^Listo/);
    assert.equal(c.escrituras.length, 1);
  });

  it("es escolar por escuela, por modo, por tipo o por estar en la lista revisada", async () => {
    for (const cambios of [{ schoolId: 9 }, { mode: "SCHOOL" }, { type: "SCHOOL" }, { id: 104 }]) {
      const fila = album(5, cambios);
      const c = await conectar({ albumes: [fila] });
      const pedido = { album: fila.id, encender: false };
      assert.match((await c.llamar("cambiar_seguridad_selfie", pedido)).texto, /ES UN ÁLBUM ESCOLAR/);
      assert.match((await c.hacer("cambiar_seguridad_selfie", pedido)).texto, /SEGUNDA CONFIRMACIÓN/);
    }
  });

  it("si pasa a ser escolar en el medio, no alcanza la confirmación única", async () => {
    const fila = album(5);
    const c = await conectar({ albumes: [fila], antesDeEscribir: () => (fila.mode = "SCHOOL") });
    assert.equal((await c.hacer("cambiar_seguridad_selfie", APAGAR)).error, true);
    nadaEscrito(c);
  });

  it("al apagarla, el mensaje final dice cuántas fotos hay en ese momento", async () => {
    const fotos = [...FOTOS];
    const c = await conectar({ albumes: [album(5)], fotos });
    const { codigo } = await c.llamar("cambiar_seguridad_selfie", APAGAR);
    fotos.push({ id: 4, albumId: 5, isRemoved: false });
    const r = await c.llamar("cambiar_seguridad_selfie", { ...APAGAR, confirmar: true, codigo });
    assert.match(r.texto, /^Listo.*\n.*3 fotos quedan a la vista/);
  });

  it("si ya está encendida, pedirla de nuevo vuelve a encolar sin escribir ni registrar", async () => {
    let falla = true;
    const c = await conectar({
      albumes: [album(5, { hiddenPhotosEnabled: false })],
      encolarAnalisis: async () => {
        if (falla) throw new Error("sin conexión");
        return 3;
      },
    });
    const encender = { album: 5, encender: true };
    assert.match((await c.hacer("cambiar_seguridad_selfie", encender)).texto, /pedí encenderla otra vez/);
    assert.match((await c.llamar("cambiar_seguridad_selfie", encender)).texto, /^Ya estaba así.*\n.*no se pudo encolar/);
    falla = false;
    assert.match((await c.llamar("cambiar_seguridad_selfie", encender)).texto, /^Ya estaba así.*\n.*encolaron 3 fotos/);
    assert.equal(c.escrituras.length, 1);
    assert.equal(c.historial.length, 1);
  });

  it("encenderla pide siempre una y encola el análisis después", async () => {
    const c = await conectar({ albumes: [album(5, { schoolId: 9, hiddenPhotosEnabled: false })] });
    const r = await c.hacer("cambiar_seguridad_selfie", { album: 5, encender: true });
    assert.match(r.texto, /^Listo.*\n.*3 fotos/);
    assert.deepEqual(c.escrituras, [{ hiddenPhotosEnabled: true }]);
    assert.deepEqual(c.encolados, [5]);
  });

  it("si no se puede encolar, el cambio queda hecho y se avisa", async () => {
    const c = await conectar({
      albumes: [album(5, { hiddenPhotosEnabled: false })],
      encolarAnalisis: async () => {
        throw new Error("sin conexión");
      },
    });
    const r = await c.hacer("cambiar_seguridad_selfie", { album: 5, encender: true });
    assert.equal(r.error, false);
    assert.match(r.texto, /^Listo/);
    assert.match(r.texto, /no se pudo encolar el análisis/);
    assert.equal(c.historial.length, 1);
    assert.equal(errores.length, 1);
  });

  it("un álbum eliminado o que no existe no se cambia", async () => {
    const c = await conectar({ albumes: [album(5, { deletedAt: NOW })] });
    assert.match((await c.llamar("cambiar_seguridad_selfie", APAGAR)).texto, /eliminado/);
    assert.match((await c.llamar("cambiar_seguridad_selfie", { ...APAGAR, album: 6 })).texto, /no encontré el álbum #6/);
  });

  it("el título sale sin datos de contacto", async () => {
    const c = await conectar({ albumes: [album(5, { title: "XV ana@gmail.com 341 555 1234" })] });
    assert.doesNotMatch((await c.llamar("cambiar_seguridad_selfie", APAGAR)).texto, /gmail|555/);
  });
});

describe("extender_vencimiento_album", () => {
  const EXTENDER = ["extender_vencimiento_album", { album: 5, dias: 30 }] as const;

  it("suma desde el vencimiento actual y escribe sólo expiresAt", async () => {
    const c = await conectar({ albumes: [album(5)] });
    const { texto } = await c.llamar(...EXTENDER);
    assert.match(texto, /27\/12\/2026/);
    assert.match(texto, /26\/01\/2027/);
    assert.match(texto, /no cobra recargo/);
    assert.doesNotMatch(texto, /está oculto/);
    await c.hacer(...EXTENDER);
    assert.deepEqual(c.escrituras, [{ expiresAt: enDias(35) }]);
  });

  const resumen = async (cambios: Fila, o: Opciones = {}) =>
    (await (await conectar({ albumes: [album(5, cambios)], ...o })).llamar(...EXTENDER)).texto;

  it("nunca promete que las fotos se conservan hasta el vencimiento", async () => {
    const c = await conectar({ albumes: [album(5)] });
    assert.doesNotMatch((await c.llamar(...EXTENDER)).texto, /se conservan hasta/);
    assert.match((await c.hacer(...EXTENDER)).texto, /el vencimiento del álbum #5 quedó en el 26\/01\/2027/);
  });

  it("dice desde cuándo se podrían borrar, antes y después", async () => {
    // Venció todo menos `expiresAt`: manda el vencimiento.
    assert.match(await resumen({}), /podrían borrarse a partir del 27\/12\/2026.*no se borran antes del 26\/01\/2027/);
  });

  it("un álbum subido ayer: el plazo de 45 días es más largo y extender no cambia nada", async () => {
    const t = await resumen({ expiresAt: enDias(-1), firstPhotoDate: enDias(-1) });
    assert.match(t, /no se borran antes del 04\/02\/2027.*hoy no tiene efecto práctico/);
  });

  it("cuentan la extensión paga, una venta, una reactivación y un enlace de descarga vigente", async () => {
    const sinEfecto = /no se borran antes del (\S+), .*no tiene efecto práctico/;
    const fechaDe = async (cambios: Fila, o: Opciones = {}) => sinEfecto.exec(await resumen(cambios, o))?.[1];
    const pedido = (cambios: Fila) => ({ id: 1, albumId: 5, status: "PAID", createdAt: enDias(-1), ...cambios });
    const descarga = (cambios: Fila) => ({ id: 1, albumId: 5, type: "CLIENT_DIGITAL", expiresAt: enDias(44), ...cambios });
    assert.equal(await fechaDe({ expirationExtensionDays: 59 }), "04/02/2027");
    assert.equal(await fechaDe({ reactivatedAt: enDias(-1) }), "04/02/2027");
    assert.equal(await fechaDe({}, { pedidos: [pedido({})] }), "04/02/2027");
    assert.equal(await fechaDe({}, { descargas: [descarga({})] }), "04/02/2027");
    assert.equal(await fechaDe({}, { pedidos: [pedido({ status: "PENDING" }), pedido({ albumId: 6 })] }), undefined);
    assert.equal(await fechaDe({}, { descargas: [descarga({ type: "OTRO" }), descarga({ albumId: 6 })] }), undefined);
  });

  it("uno escolar no se borra por vencimiento, y lo dice", async () => {
    for (const cambios of [{ schoolId: 9 }, { mode: "SCHOOL" }, { type: "SCHOOL" }]) {
      assert.match(await resumen(cambios), /escolar.*no se borran por vencimiento.*no tiene efecto práctico/);
    }
  });

  it("vencido y oculto: hoy se podrían borrar en cualquier momento", async () => {
    const t = await resumen({ expiresAt: enDias(-10), isHidden: true });
    assert.match(t, /podrían borrarse en cualquier momento.*no se borran antes del 21\/01\/2027/);
    assert.match(t, /va a seguir oculto/);
  });

  it("sin una primera foto no hay fecha de borrado", async () => {
    assert.match(await resumen({ firstPhotoDate: null }), /no tiene fecha de borrado/);
  });

  it("si una limpieza falló, avisa que pueden faltar fotos", async () => {
    assert.match(await resumen({ cleanupStatus: "FAILED" }), /ya pueden haberse borrado/);
    assert.doesNotMatch(await resumen({}), /haberse borrado/);
  });

  it("si ya venció, suma desde hoy", async () => {
    const c = await conectar({ albumes: [album(5, { expiresAt: enDias(-10) })] });
    await c.hacer(...EXTENDER);
    assert.deepEqual(c.escrituras, [{ expiresAt: enDias(30) }]);
  });

  it("si está oculto, el resumen lo dice", async () => {
    const c = await conectar({ albumes: [album(5, { isHidden: true })] });
    assert.match((await c.llamar(...EXTENDER)).texto, /está oculto y va a seguir oculto/);
  });

  it("si las fotos se borraron o se están borrando, no se puede", async () => {
    const casos: Array<[Fila, RegExp]> = [
      [{ deletedAt: NOW }, /ya se borraron/],
      [{ cleanupStatus: "PROCESSING" }, /se están borrando/],
      [{ cleanupStatus: "COMPLETED" }, /ya se borraron/],
      [{ cleanupStatus: "COMPLETED_WITH_REFERENCES" }, /ya se borraron/],
    ];
    for (const [cambios, esperado] of casos) {
      const c = await conectar({ albumes: [album(5, cambios)] });
      const r = await c.llamar(...EXTENDER);
      assert.equal(r.error, true);
      assert.match(r.texto, esperado);
      assert.equal(r.codigo, undefined);
    }
  });
});

describe("marcar_album_de_prueba", () => {
  it("cambia sólo isTest, en los dos sentidos", async () => {
    for (const de_prueba of [true, false]) {
      const c = await conectar({ albumes: [album(5, { isTest: !de_prueba })] });
      await c.hacer("marcar_album_de_prueba", { album: 5, de_prueba });
      assert.deepEqual(c.escrituras, [{ isTest: de_prueba }]);
    }
  });
});

describe("usuarios", () => {
  it("bloquear guarda la fecha y el motivo, sin datos de contacto", async () => {
    const c = await conectar({ usuarios: [usuario(7)] });
    await c.hacer("bloquear_usuario", { usuario: 7, motivo: "Fraude, escribió desde ana@gmail.com\n341 555\n1234" });
    assert.deepEqual(c.escrituras, [
      { isBlocked: true, blockedAt: NOW, blockedReason: "Fraude, escribió desde [correo] [teléfono]" },
    ]);
    assert.doesNotMatch(JSON.stringify(c.historial), /gmail|1234/);
  });

  it("el resumen de bloquear avisa que un fotógrafo sale del directorio público", async () => {
    const c = await conectar({ usuarios: [usuario(7), usuario(8, { role: "CUSTOMER" }), usuario(9, { role: "LAB" })] });
    assert.match((await c.llamar("bloquear_usuario", { usuario: 7 })).texto, /siguen publicados y a la venta\.\nTambién deja de aparecer en el directorio público/);
    // El directorio de laboratorios no mira el bloqueo de la cuenta.
    for (const id of [8, 9]) assert.doesNotMatch((await c.llamar("bloquear_usuario", { usuario: id })).texto, /directorio/);
  });

  it("desbloquear limpia los tres campos", async () => {
    const c = await conectar({ usuarios: [usuario(7, { isBlocked: true, blockedAt: enDias(-1), blockedReason: "x" })] });
    await c.hacer("desbloquear_usuario", { usuario: 7 });
    assert.deepEqual(c.escrituras, [{ isBlocked: false, blockedAt: null, blockedReason: null }]);
  });

  it("no se puede bloquear a uno mismo ni a otro administrador", async () => {
    const c = await conectar({
      usuarios: [
        usuario(1, { role: "ADMIN" }),
        usuario(2, { role: "ADMIN" }),
        usuario(3, { role: "SUPER_ADMIN" }),
        usuario(4, { globalRole: "SUPER_ADMIN" }),
      ],
    });
    assert.match((await c.llamar("bloquear_usuario", { usuario: 1 })).texto, /tu propia cuenta/);
    for (const id of [2, 3, 4]) {
      const r = await c.llamar("bloquear_usuario", { usuario: id });
      assert.equal(r.error, true);
      assert.match(r.texto, /administrador/);
    }
  });

  it("si pasa a ser administrador en el medio, no se bloquea", async () => {
    const fila = usuario(7);
    const c = await conectar({ usuarios: [fila], antesDeEscribir: () => (fila.role = "ADMIN") });
    assert.equal((await c.hacer(...BLOQUEAR)).error, true);
    nadaEscrito(c);
  });

  it("el resumen no muestra el correo ni el nombre de un cliente", async () => {
    const c = await conectar({
      usuarios: [usuario(7), usuario(8, { role: "CUSTOMER", name: "Ana Pérez" }), usuario(9, { name: "leo@gmail.com" })],
    });
    assert.match((await c.llamar("bloquear_usuario", { usuario: 7 })).texto, /Laura Gómez #7/);
    const cliente = (await c.llamar("bloquear_usuario", { usuario: 8 })).texto;
    assert.match(cliente, /Usuario #8/);
    assert.doesNotMatch(cliente, /Ana|Pérez/);
    assert.match((await c.llamar("bloquear_usuario", { usuario: 9 })).texto, /Fotógrafo #9/);
    assert.match((await c.llamar("bloquear_usuario", { usuario: 10 })).texto, /no encontré el usuario #10/);
  });
});

describe("si ya está como se pide", () => {
  it("lo dice, sin código ni historial", async () => {
    const c = await conectar({ albumes: [album(5)], usuarios: [usuario(7), usuario(8, { isBlocked: true })] });
    const pedidos: Array<[string, Fila]> = [
      ["cambiar_seguridad_selfie", { album: 5, encender: true }],
      ["marcar_album_de_prueba", { album: 5, de_prueba: false }],
      ["bloquear_usuario", { usuario: 8 }],
      ["desbloquear_usuario", { usuario: 7 }],
    ];
    for (const [nombre, args] of pedidos) {
      const r = await c.llamar(nombre, args);
      assert.match(r.texto, /^Ya estaba así/, nombre);
      assert.equal(r.codigo, undefined);
    }
    nadaEscrito(c);
  });
});

describe("historial", () => {
  it("cada cambio queda registrado con su acción", async () => {
    const casos: Array<[string, Fila, string, string, number]> = [
      ["cambiar_seguridad_selfie", { album: 5, encender: false }, "MCP_ALBUM_SELFIE", "Album", 5],
      ["extender_vencimiento_album", { album: 5, dias: 1 }, "MCP_ALBUM_VENCIMIENTO", "Album", 5],
      ["marcar_album_de_prueba", { album: 5, de_prueba: true }, "MCP_ALBUM_PRUEBA", "Album", 5],
      ["bloquear_usuario", { usuario: 7 }, "MCP_BLOCK_USER", "User", 7],
      ["desbloquear_usuario", { usuario: 8 }, "MCP_UNBLOCK_USER", "User", 8],
    ];
    for (const [nombre, args, action, entity, entityId] of casos) {
      const c = await conectar({ albumes: [album(5)], usuarios: [usuario(7), usuario(8, { isBlocked: true })] });
      await c.hacer(nombre, args);
      assert.equal(c.historial.length, 1, nombre);
      const { beforeData, afterData, ...resto } = c.historial[0];
      assert.deepEqual(resto, {
        actorId: 1,
        actorRole: "ADMIN",
        entity,
        entityId,
        action,
        description: "Desde Claude: Lo pidió Daniel",
        userAgent: "Claude (conector de admin)",
      });
      assert.notDeepEqual(beforeData, afterData, nombre);
    }
  });

  it("guarda el antes y el después, con las fechas como texto", async () => {
    const c = await conectar({ albumes: [album(5)] });
    await c.hacer("extender_vencimiento_album", { album: 5, dias: 30 });
    const antes = {
      expiresAt: enDias(5).toISOString(),
      firstPhotoDate: enDias(-60).toISOString(),
      reactivatedAt: null,
      expirationExtensionDays: 0,
      isHidden: false,
      deletedAt: null,
      cleanupStatus: "NONE",
      schoolId: null,
      mode: "SIMPLE",
      type: null,
    };
    assert.deepEqual(c.historial[0].beforeData, antes);
    assert.deepEqual(c.historial[0].afterData, { ...antes, expiresAt: enDias(35).toISOString() });
  });

  it("si falla, el cambio no queda hecho", async () => {
    const fila = album(5, { hiddenPhotosEnabled: false });
    const c = await conectar({ albumes: [fila], fallaElHistorial: true });
    const r = await c.hacer("cambiar_seguridad_selfie", { album: 5, encender: true });
    assert.equal(r.error, true);
    assert.match(r.texto, /No pude completar el cambio/);
    assert.equal(fila.hiddenPhotosEnabled, false);
    assert.deepEqual(c.encolados, []);
  });
});
