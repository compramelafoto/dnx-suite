import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MUDANZA_COLORES,
  MUDANZA_CONFIG_DEFAULT as CFG,
  ambientesConPacksBorrados,
  calcularResumen,
  claveDeItem,
  claveDePack,
  colorAmbiente,
  configDesdeValor,
  filtrarItems,
  validarCuerpo,
  textoMedidas,
  itemDesdeFila,
  ordenarItems,
  parseCodigoPack,
  proximoNumero,
  siguienteEstado,
  validarConfig,
  validarCuerpo,
  type MudanzaItem,
} from "./packs";

function pack(codigo: string, extra: Partial<MudanzaItem> = {}): MudanzaItem {
  const c = parseCodigoPack(codigo)!;
  return {
    id: c.codigo, tipo: "PACK", ...c, nombre: "", descripcion: "", fotos: [], uso: null, destino: null,
    ambienteDestino: null, accion: "LLEVAR", estado: "EMBALADO", resuelto: false, fragil: false, primero: false,
    precioPedido: null, precioCobrado: null, medidas: null,
    creadoEn: "", actualizadoEn: "", ...extra,
  };
}
function mueble(nombre: string, letra: string, extra: Partial<MudanzaItem> = {}): MudanzaItem {
  return { ...pack("B1"), id: "m-abc123", tipo: "MUEBLE", letra, numero: 0, codigo: "", nombre, ...extra };
}

test("parseCodigoPack acepta minúsculas, espacios, ceros y dos letras", () => {
  assert.deepEqual(parseCodigoPack("b3"), { letra: "B", numero: 3, codigo: "B3" });
  assert.deepEqual(parseCodigoPack("de-12"), { letra: "DE", numero: 12, codigo: "DE12" });
  assert.equal(parseCodigoPack("Z3", CFG.ambientes), null);
  assert.equal(parseCodigoPack("B0"), null);
});

test("claveDeItem distingue PACKs de muebles y rechaza ids raros", () => {
  assert.equal(claveDeItem("b3"), "mudanza_pack:B3");
  assert.equal(claveDeItem("m-abc123"), "mudanza_mueble:m-abc123");
  assert.equal(claveDeItem("../x"), null);
});

test("proximoNumero ignora los muebles", () => {
  assert.equal(proximoNumero([pack("B1"), pack("B4"), mueble("Heladera", "B")], "B"), 5);
  assert.equal(proximoNumero([pack("C9")], "P"), 1);
});

test("ordenarItems: ambiente, primero PACKs por número, después muebles", () => {
  const r = ordenarItems([mueble("Sillón", "H"), pack("B10"), pack("H2"), pack("B2")], CFG.ambientes).map((p) => p.codigo || p.nombre);
  assert.deepEqual(r, ["H2", "Sillón", "B2", "B10"]);
});

test("colorAmbiente usa el color guardado o uno de la paleta", () => {
  assert.equal(colorAmbiente(CFG, "H"), CFG.ambientes[0].color);
  const sinColor = { ...CFG, ambientes: [{ letra: "X", nombre: "x" }, { letra: "Y", nombre: "y" }] };
  assert.equal(colorAmbiente(sinColor, "Y"), MUDANZA_COLORES[1]);
  assert.equal(colorAmbiente(CFG, "ZZ"), "#E5E5E5");
});

test("filtrarItems: por código, por nombre de mueble y por acción", () => {
  const items = [pack("B1", { descripcion: "Toallas" }), mueble("Heladera", "C", { accion: "VENDER" })];
  assert.deepEqual(filtrarItems(items, "b1", CFG).map((p) => p.id), ["B1"]);
  assert.deepEqual(filtrarItems(items, "heladera", CFG).map((p) => p.id), ["m-abc123"]);
  assert.deepEqual(filtrarItems(items, "vender", CFG).map((p) => p.id), ["m-abc123"]);
  assert.deepEqual(filtrarItems(items, "toallas baño", CFG).map((p) => p.id), ["B1"]);
});

test("itemDesdeFila: PACK viejo, mueble nuevo y «donar» viejo pasa a regalar", () => {
  const viejo = itemDesdeFila(claveDePack("M2"), JSON.stringify({ descripcion: "Platos", fotos: ["https://x/1.jpg", 3] }));
  assert.equal(viejo?.accion, "LLEVAR");
  assert.equal(viejo?.estado, "EMBALADO");
  assert.deepEqual(viejo?.fotos, ["https://x/1.jpg"]);
  const donar = itemDesdeFila(claveDePack("M3"), JSON.stringify({ descripcion: "x", destino: "donar" }));
  assert.equal(donar?.accion, "REGALAR");
  assert.equal(donar?.destino, null);
  const m = itemDesdeFila("mudanza_mueble:m-abc123", JSON.stringify({ letra: "c", nombre: "Heladera", ambienteDestino: "c", estado: "EN_FLETE" }));
  assert.equal(m?.tipo, "MUEBLE");
  assert.equal(m?.letra, "C");
  assert.equal(m?.estado, "EN_FLETE");
  assert.equal(itemDesdeFila("mudanza_mueble:m-abc123", JSON.stringify({ nombre: "sin letra" })), null);
  assert.equal(itemDesdeFila(claveDePack("M2"), "{roto"), null);
});

