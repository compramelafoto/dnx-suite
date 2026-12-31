import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  estadoMercadoPagoTool,
  guiaArmarPerfil,
  guiaArmarPerfilTool,
  revisarPerfil,
  verMiPerfilTool,
  type DatosPerfil,
  type EstadoMp,
  type PerfilDeps,
} from "./perfil";
import { catalogoEscritura } from "./catalogo";
import { NOMBRES_CONECTOR, NOMBRES_QUE_MODIFICAN } from "./nombres";

const ISSUER = "https://clf.test";
const ACTOR = { userId: 7, role: "PHOTOGRAPHER" } as never;

const VACIO: DatosPerfil = {
  name: null,
  companyName: null,
  phone: null,
  whatsapp: null,
  instagram: null,
  facebook: null,
  tiktok: null,
  website: null,
  city: null,
  province: null,
  country: null,
  logoUrl: null,
  primaryColor: null,
  publicPageHandler: null,
  isPublicPageEnabled: false,
  defaultDigitalPhotoPrice: null,
};

const COMPLETO: DatosPerfil = {
  ...VACIO,
  name: "Ana",
  companyName: "DNX Estudio",
  whatsapp: "341 555",
  instagram: "@dnx",
  city: "Rosario",
  province: "Santa Fe",
  country: "Argentina",
  logoUrl: "https://x/logo.png",
  primaryColor: "#c27b3d",
  publicPageHandler: "dnx-estudio",
  isPublicPageEnabled: true,
  defaultDigitalPhotoPrice: 6000,
};

function deps(p: DatosPerfil | null, mp: EstadoMp): PerfilDeps {
  return { issuer: () => ISSUER, leerPerfil: async () => p, estadoMp: async () => mp };
}

describe("revisarPerfil", () => {
  it("perfil vacío: todo pendiente y Mercado Pago primero", () => {
    const r = revisarPerfil(VACIO, "NOT_CONNECTED", ISSUER);
    assert.equal(r.completos.length, 0);
    assert.equal(r.pendientes.length, 9);
    assert.equal(r.pendientes[0].que, "Mercado Pago conectado");
    assert.match(r.pendientes[0].como, /clf\.test\/fotografo\/configuracion\?tab=mercadopago/);
    assert.match(r.pendientes.find((x) => x.que === "Logo")!.como, /tab=diseno/);
  });

  it("perfil completo y Mercado Pago conectado: nada pendiente", () => {
    assert.deepEqual(revisarPerfil(COMPLETO, "CONNECTED", ISSUER).pendientes, []);
    // Si Mercado Pago no respondió, no se alarma al fotógrafo.
    assert.deepEqual(revisarPerfil(COMPLETO, "UNKNOWN", ISSUER).pendientes, []);
  });

  it("conexión vencida y página pública reservada pero apagada", () => {
    const r = revisarPerfil({ ...COMPLETO, isPublicPageEnabled: false }, "EXPIRED", ISSUER);
    assert.deepEqual(
      r.pendientes.map((x) => x.que),
      ["Mercado Pago conectado", "Página pública"],
    );
    assert.match(r.pendientes[0].porQue, /venció/);
  });
});

describe("herramientas de perfil del conector", () => {
  it("ver_mi_perfil muestra el estado, el orden de lo que falta y nunca datos de cobro", async () => {
    const t = verMiPerfilTool(deps({ ...VACIO, name: "Ana", whatsapp: "341 555" }, "NOT_CONNECTED"));
    const r = await t.run({}, ACTOR);
    assert.equal(r.ok, true);
    assert.match(r.message, /Nombre: Ana/);
    assert.match(r.message, /Mercado Pago: no conectado/);
    assert.match(r.message, /QUÉ CONVIENE COMPLETAR/);
    assert.match(r.message, /1\. Mercado Pago conectado/);
    assert.doesNotMatch(r.message, /token|CBU|alias|CUIT/i);
  });

  it("ver_mi_perfil con página activa da su dirección", async () => {
    const r = await verMiPerfilTool(deps(COMPLETO, "CONNECTED")).run({}, ACTOR);
    assert.match(r.message, /activa en https:\/\/clf\.test\/f\/dnx-estudio/);
    assert.match(r.message, /Está todo completo/);
  });

  it("estado_mercado_pago: enlace al panel en cada caso y sin pedir credenciales", async () => {
    for (const [estado, texto] of [
      ["CONNECTED", /conectado y puede cobrar/],
      ["NOT_CONNECTED", /no está conectado/],
      ["EXPIRED", /venció/],
      ["UNKNOWN", /No pude verificar/],
    ] as const) {
      const r = await estadoMercadoPagoTool(deps(null, estado)).run({}, ACTOR);
      assert.match(r.message, texto, estado);
      assert.deepEqual(r.data, { estado, enlace: `${ISSUER}/fotografo/configuracion?tab=mercadopago` });
    }
    const t = estadoMercadoPagoTool(deps(null, "NOT_CONNECTED"));
    assert.equal(t.kind, "read");
    assert.match(t.description, /no conecta la cuenta ni recibe claves/);
  });

  it("la guía va de a poco, empieza por Mercado Pago y prohíbe pedir claves", async () => {
    const g = guiaArmarPerfil(ISSUER);
    assert.ok(g.indexOf("Mercado Pago") < g.indexOf("Logo"));
    assert.match(g, /de a una o dos cosas/);
    assert.match(g, /no podés conectarlo ni pedirle claves/);
    assert.match(g, /tab=mercadopago/);
    const r = await guiaArmarPerfilTool({ issuer: () => ISSUER }).run({}, ACTOR);
    assert.equal(r.message, g);
  });

  it("el catálogo las incluye; los cambios son de escritura y marcados como modificación", () => {
    const cat = catalogoEscritura();
    const porNombre = new Map(cat.map((x) => [x.tool.name, x]));
    for (const n of ["guia_para_armar_perfil", "ver_mi_perfil", "estado_mercado_pago"]) {
      assert.equal(porNombre.get(n)?.tool.kind, "read", n);
    }
    for (const n of ["actualizar_perfil", "actualizar_precios_por_defecto"]) {
      assert.equal(porNombre.get(n)?.tool.kind, "write", n);
      assert.equal(porNombre.get(n)?.destructiva, true, n);
      assert.ok(NOMBRES_QUE_MODIFICAN.has(n));
    }
    assert.equal(cat.length, NOMBRES_CONECTOR.length);
    // El perfil nunca acepta datos de cobro.
    const perfil = porNombre.get("actualizar_perfil")!.tool;
    for (const campo of ["mpAccessToken", "cbu", "alias", "cuit", "email", "password"]) {
      assert.equal(perfil.input.safeParse({ cambios: { [campo]: "x" } }).success, false, campo);
    }
  });
});
