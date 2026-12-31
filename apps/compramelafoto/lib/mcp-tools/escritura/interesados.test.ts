import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  armarCorreoAviso,
  clasificarInteresados,
  describirOmitidosInteresados,
  evaluarAlbumParaAviso,
  MAX_INTERESADOS_POR_AVISO,
  type HechosAlbumAviso,
} from "@/lib/claude-reminders/interesados";
import type { ResumenInteresados } from "@/lib/claude-reminders/interesados-servicio";
import { interesadosDelAlbumTool, prepararAvisoTool, type InteresadosDeps } from "./interesados";
import { catalogoEscritura } from "./catalogo";

const NOW = new Date("2026-12-16T15:00:00Z");
const hace = (h: number) => new Date(NOW.getTime() - h * 3_600_000);
const ACTOR = { userId: 7, role: "PHOTOGRAPHER", email: "foto@estudio.test", name: "Ana" };
const ALBUM: HechosAlbumAviso = { id: 10, ownerId: 7, title: "Colación", borrado: false, expiresAt: new Date("2027-01-10T00:00:00Z"), ultimoAvisoAt: null };

describe("reglas del aviso a interesados", () => {
  it("álbum ajeno, borrado, vencido o con aviso reciente no admite aviso", () => {
    assert.equal(evaluarAlbumParaAviso(ALBUM, 7, NOW).ok, true);
    assert.equal(evaluarAlbumParaAviso({ ...ALBUM, ownerId: 8 }, 7, NOW).ok, false);
    assert.equal(evaluarAlbumParaAviso({ ...ALBUM, borrado: true }, 7, NOW).ok, false);
    assert.equal(evaluarAlbumParaAviso(null, 7, NOW).ok, false);
    const v = evaluarAlbumParaAviso({ ...ALBUM, expiresAt: hace(1) }, 7, NOW);
    assert.ok(!v.ok && /vencido/.test(v.error));
    const r = evaluarAlbumParaAviso({ ...ALBUM, ultimoAvisoAt: hace(24 * 3) }, 7, NOW);
    assert.ok(!r.ok && /hace menos de 7 días/.test(r.error));
    assert.equal(evaluarAlbumParaAviso({ ...ALBUM, ultimoAvisoAt: hace(24 * 8) }, 7, NOW).ok, true);
  });

  it("omite a quien compró, pidió la baja o recibió un automático hace menos de 24 h", () => {
    const base = { compro: false, baja: false, automaticoAt: null, conFotos: false };
    const c = clasificarInteresados(
      [
        { ...base, id: 1 },
        { ...base, id: 2, compro: true },
        { ...base, id: 3, baja: true },
        { ...base, id: 4, automaticoAt: hace(2) },
        { ...base, id: 5, automaticoAt: hace(30), conFotos: true },
      ],
      NOW,
    );
    assert.deepEqual(c.aptos, [1, 5]);
    assert.deepEqual(c.omitidos, { compro: 1, baja: 1, automatico_reciente: 1 });
    assert.equal(describirOmitidosInteresados(c.omitidos), "1 ya compró, 1 pidió no recibir más, 1 recibió un correo automático hace menos de 24 horas");
    assert.deepEqual(clasificarInteresados([{ ...base, id: 1 }, { ...base, id: 5, conFotos: true }], NOW, true).aptos, [5]);
  });

  it(`no pasa de ${MAX_INTERESADOS_POR_AVISO} por aviso`, () => {
    const muchos = Array.from({ length: MAX_INTERESADOS_POR_AVISO + 20 }, (_, i) => ({ id: i + 1, compro: false, baja: false, automaticoAt: null, conFotos: false }));
    assert.equal(clasificarInteresados(muchos, NOW).aptos.length, MAX_INTERESADOS_POR_AVISO);
  });

  it("el correo escapa el texto y lleva el botón y la baja", () => {
    const c = armarCorreoAviso({ nombre: "Lucía", fotografo: "Estudio Sol", album: "Colación", mensaje: "Hasta el domingo <b>20%</b> off", enlaceAlbum: "https://clf.test/a/x", enlaceBaja: "https://clf.test/recordatorios/baja/abc" });
    assert.match(c.asunto, /Estudio Sol: novedades del álbum «Colación»/);
    assert.match(c.html, /&lt;b&gt;20%&lt;\/b&gt;/);
    assert.match(c.html, /Ver las fotos/);
    assert.match(c.texto, /No quiero recibir más avisos: https:\/\/clf\.test\/recordatorios\/baja\/abc/);
  });
});

