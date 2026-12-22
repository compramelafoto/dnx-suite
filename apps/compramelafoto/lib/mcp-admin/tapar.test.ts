import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { nombreDePila, nombreFotografo, taparDatos } from "./tapar";

const eq: typeof assert.equal = assert.equal;
const sinDigitos = (s: string) => assert.ok(!/\d/.test(s), `quedaron dígitos: ${s}`);

describe("taparDatos", () => {
  it("devuelve texto vacío si no hay texto", () => {
    eq(taparDatos(null), "");
    eq(taparDatos(""), "");
  });

  it("tapa correos, también con tildes o mayúsculas", () => {
    eq(taparDatos("escribime a ana.p+1@gmail.com.ar"), "escribime a [correo]");
    eq(taparDatos("es JOSÉ.Núñez@Correo.COM."), "es [correo].");
  });

  it("tapa teléfonos argentinos en sus formas habituales", () => {
    eq(taparDatos("mi cel es +54 9 341 555-1234 gracias"), "mi cel es [teléfono] gracias");
    eq(taparDatos("341 5551234"), "[teléfono]");
    eq(taparDatos("3415551234"), "[teléfono]");
    eq(taparDatos("+5493415551234"), "[teléfono]");
    eq(taparDatos("(0341) 15-555-1234"), "[teléfono]");
    eq(taparDatos("341-555-1234"), "[teléfono]");
    eq(taparDatos("341.555.1234"), "[teléfono]");
    eq(taparDatos("341/5551234"), "[teléfono]");
    eq(taparDatos("hola\n3415551234\nchau"), "hola\n[teléfono]\nchau");
    eq(taparDatos("(cel 341 5551234)"), "(cel [teléfono])");
    eq(taparDatos("(341 5551234)"), "([teléfono])");
    eq(taparDatos("el 14/12/2026 llamé, 3415551234"), "el 14/12/2026 llamé, [teléfono]");
    eq(taparDatos("el 14/12 341 5551234"), "el 14/12 [teléfono]");
  });

  it("no confunde un teléfono con guiones con una fecha", () => {
    eq(taparDatos("341 15-12-34-56"), "[teléfono]");
    eq(taparDatos("0341-15-10-23-45"), "[teléfono]");
  });

  it("tapa documentos y CUIT", () => {
    eq(taparDatos("DNI 30.123.456"), "DNI [documento]");
    eq(taparDatos("dni: 30123456"), "dni: [documento]");
    eq(taparDatos("D.N.I. N° 30123456."), "D.N.I. N° [documento].");
    eq(taparDatos("soy 30.123.456"), "soy [documento]");
    eq(taparDatos("CUIT 20-30123456-7"), "CUIT [documento]");
    eq(taparDatos("20-30123456-7"), "[documento]");
    sinDigitos(taparDatos("20301234567"));
  });

  it("tapa números largos como CBU o identificadores de Mercado Pago", () => {
    sinDigitos(taparDatos("cbu 0170099220000067890123"));
    sinDigitos(taparDatos("pago 131234567890"));
    sinDigitos(taparDatos("341 5551234 341 5556789"));
  });

  it("no toca pedidos, álbumes, montos, fechas ni horas", () => {
    for (const t of [
      "pedido 8916 por $1.250.000 del 14/12/2026 10:30",
      "pagué $ 45000 álbum 1901",
      "son $1250000 en total",
      "son $ 30.123.456,50 en total",
      "pedidos 1234567, 7654321 y álbum 1901",
      "vence el 2026-12-22 14:30:05 o el 14-12-2026",
      "el 14/12 14:30 subí 1200 fotos",
    ]) {
      eq(taparDatos(t), t);
    }
  });

  it("deja sólo el dominio de los enlaces", () => {
    eq(
      taparDatos("mirá https://www.compramelafoto.com/descargas/abc123"),
      "mirá [enlace a www.compramelafoto.com]",
    );
    eq(taparDatos("www.compramelafoto.com/a/1?t=xyz."), "[enlace a www.compramelafoto.com].");
    eq(taparDatos("wa.me/5493415551234"), "[enlace a wa.me]");
    eq(taparDatos("compramelafoto.com/descargas/abc123"), "[enlace a compramelafoto.com]");
    eq(taparDatos("(https://ana:clave@sitio.com/x)"), "([enlace a sitio.com])");
  });

  it("tapa apellidos sin importar tildes ni mayúsculas", () => {
    eq(taparDatos("Soy Ana Pérez, PEREZ", "Ana Pérez"), "Soy Ana [apellido], [apellido]");
    eq(taparDatos("Pe\u0301rez y perez", "Ana Perez"), "[apellido] y [apellido]");
    eq(taparDatos("Ana Pérez", "Pérez, Ana"), "Ana [apellido]");
  });

  it("sólo tapa palabras completas", () => {
    eq(taparDatos("la solución de Sol", "Ana Sol"), "la solución de [apellido]");
  });

  it("tapa apellidos compuestos sin llevarse las partículas", () => {
    eq(
      taparDatos("la carta del señor de la Cruz", "Juan de la Cruz"),
      "la carta del señor de la [apellido]",
    );
    eq(taparDatos("el fin del día", "Ana del Valle"), "el fin del día");
    eq(
      taparDatos("García-Lorca, García y Lorca", "Ana García-Lorca"),
      "[apellido], [apellido] y [apellido]",
    );
  });

  it("aguanta apellidos con caracteres especiales", () => {
    eq(taparDatos("hola O’Brien", "Pat O'Brien"), "hola [apellido]");
    eq(taparDatos("hola (Paz) y a.b", "Ana (Paz) a.+*[b"), "hola ([apellido]) y a.b");
  });

  it("termina rápido con textos enormes", () => {
    const inicio = Date.now();
    for (const t of [
      "1 ".repeat(25_000),
      "1".repeat(50_000),
      "1" + " ".repeat(50_000),
      "a".repeat(50_000),
      "a.".repeat(25_000),
      "$".repeat(50_000),
    ]) {
      taparDatos(t, "Ana Pérez");
    }
    assert.ok(Date.now() - inicio < 1000, "tardó demasiado");
  });
});

describe("nombreDePila", () => {
  it("devuelve la primera palabra o nada si no es seguro", () => {
    eq(nombreDePila("Ana Pérez"), "Ana");
    eq(nombreDePila("ana@x.com"), null);
    eq(nombreDePila("Pérez, Ana"), null);
    eq(nombreDePila("Ana 3415551234"), null);
    eq(nombreDePila("  "), null);
    eq(nombreDePila(null), null);
  });
});

describe("nombreFotografo", () => {
  it("nunca muestra un correo ni un teléfono", () => {
    eq(nombreFotografo({ id: 7, name: "ana@x.com", companyName: null }), "Fotógrafo #7");
    eq(nombreFotografo({ id: 7, name: null, companyName: " " }), "Fotógrafo #7");
    eq(nombreFotografo({ id: 7, name: "3415551234", companyName: "luz@x.com" }), "Fotógrafo #7");
  });

  it("arma nombre, estudio y número", () => {
    eq(
      nombreFotografo({ id: 7, name: "Ana Pérez", companyName: "Luz Estudio" }),
      "Ana Pérez (Luz Estudio) #7",
    );
    eq(nombreFotografo({ id: 7, name: "Ana Pérez", companyName: null }), "Ana Pérez #7");
    eq(nombreFotografo({ id: 7, name: "ana@x.com", companyName: "Luz Estudio" }), "Luz Estudio #7");
  });
});
