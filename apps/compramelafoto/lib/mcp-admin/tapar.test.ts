import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { nombreDePila, nombreFotografo, taparDatos, taparDatosDeVarios } from "./tapar";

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

  it("tapa teléfonos con guiones y espacios raros o invisibles", () => {
    for (const t of [
      "341 555\u20111234",
      "\u202a+54 9 341 555\u20111234\u202c",
      "341\u202f555\u202f1234",
      "341\u2009555\u20091234",
      "341\u200b5551234",
      "341 \u2014 5551234",
    ]) {
      eq(taparDatos(`mi cel ${t}`), "mi cel [teléfono]", JSON.stringify(t));
    }
  });

  it("tapa correos mal escritos", () => {
    for (const t of [
      "ana.perez@gmail",
      "ana@hotmail",
      "anaperez @gmail.com",
      "anaperez@ gmail.com",
      "anaperez@gmail,com",
      "anaperez@gmail .com",
    ]) {
      eq(taparDatos(`es ${t}`), "es [correo]", t);
    }
    eq(taparDatos("es ana@gmail.com. Gracias, chau"), "es [correo]. Gracias, chau");
  });

  it("no deja el número local de un teléfono que sigue a un DNI", () => {
    eq(taparDatos("DNI 30123456 341 5551234"), "DNI [documento] [teléfono]");
    eq(taparDatos("dni 30.123.456 341 5551234"), "dni [documento] [teléfono]");
    eq(taparDatos("DNI 30123456-341-5551234"), "DNI [documento]-[teléfono]");
    eq(taparDatos("DNI: 30,123,456"), "DNI: [documento]");
  });

  it("tapa números cortos si tienen etiqueta", () => {
    eq(taparDatos("tel 455-1234"), "tel [teléfono]");
    eq(taparDatos("mi tel es 4551234"), "mi tel es [teléfono]");
    eq(taparDatos("mi dni es 5123456"), "mi dni es [documento]");
    eq(taparDatos("cel 341\n5551234"), "cel [teléfono]");
    eq(taparDatos("Teléfono: es el 455 1234"), "Teléfono: es el [teléfono]");
    eq(taparDatos("wsp número 455123"), "wsp número [teléfono]");
  });

  it("un monto no protege al teléfono pegado", () => {
    eq(taparDatos("$45000,3415551234"), "$45000,[teléfono]");
    eq(taparDatos("$45000.3415551234"), "$45000.[teléfono]");
    sinDigitos(taparDatos("$1.250.000.3415551234").replace("$1.250.000", ""));
  });

  it("tapa teléfonos con otros separadores sin unir listas de pedidos", () => {
    for (const t of ["341, 5551234", "341_555_1234", "341 | 5551234", "341* 5551234"]) {
      eq(taparDatos(t), "[teléfono]", t);
    }
    eq(taparDatos("pedidos 8916, 8917"), "pedidos 8916, 8917");
    eq(taparDatos("8916, 8917"), "8916, 8917");
  });

  it("tapa apellidos con cualquier apóstrofo o sin él", () => {
    for (const t of ["D'Angelo", "D’Angelo", "D´Angelo", "D`Angelo", "D‘Angelo", "DAngelo"]) {
      eq(taparDatos(`hola ${t}`, "Ana D'Angelo"), "hola [apellido]", t);
    }
  });

  it("saca el apellido de un nombre guardado con punto", () => {
    eq(taparDatos("soy Perez", "Ana.Perez"), "soy [apellido]");
  });

  it("corta el dominio del enlace en el primer carácter inválido", () => {
    eq(taparDatos("https://x.com,anaperez"), "[enlace a x.com]");
    eq(taparDatos("www.x.com|anaperez"), "[enlace a www.x.com]");
  });

  it("no toca los números que siguen a «pedido» o «álbum»", () => {
    for (const t of [
      "pedido 123456 15x21",
      "pedidos 8916 - 8917",
      "álbum 1901 - 1902",
      "pedido #8916 1200 fotos",
    ]) {
      eq(taparDatos(t), t);
    }
    sinDigitos(taparDatos("pedido 341 5551234"));
    sinDigitos(taparDatos("pedido 341 555-1234"));
    eq(taparDatos("pedido 8916 341 555 1234").replace("pedido ", ""), "[teléfono]");
    eq(taparDatos("pedido 8916 - 341 5551234"), "pedido 8916 - [teléfono]");
  });

  it("las tabulaciones también separan grupos de un teléfono", () => {
    for (const t of ["341\t5551234", "341\t555\t1234", "+54\t9\t341\t5551234"]) {
      eq(taparDatos(t), "[teléfono]", JSON.stringify(t));
    }
    eq(taparDatos("$\t45000000"), "$ 45000000");
  });

  it("«pedido» no protege un teléfono partido en grupos", () => {
    for (const t of [
      "341 - 555 - 1234",
      "341/555/1234",
      "341 (555) 1234",
      "341 5551 234",
      "341 5 551234",
      "341, 5551234",
    ]) {
      eq(taparDatos(`pedido ${t}`), "pedido [teléfono]", t);
    }
  });

  it("protege el número de pedido y las listas de números de 4 a 7 cifras", () => {
    for (const t of [
      "pedido 8916",
      "pedido nº 8916",
      "pedido 123456 15x21",
      "pedidos 8916, 8917 y 8920",
      "pedidos 8916 - 8917",
      "pedidos 123456 - 123457",
      "álbum 1901",
      "pedido 8916 14/12/2026",
    ]) {
      eq(taparDatos(t), t);
    }
  });

  it("una «@» suelta sin terminación no es un correo", () => {
    for (const t of ["son 3 @ 500 c/u", "nos vemos @ 10hs", "precio @ foto"]) {
      eq(taparDatos(t), t);
    }
  });

  it("no une numeraciones de archivos o fotos con «_» o «|»", () => {
    for (const t of ["fotos 4521_4522", "foto 4521 | 4522 | 4523", "el archivo 2026_12_14_001"]) {
      eq(taparDatos(t), t);
    }
    eq(taparDatos("+54_9_341_5551234"), "[teléfono]");
  });

  it("no toma un año o un importe en pesos como área y número", () => {
    for (const t of ["en 2026, 1250000 pesos", "se cobró 500, 1500000 pesos"]) {
      eq(taparDatos(t), t);
    }
  });

  it("reconoce más etiquetas de celular", () => {
    for (const e of ["celu", "wpp", "wsap", "whats", "wa"]) {
      eq(taparDatos(`mi ${e} es 4551234`), `mi ${e} es [teléfono]`, e);
    }
    eq(taparDatos("wpp 4551234"), "wpp [teléfono]");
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
      "www." + ".".repeat(50_000) + "a",
      "a@".repeat(25_000),
      "pedidos 1" + ", 1".repeat(16_000),
      "pedidos 1234" + ", 1234".repeat(8_000),
      "pedido 1234" + " ".repeat(50_000),
      "1_".repeat(25_000),
    ]) {
      taparDatos(t, "Ana Pérez");
    }
    assert.ok(Date.now() - inicio < 1000, "tardó demasiado");
  });
});

