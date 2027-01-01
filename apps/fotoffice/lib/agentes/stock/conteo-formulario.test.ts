import { describe, expect, it } from "vitest";
import { armarDatos, etiquetaDeCampo, resumenContado, textoGuardado, textoPedido, tipoDeRenglon, unidadDeStock, type RenglonFormulario } from "./conteo-formulario";

const renglones: RenglonFormulario[] = [
  { id: "k", nombre: "Kit Kodak 305", tipo: "KODAK", porPaquete: null },
  { id: "s", nombre: "Sobres 19x24", tipo: "PAQUETES", porPaquete: 100 },
  { id: "p", nombre: "Pendrive", tipo: "UNIDADES", porPaquete: null },
];
const pendientes = [
  { id: "c1", nombre: "Kit Kodak 305", cantidad: 640, proveedorNombre: null, unidad: "copias", porPaquete: 640 },
  { id: "c2", nombre: "Sobres 19x24", cantidad: 200, proveedorNombre: "VGO", unidad: "sobres", porPaquete: 100 },
];
const completo = { k: { rollos: "1", copias: "212" }, s: { paquetes: "3", sueltos: "40" }, p: { sueltos: "0" } };

describe("formulario del conteo", () => {
  it("decide qué se pregunta por producto", () => {
    expect(tipoDeRenglon("Kit Kodak 305", 640).tipo).toBe("KODAK");
    expect(tipoDeRenglon("Sobres 19x24", 100)).toEqual({ tipo: "PAQUETES", porPaquete: 100 });
    expect(tipoDeRenglon("Pendrive", 1).tipo).toBe("UNIDADES");
    expect(tipoDeRenglon("Pendrive", null).tipo).toBe("UNIDADES");
    expect([etiquetaDeCampo("paquetes", 100), etiquetaDeCampo("sueltos", 100), etiquetaDeCampo("sueltos", null)]).toEqual(["Paquetes de 100", "Sueltos", "Unidades"]);
  });

  it("arma los datos; lo llegado sin tocar la cantidad es lo pedido", () => {
    const r = armarDatos(renglones, pendientes, { renglones: completo, llegaron: { c1: { llego: true }, c2: { llego: false, cantidad: "5" } } });
    expect(r.faltan).toEqual([]);
    expect(r.datos).toEqual({
      llegaron: [{ renglonCompraId: "c1", cantidad: 640 }],
      renglones: [
        { renglonId: "k", detalle: { rollos: 1, copias: 212 } },
        { renglonId: "s", detalle: { paquetes: 3, sueltos: 40 } },
        { renglonId: "p", detalle: { sueltos: 0 } },
      ],
    });
  });

  it("vacío no es cero: dice qué falta", () => {
    const r = armarDatos(renglones, pendientes, {
      renglones: { ...completo, k: { rollos: "1", copias: "" }, p: {} },
      llegaron: { c2: { llego: true, cantidad: "0" } },
    });
    expect(r.faltan).toEqual(["Sobres 19x24: cantidad que llegó", "Kit Kodak 305: la impresora marca", "Pendrive: unidades"]);
  });

  it("lo pedido va en unidades de stock, con los paquetes si vienen así", () => {
    expect(textoPedido(200, "sobres", 100)).toBe("200 sobres (= 2 paquetes de 100)");
    expect(textoPedido(250, "sobres", 100)).toBe("250 sobres (= 2,5 paquetes de 100)");
    expect(textoPedido(100, "sobres", 100)).toBe("100 sobres (= 1 paquete de 100)");
    expect(textoPedido(3, "unidades", null)).toBe("3 unidades");
    expect([unidadDeStock("Kit Kodak 305", null), unidadDeStock("Sobres 19x24", " sobres "), unidadDeStock("Pendrive", null)]).toEqual(["copias", "sobres", "unidades"]);
  });

  it("textos de guardado y de lo contado", () => {
    expect(textoGuardado(2)).toBe("Guardado. Diferencias grandes: 2 (ya le avisamos a Daniel)");
    expect(textoGuardado(0)).toBe("Guardado. Sin diferencias grandes.");
    expect(resumenContado(532, { rollos: 1, copias: 212 })).toBe("1 rollo sin abrir (de 320) y 212 copias en la impresora: 532 copias");
    expect(resumenContado(340, { paquetes: 3, sueltos: 40, unidadesPorCompra: 100 })).toBe("3 paquetes de 100 y 40 sueltos: 340 unidades");
    expect(resumenContado(1, { sueltos: 1 })).toBe("1 unidad");
    expect(resumenContado(null, null)).toBe("Sin contar");
  });
});