test("validarCuerpo: el mueble pide nombre; el PACK pide foto o descripción", () => {
  assert.ok("error" in validarCuerpo({ descripcion: "x" }, CFG, "MUEBLE"));
  assert.ok("error" in validarCuerpo({ descripcion: "  ", fotos: [] }, CFG, "PACK"));
  const ok = validarCuerpo({ nombre: " Heladera ", ambienteDestino: "c", accion: "VENDER", fragil: true, destino: "inventado" }, CFG, "MUEBLE");
  assert.ok(!("error" in ok));
  if (!("error" in ok)) {
    assert.equal(ok.nombre, "Heladera");
    assert.equal(ok.ambienteDestino, "C");
    assert.equal(ok.accion, "VENDER");
    assert.equal(ok.fragil, true);
    assert.equal(ok.destino, null);
  }
});

test("siguienteEstado recorre el traslado y termina", () => {
  assert.equal(siguienteEstado("EMBALADO"), "EN_FLETE");
  assert.equal(siguienteEstado("LLEGO"), "DESEMBALADO");
  assert.equal(siguienteEstado("DESEMBALADO"), null);
});

test("validarConfig guarda colores válidos y completa los que faltan", () => {
  const ok = validarConfig({
    ambientes: [{ letra: "b", nombre: "Baño", color: "#86efac" }, { letra: "de", nombre: "Depósito", color: "rojo" }],
    destinos: [{ nombre: "Baulera de arriba" }],
  });
  assert.ok(!("error" in ok));
  if (!("error" in ok)) {
    assert.equal(ok.ambientes[0].color, "#86EFAC");
    assert.equal(ok.ambientes[1].color, MUDANZA_COLORES[1]);
    assert.equal(ok.destinos[0].id, "baulera-de-arriba");
  }
  assert.ok("error" in validarConfig({ ambientes: [{ letra: "B", nombre: "a" }, { letra: "b", nombre: "c" }], destinos: [] }));
  assert.deepEqual(configDesdeValor("{roto"), CFG);
});

test("ambientesConPacksBorrados también mira el ambiente de destino", () => {
  const nueva = { ...CFG, ambientes: CFG.ambientes.filter((a) => a.letra !== "P") };
  assert.deepEqual(ambientesConPacksBorrados(nueva, [pack("B1", { ambienteDestino: "P" })]), ["P"]);
  assert.deepEqual(ambientesConPacksBorrados(nueva, [pack("C1")]), []);
});

test("calcularResumen: traslado, acciones y lo que conviene archivar", () => {
  const r = calcularResumen(
    [
      pack("B1", { uso: "SIEMPRE", destino: "rapido", fotos: ["https://a"], estado: "EN_FLETE", ambienteDestino: "B" }),
      pack("C1", { uso: "NUNCA", destino: "guardado" }),
      pack("C2", { uso: "NUNCA", destino: "deposito", estado: "LLEGO" }),
      mueble("Heladera", "C", { accion: "VENDER", resuelto: true }),
      mueble("Colchón viejo", "H", { accion: "TIRAR" }),
    ],
    CFG,
  );
  assert.equal(r.total, 5);
  assert.equal(r.muebles, 2);
  assert.equal(r.aLlevar, 3);
  assert.equal(r.traslado.find((t) => t.id === "EN_FLETE")?.cantidad, 1);
  assert.deepEqual(r.acciones.find((a) => a.id === "VENDER"), { id: "VENDER", nombre: "Vender", cantidad: 1, hechos: 1 });
  assert.deepEqual(r.paraArchivar, ["C1"]);
  assert.deepEqual(r.sinDestino, ["C1", "C2"]);
});

test("validarCuerpo: abrir primero, precios de venta y medidas", () => {
  const caja = validarCuerpo({ letra: "C", descripcion: "Pava y mate", accion: "LLEVAR", primero: true, precioPedido: 500 }, CFG, "PACK");
  assert.ok(!("error" in caja));
  if (!("error" in caja)) {
    assert.equal(caja.primero, true);
    assert.equal(caja.precioPedido, null);
    assert.equal(caja.medidas, null);
  }
  const venta = validarCuerpo(
    { letra: "C", nombre: "Heladera", accion: "VENDER", primero: true, precioPedido: "250.000", precioCobrado: "", medidas: { largo: "70", ancho: "", alto: 180 } },
    CFG,
    "MUEBLE",
  );
  assert.ok(!("error" in venta));
  if (!("error" in venta)) {
    assert.equal(venta.primero, false);
    assert.equal(venta.precioPedido, 250000);
    assert.equal(venta.precioCobrado, null);
    assert.deepEqual(venta.medidas, { largo: 70, ancho: null, alto: 180 });
    assert.equal(textoMedidas(venta.medidas), "70 × ? × 180 cm");
  }
  const r = calcularResumen(
    [
      mueble("Cuna", "N", { accion: "VENDER", precioPedido: 80000, precioCobrado: 70000, resuelto: true }),
      mueble("Silla", "M", { accion: "VENDER", precioPedido: 5000 }),
      pack("C1", { primero: true }),
    ],
    CFG,
  );
  assert.deepEqual(r.ventas, { cantidad: 2, vendidos: 1, pedido: 85000, cobrado: 70000 });
  assert.deepEqual(r.primeros, ["C1"]);
});
