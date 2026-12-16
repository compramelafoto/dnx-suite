import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { PrismaClient } from "@prisma/client";
import { defineTool, type BotTool } from "@repo/dnx-bot";
import { z } from "zod";
import type { AuthUser } from "@/lib/auth";
import { decideAuthorize } from "../../mcp-oauth/authorize";
import { createMemoryOAuthStore } from "../../mcp-oauth/memory-store";
import { createOAuthService } from "../../mcp-oauth/service";
import { grantedScope, isOAuthError, parseScopes, WRITE_TOKEN_PREFIX } from "../../mcp-oauth/types";
import { createClfMcpServer } from "../server";
import { crearAlbumTool, guiaCrearAlbumTool, regaloPorImpresaTool, type EscrituraDeps } from "./crear-album";
import { guiaCrearAlbum } from "./guia-crear-album";
import { NOMBRES_CONECTOR, NOMBRES_EXCLUIDOS, NOMBRES_NO_REVERSIBLES, NOMBRES_QUE_MODIFICAN } from "./nombres";
import { codigoDeConfirmacion, type McpBotTool } from "./puente";
import { prepararRecordatorioTool, type RecordatorioDeps } from "./recordatorio";

const REDIRECT = "https://claude.ai/api/mcp/auth_callback";
const VERIFIER = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
const CHALLENGE = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";
const ISSUER = "https://clf.test";
const ACTOR = { userId: 5, role: "PHOTOGRAPHER", email: "f@x.test", name: "Foto" };

// ---------------------------------------------------------------- permisos (OAuth)

async function tokensCon(scope: string) {
  const mem = createMemoryOAuthStore();
  const service = createOAuthService(mem.store, () => new Date("2026-12-15T12:00:00Z"));
  const c = await service.registerClient({ client_name: "Claude", redirect_uris: [REDIRECT] });
  assert.ok(!isOAuthError(c));
  const code = await service.issueCode({ clientId: c.client_id, userId: 7, redirectUri: REDIRECT, codeChallenge: CHALLENGE, scope });
  assert.equal(typeof code, "string");
  const t = await service.exchangeCode({ code: code as string, clientId: c.client_id, redirectUri: REDIRECT, codeVerifier: VERIFIER });
  assert.ok(!isOAuthError(t));
  return { service, clientId: c.client_id, tokens: t };
}

describe("permiso de escritura", () => {
  it("lectura: tokens sin prefijo y sin escritura", async () => {
    const { service, tokens } = await tokensCon(grantedScope(false));
    assert.equal(tokens.scope, "clf.read");
    assert.ok(!tokens.access_token.startsWith(WRITE_TOKEN_PREFIX));
    assert.equal((await service.resolveAccessToken(tokens.access_token))?.canWrite, false);
  });

  it("escritura: tokens con prefijo y canWrite", async () => {
    const { service, tokens } = await tokensCon(grantedScope(true));
    assert.equal(tokens.scope, "clf.read clf.write");
    assert.ok(tokens.access_token.startsWith(WRITE_TOKEN_PREFIX));
    assert.ok(tokens.refresh_token.startsWith(WRITE_TOKEN_PREFIX));
    assert.equal((await service.resolveAccessToken(tokens.access_token))?.canWrite, true);
  });

  it("agregarle el prefijo a un token de lectura no da escritura: el token deja de existir", async () => {
    const { service, tokens } = await tokensCon(grantedScope(false));
    assert.equal(await service.resolveAccessToken(`${WRITE_TOKEN_PREFIX}${tokens.access_token}`), null);
  });

  it("el refresh conserva el permiso que tenía", async () => {
    const w = await tokensCon(grantedScope(true));
    const nw = await w.service.refresh({ refreshToken: w.tokens.refresh_token, clientId: w.clientId });
    assert.ok(!isOAuthError(nw));
    assert.equal(nw.scope, "clf.read clf.write");
    assert.equal((await w.service.resolveAccessToken(nw.access_token))?.canWrite, true);

    const r = await tokensCon(grantedScope(false));
    const nr = await r.service.refresh({ refreshToken: r.tokens.refresh_token, clientId: r.clientId });
    assert.ok(!isOAuthError(nr));
    assert.equal(nr.scope, "clf.read");
    assert.equal((await r.service.resolveAccessToken(nr.access_token))?.canWrite, false);
  });

  it("acepta los alcances conocidos y rechaza los ajenos", () => {
    assert.deepEqual(parseScopes(undefined), ["clf.read"]);
    assert.deepEqual(parseScopes("clf.read clf.write"), ["clf.read", "clf.write"]);
    assert.equal(parseScopes("clf.read admin"), null);
    const client = { name: "Claude", redirectUris: [REDIRECT] };
    const params = (scope: string) =>
      new URLSearchParams({ client_id: "c", redirect_uri: REDIRECT, response_type: "code", code_challenge_method: "S256", code_challenge: CHALLENGE, scope });
    const user = { role: "PHOTOGRAPHER" } as Pick<AuthUser, "role">;
    assert.equal(decideAuthorize(params("clf.read clf.write"), user, client).kind, "consent");
    assert.equal(decideAuthorize(params("clf.write"), user, client).kind, "consent");
    assert.equal(decideAuthorize(params("todo"), user, client).kind, "invalid");
  });
});