describe("taparDatosDeVarios", () => {
  it("tapa los apellidos de todos sin volver a tapar lo ya tapado", () => {
    eq(
      taparDatosDeVarios("Ana Pérez y Luis Gómez: www.ana.com, ana@x.com, 3415551234", ["Ana Pérez", "Luis Gómez"]),
      "Ana [apellido] y Luis [apellido]: [enlace a www.ana.com], [correo], [teléfono]",
    );
    eq(taparDatosDeVarios("ana@x.com", []), "[correo]");
  });
});

describe("nombreDePila", () => {
  it("devuelve la primera palabra o nada si no es seguro", () => {
    eq(nombreDePila("Ana Pérez"), "Ana");
    eq(nombreDePila("ana@x.com"), null);
    eq(nombreDePila("Pérez, Ana"), null);
    eq(nombreDePila("Ana 3415551234"), null);
    eq(nombreDePila("www.ana.com"), null);
    eq(nombreDePila("Ana(at)gmail.com"), null);
    eq(nombreDePila("María-José D'Angelo"), "María-José");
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

  it("no descarta un nombre por un guion o un espacio tipográfico", () => {
    eq(
      nombreFotografo({ id: 7, name: "Ana\u00a0Pérez", companyName: "Luz \u2014 Estudio" }),
      "Ana\u00a0Pérez (Luz \u2014 Estudio) #7",
    );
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