const RESUMEN: ResumenInteresados = {
  album: "Colación",
  anotados: 40,
  compraron: 12,
  sinComprar: 28,
  conBaja: 1,
  conSelfieSinComprar: 15,
  conFotosSinComprar: 9,
  serie: { sinEmpezar: 2, enCurso: 20, terminada: 6, proximoCorreo: new Date("2026-12-18T12:00:00Z") },
  suscriptosVencimiento: 5,
  ultimoAvisoAt: null,
  proximoAvisoPosible: null,
  aptosParaAviso: 25,
};

function deps(over: Partial<InteresadosDeps> = {}) {
  const preparados: unknown[] = [];
  const d: InteresadosDeps = {
    issuer: () => "https://clf.test",
    now: () => NOW,
    resumen: async (_u, albumId) => (albumId === 10 ? RESUMEN : null),
    evaluar: async (_u, albumId) =>
      albumId === 10
        ? { ok: true, album: "Colación", clasificacion: { aptos: [1, 2, 3], omitidos: { compro: 12, baja: 1, automatico_reciente: 0 } } }
        : { ok: false, error: "No encontré ese álbum entre los tuyos." },
    preparar: async (...a) => {
      preparados.push(a);
      return { ok: true, borradorId: "b1", album: "Colación", clasificacion: { aptos: [1, 2, 3], omitidos: { compro: 0, baja: 0, automatico_reciente: 0 } }, mensaje: "x", venceEl: NOW };
    },
    ...over,
  };
  return { d, preparados };
}

describe("interesados_del_album", () => {
  it("resume en cantidades, sin correos ni nombres, y sugiere el aviso", async () => {
    const r = await interesadosDelAlbumTool(deps().d).run({ albumId: 10 }, ACTOR as never);
    assert.match(r.message, /40 personas anotadas · 12 compraron · 28 todavía no/);
    assert.match(r.message, /9 personas que no compraron ya tienen fotos suyas encontradas/);
    assert.match(r.message, /2 sin empezar, 20 en curso, 6 ya recibieron todos/);
    assert.match(r.message, /preparar un aviso especial para 25 personas/);
    assert.doesNotMatch(r.message, /@/);
  });

  it("con un aviso reciente dice desde cuándo se puede otro; álbum ajeno es error", async () => {
    const { d } = deps({
      resumen: async () => ({ ...RESUMEN, ultimoAvisoAt: new Date("2026-12-14T12:00:00Z"), proximoAvisoPosible: new Date("2026-12-21T12:00:00Z") }),
    });
    const r = await interesadosDelAlbumTool(d).run({ albumId: 10 }, ACTOR as never);
    assert.match(r.message, /el próximo se puede enviar desde/);
    assert.equal((await interesadosDelAlbumTool(deps().d).run({ albumId: 11 }, ACTOR as never)).ok, false);
  });
});

describe("preparar_aviso_a_interesados", () => {
  const input = { albumId: 10, mensaje: "Hasta el domingo los packs tienen 20% de descuento. https://otro.com" };

  it("el resumen previo no guarda nada, quita enlaces y cuenta los omitidos; al confirmar deja el borrador", async () => {
    const { d, preparados } = deps();
    const t = prepararAvisoTool(d);
    const txt = await t.describe!(t.input.parse(input), ACTOR as never);
    assert.match(txt, /borrador de aviso para 3 personas anotadas en «Colación»/);
    assert.match(txt, /No les llega a: 12 ya compraron, 1 pidió no recibir más/);
    assert.doesNotMatch(txt, /otro\.com/);
    assert.equal(preparados.length, 0);
    const r = await t.run(t.input.parse(input), ACTOR as never);
    assert.match(r.message, /https:\/\/clf\.test\/fotografo\/recordatorios\/b1/);
    assert.equal(preparados.length, 1);
  });

  it("álbum ajeno o sin aviso posible: error en el resumen previo", async () => {
    const t = prepararAvisoTool(deps().d);
    await assert.rejects(t.describe!(t.input.parse({ ...input, albumId: 11 }), ACTOR as never), /No encontré ese álbum/);
  });

  it("en el catálogo: la consulta es de lectura y el aviso escritura no destructiva", () => {
    const cat = new Map(catalogoEscritura().map((x) => [x.tool.name, x]));
    assert.equal(cat.get("interesados_del_album")?.tool.kind, "read");
    assert.equal(cat.get("preparar_aviso_a_interesados")?.tool.kind, "write");
    assert.equal(cat.get("preparar_aviso_a_interesados")?.destructiva, false);
  });
});