// ---------------------------------------------------------------- puente

type Llamada = { tool: string; input: unknown };

function herramientaDePrueba(llamadas: Llamada[]): BotTool {
  return defineTool({
    name: "cambiar_precio",
    description: "Propone cambiar el precio.",
    kind: "write",
    input: z.strictObject({ albumId: z.number().int(), precio: z.number() }),
    describe: async (i, actor) => {
      if (i.albumId !== 1 || actor.userId !== 5) throw new Error("No encontré ese álbum en tu cuenta.");
      return `Poner el precio en $${i.precio}.`;
    },
    run: async (i) => {
      llamadas.push({ tool: "cambiar_precio", input: i });
      return { ok: true, message: "Listo." };
    },
  });
}

const lecturaDePrueba = defineTool({
  name: "ver_algo",
  description: "Lee algo.",
  kind: "read",
  input: z.strictObject({}),
  run: async () => ({ ok: true, message: "Esto es lo que hay.", data: { pasos: 3 } }),
});

const USER = { id: 5, role: "PHOTOGRAPHER", email: "f@x.test", name: "Foto", allowUnpaidOrderClientData: false } as unknown as AuthUser;

async function conectar(items: McpBotTool[], canWrite: boolean) {
  const server = createClfMcpServer({ prisma: {} as PrismaClient, user: USER, canWrite, writeTools: items });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "c", version: "1" });
  await Promise.all([server.connect(a), client.connect(b)]);
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r = (await client.callTool({ name, arguments: args })) as { content: Array<{ text: string }>; isError?: boolean };
    return { text: r.content.map((c) => c.text).join("\n"), isError: r.isError === true };
  };
  return { client, call };
}

describe("puente bot → conector", () => {
  it("lista las herramientas con las marcas correctas y el prompt guiado", async () => {
    const { client } = await conectar(
      [
        { tool: herramientaDePrueba([]), destructiva: true },
        { tool: lecturaDePrueba, destructiva: false },
      ],
      true,
    );
    const { tools } = await client.listTools();
    const w = tools.find((t) => t.name === "cambiar_precio");
    assert.ok(w);
    assert.equal(w.annotations?.readOnlyHint, false);
    assert.equal(w.annotations?.destructiveHint, true);
    assert.ok(w.annotations?.title, "la herramienta de escritura lleva título en las anotaciones");
    assert.match(w.description ?? "", /dos pasos/);
    assert.ok(Object.keys(w.inputSchema.properties ?? {}).includes("confirmar"));
    assert.equal(tools.find((t) => t.name === "ver_algo")?.annotations?.readOnlyHint, true);
    // Las seis de lectura de la etapa 1 siguen estando.
    assert.ok(tools.some((t) => t.name === "resumen_de_ventas"));
    const { prompts } = await client.listPrompts();
    assert.ok(prompts.some((p) => p.name === "crear_album_guiado"));
  });

  it("sin permiso de escritura no hace nada y explica cómo habilitarlo", async () => {
    const llamadas: Llamada[] = [];
    const { call } = await conectar([{ tool: herramientaDePrueba(llamadas), destructiva: false }], false);
    const r = await call("cambiar_precio", { albumId: 1, precio: 9000, confirmar: true });
    assert.equal(r.isError, true);
    assert.match(r.text, /sólo de lectura/);
    assert.match(r.text, /conectar\/claude/);
    assert.equal(llamadas.length, 0);
  });

  it("primero resume sin cambiar nada; con el código correcto ejecuta", async () => {
    const llamadas: Llamada[] = [];
    const { call } = await conectar([{ tool: herramientaDePrueba(llamadas), destructiva: false }], true);
    const resumen = await call("cambiar_precio", { albumId: 1, precio: 9000 });
    assert.equal(resumen.isError, false);
    assert.match(resumen.text, /RESUMEN \(todavía no se cambió nada\): Poner el precio en \$9000\./);
    assert.equal(llamadas.length, 0);
    const codigo = /codigo: "([0-9a-f]+)"/.exec(resumen.text)?.[1];
    assert.equal(codigo, codigoDeConfirmacion("cambiar_precio", { albumId: 1, precio: 9000 }, 5));

    // Confirmar sin código, o con otros datos: no se hace nada.
    assert.equal((await call("cambiar_precio", { albumId: 1, precio: 9000, confirmar: true })).isError, true);
    assert.equal((await call("cambiar_precio", { albumId: 1, precio: 1, confirmar: true, codigo })).isError, true);
    assert.equal(llamadas.length, 0);

    const hecho = await call("cambiar_precio", { albumId: 1, precio: 9000, confirmar: true, codigo });
    assert.equal(hecho.isError, false);
    assert.equal(hecho.text, "Listo.");
    assert.deepEqual(llamadas, [{ tool: "cambiar_precio", input: { albumId: 1, precio: 9000 } }]);
  });

  it("un álbum ajeno da el mensaje del bot y no ejecuta", async () => {
    const llamadas: Llamada[] = [];
    const { call } = await conectar([{ tool: herramientaDePrueba(llamadas), destructiva: false }], true);
    const r = await call("cambiar_precio", { albumId: 99, precio: 9000 });
    assert.equal(r.isError, true);
    assert.equal(r.text, "No encontré ese álbum en tu cuenta.");
    const codigo = codigoDeConfirmacion("cambiar_precio", { albumId: 99, precio: 9000 }, 5);
    assert.equal((await call("cambiar_precio", { albumId: 99, precio: 9000, confirmar: true, codigo })).isError, true);
    assert.equal(llamadas.length, 0);
  });

  it("las de lectura del bot corren directo", async () => {
    const { call } = await conectar([{ tool: lecturaDePrueba, destructiva: false }], false);
    const r = await call("ver_algo");
    assert.equal(r.isError, false);
    assert.match(r.text, /Esto es lo que hay\.\n\{"pasos":3\}/);
  });

  it("sin herramientas de escritura el servidor queda como en la etapa 1", async () => {
    const { client } = await conectar([], true);
    const { tools } = await client.listTools();
    assert.equal(tools.length, 6);
  });
});

// ---------------------------------------------------------------- crear_album y regalo_por_impresa

function deps(over: Partial<EscrituraDeps> = {}): EscrituraDeps & { creados: Array<Record<string, unknown>>; regalos: Array<[number, boolean]> } {
  const creados: Array<Record<string, unknown>> = [];
  const regalos: Array<[number, boolean]> = [];
  return {
    creados,
    regalos,
    issuer: () => ISSUER,
    crearAlbum: async (_u, body) => {
      creados.push(body);
      return { status: 200, body: { id: 42, publicSlug: "colacion-abc" }, createdAlbumId: 42 };
    },
    monedaNueva: async () => "ARS",
    precioMinimo: async () => 5000,
    precioAGuardar: (m) => Math.round(m),
    formatearPrecio: (v) => `$${v}`,
    escuelaPropia: async (_u, id) => (id === 3 ? { name: "Escuela 3" } : null),
    albumPropio: async (_u, id) => (id === 1 ? { title: "Colación", enablePrintedPhotos: false, currency: "ARS" } : null),
    regaloActivo: async () => false,
    setRegalo: async (id, on) => {
      regalos.push([id, on]);
    },
    ...over,
  };
}

const BASE = { titulo: "Colación 6° año", tipo: "escolar", aceptaTerminos: true, precioFotoDigital: 8000, escuelaId: 3 };

describe("crear_album", () => {
  it("el resumen cuenta todo lo que se va a crear, incluida la aceptación de términos", async () => {
    const t = crearAlbumTool(deps());
    const input = t.input.parse({ ...BASE, fecha: "2026-12-20", busquedaConSelfie: true, descuentoDesde10: 15 });
    const txt = await t.describe!(input, ACTOR);
    assert.match(txt, /álbum escolar «Colación 6° año» el 20\/12\/2026/);
    assert.match(txt, /foto digital a \$8000/);
    assert.match(txt, /15% desde 10 fotos/);
    assert.match(txt, /búsqueda por selfie/);
    assert.match(txt, /escuela «Escuela 3»/);
    assert.match(txt, /acepta los términos.*clf\.test\/terminos/);
  });

  it("avisa antes si el precio no llega al mínimo, si la escuela es ajena o si no vende nada", async () => {
    const t = crearAlbumTool(deps());
    await assert.rejects(t.describe!(t.input.parse({ ...BASE, precioFotoDigital: 100 }), ACTOR), /al menos \$5000/);
    await assert.rejects(t.describe!(t.input.parse({ ...BASE, escuelaId: 8 }), ACTOR), /esa escuela/);
    await assert.rejects(
      t.describe!(t.input.parse({ ...BASE, venderDigitales: false, venderImpresas: false }), ACTOR),
      /digitales, impresas o las dos/,
    );
    await assert.rejects(t.describe!(t.input.parse({ ...BASE, tipo: "evento" }), ACTOR), /sólo se vincula en un álbum escolar/);
  });

  it("crea con la función del panel y devuelve los enlaces", async () => {
    const d = deps();
    const t = crearAlbumTool(d);
    const r = await t.run(t.input.parse(BASE), ACTOR);
    assert.equal(r.ok, true);
    assert.match(r.message, /número 42/);
    assert.match(r.message, /clf\.test\/a\/colacion-abc/);
    assert.match(r.message, /clf\.test\/dashboard\/albums\/42/);
    assert.equal(d.creados.length, 1);
    const body = d.creados[0];
    assert.equal(body.mode, "SCHOOL");
    assert.equal(body.schoolId, 3);
    assert.equal(body.termsAccepted, true);
    assert.equal(body.digitalPhotoPriceCents, 8000);
    assert.equal(body.enableDigitalPhotos, true);
    assert.equal(body.enablePrintedPhotos, false);
    assert.equal(body.isPublic, true);
  });

  it("evento sin términos: modo simple, términos sin aceptar", async () => {
    const d = deps();
    const t = crearAlbumTool(d);
    const input = t.input.parse({ titulo: "Cumple Juli", tipo: "evento", aceptaTerminos: false });
    assert.match(await t.describe!(input, ACTOR), /no va a poder vender hasta aceptarlos/);
    await t.run(input, ACTOR);
    assert.equal(d.creados[0].mode, "SIMPLE");
    assert.equal(d.creados[0].termsAccepted, false);
    assert.equal("schoolId" in d.creados[0], false);
  });

  it("si el panel lo rechaza, devuelve su error con el enlace para resolverlo", async () => {
    const t = crearAlbumTool(
      deps({
        crearAlbum: async () => ({
          status: 403,
          body: { error: "Debés vincular tu cuenta de Mercado Pago para crear álbumes.", redirectUrl: "/dashboard/configuracion" },
        }),
      }),
    );
    const r = await t.run(t.input.parse(BASE), ACTOR);
    assert.equal(r.ok, false);
    assert.match(r.message, /Mercado Pago.*clf\.test\/dashboard\/configuracion/);
  });
});

describe("regalo_por_impresa", () => {
  it("álbum ajeno: no arma resumen ni cambia nada", async () => {
    const d = deps();
    const t = regaloPorImpresaTool(d);
    await assert.rejects(t.describe!({ albumId: 9, activar: true }, ACTOR), /No encontré ese álbum/);
    assert.equal((await t.run({ albumId: 9, activar: true }, ACTOR)).ok, false);
    assert.equal(d.regalos.length, 0);
  });

  it("activa, avisa si el álbum no vende impresas y se puede deshacer", async () => {
    const d = deps();
    const t = regaloPorImpresaTool(d);
    assert.match(await t.describe!({ albumId: 1, activar: true }, ACTOR), /no vende fotos impresas/);
    const r = await t.run({ albumId: 1, activar: true }, ACTOR);
    assert.equal(r.ok, true);
    assert.deepEqual(d.regalos, [[1, true]]);
    assert.ok(r.ok && r.before);
    await t.undo!(r.ok ? r.before : null, ACTOR);
    assert.deepEqual(d.regalos, [[1, true], [1, false]]);
  });
});

describe("guía y catálogo", () => {
  it("la guía pide lo necesario, nombra las herramientas y prohíbe escribirle a compradores", async () => {
    const g = guiaCrearAlbum(ISSUER);
    for (const s of ["Nombre del álbum", "escolar", "Precio por foto digital", "selfie", `${ISSUER}/terminos`, "crear_escuela", "cargar_cursos", "regalo_por_impresa", "48 horas", "nunca les manda mensajes"]) {
      assert.ok(g.includes(s), `falta «${s}» en la guía`);
    }
    const r = await guiaCrearAlbumTool({ issuer: () => ISSUER }).run({}, ACTOR);
    assert.equal(r.message, g);
  });

  it("el catálogo no incluye herramientas que mandan mensajes a terceros", () => {
    for (const n of NOMBRES_EXCLUIDOS) assert.ok(!(NOMBRES_CONECTOR as readonly string[]).includes(n), n);
    assert.ok(NOMBRES_NO_REVERSIBLES.has("extender_vencimiento"));
    assert.equal(new Set(NOMBRES_CONECTOR).size, NOMBRES_CONECTOR.length);
  });
});

// ---------------------------------------------------------------- preparar_recordatorio

describe("preparar_recordatorio", () => {
  const clasif = { aptos: [10, 11], omitidos: [{ id: 12, motivo: "pagado" as const }] };
  function rdeps(over: Partial<RecordatorioDeps> = {}) {
    const preparados: Array<{ ids: number[]; mensaje: string }> = [];
    const d: RecordatorioDeps = {
      issuer: () => ISSUER,
      evaluar: async () => clasif,
      preparar: async (_u, ids, mensaje) => {
        preparados.push({ ids, mensaje });
        return { ok: true, borradorId: "b1", clasificacion: clasif, mensaje, venceEl: new Date() };
      },
      ...over,
    };
    return { d, preparados };
  }

  it("el resumen aclara que no se envía nada, qué se omite y limpia enlaces", async () => {
    const t = prepararRecordatorioTool(rdeps().d);
    const txt = await t.describe!(
      t.input.parse({ pedidos: [10, 11, 12], mensaje: "Te guardé las fotos, mirá https://x.com" }),
      ACTOR,
    );
    assert.match(txt, /borrador de recordatorio para 2 pedidos #10, #11/);
    assert.match(txt, /Se omiten: pedido #12 \(ya está pagado o cancelado\)/);
    assert.match(txt, /Texto: «Te guardé las fotos, mirá»/);
    assert.match(txt, /No se envía nada todavía/);
    assert.match(txt, /clf\.test\/fotografo\/recordatorios/);
  });

  it("si ninguno sirve, no arma resumen", async () => {
    const t = prepararRecordatorioTool(rdeps({ evaluar: async () => ({ aptos: [], omitidos: [{ id: 3, motivo: "baja" }] }) }).d);
    await assert.rejects(
      t.describe!(t.input.parse({ pedidos: [3], mensaje: "Hola, te espero con tus fotos" }), ACTOR),
      /pidió no recibir más recordatorios/,
    );
  });

  it("deja el borrador y devuelve el enlace del panel; nunca envía", async () => {
    const { d, preparados } = rdeps();
    const t = prepararRecordatorioTool(d);
    const r = await t.run(t.input.parse({ pedidos: [10, 11, 12], mensaje: "Hola, te espero con tus fotos" }), ACTOR);
    assert.equal(r.ok, true);
    assert.match(r.message, /Todavía no se envió nada/);
    assert.match(r.message, /clf\.test\/fotografo\/recordatorios\/b1/);
    assert.deepEqual(preparados, [{ ids: [10, 11, 12], mensaje: "Hola, te espero con tus fotos" }]);
  });

  it("está en el catálogo y no es destructiva", () => {
    assert.ok((NOMBRES_CONECTOR as readonly string[]).includes("preparar_recordatorio"));
    assert.ok(!NOMBRES_NO_REVERSIBLES.has("preparar_recordatorio"));
    assert.ok(!NOMBRES_QUE_MODIFICAN.has("preparar_recordatorio"));
  });
});

describe("anotaciones para el directorio de Claude", () => {
  it("las que cambian datos existentes llevan destructiveHint; las que sólo agregan, no", () => {
    for (const n of NOMBRES_QUE_MODIFICAN) assert.ok((NOMBRES_CONECTOR as readonly string[]).includes(n), n);
    for (const n of ["crear_album", "crear_pack_digital", "crear_escuela", "cargar_cursos", "preparar_recordatorio"]) {
      assert.ok(!NOMBRES_QUE_MODIFICAN.has(n), n);
    }
    for (const n of ["actualizar_album", "editar_pack", "extender_vencimiento", "configurar_comision_escuela"]) {
      assert.ok(NOMBRES_QUE_MODIFICAN.has(n), n);
    }
    for (const n of NOMBRES_NO_REVERSIBLES) assert.ok(NOMBRES_QUE_MODIFICAN.has(n), n);
  });
});
