import { describe, expect, test } from "vitest";

import { estadoDelEnlaceGuardado } from "./galeria-enlace-guardado";

describe("estadoDelEnlaceGuardado", () => {
  test("un álbum de Google Fotos sirve: es el caso de 279 entregas", () => {
    const r = estadoDelEnlaceGuardado("https://photos.app.goo.gl/MVLmeLtJGaQWXwqA2");
    expect(r).toEqual({ estado: "SIRVE", url: "https://photos.app.goo.gl/MVLmeLtJGaQWXwqA2" });
  });

  test("el acortador viejo de Google sirve: redirige solo a Google Fotos", () => {
    const r = estadoDelEnlaceGuardado("https://goo.gl/photos/RCfTCq4fis9vguoU9");
    expect(r.estado).toBe("SIRVE");
  });

  test("un álbum de la cuenta de SmugMug que sigue viva sirve", () => {
    const r = estadoDelEnlaceGuardado("https://fotopositiva.smugmug.com/Entregas/Meraki/");
    expect(r.estado).toBe("SIRVE");
  });

  test("un álbum de la cuenta de SmugMug borrada no sirve", () => {
    const r = estadoDelEnlaceGuardado(
      "https://andrespreumayr.smugmug.com/FotoPositiva-entregas/BAR-jul15/",
    );
    expect(r).toEqual({ estado: "CUENTA_BORRADA" });
  });

  test("la cuenta borrada se reconoce aunque el dominio venga en mayúsculas", () => {
    const r = estadoDelEnlaceGuardado("https://AndresPreumayr.SmugMug.com/algo/");
    expect(r.estado).toBe("CUENTA_BORRADA");
  });

  test("una cuenta distinta que sólo termina parecido sí sirve", () => {
    const r = estadoDelEnlaceGuardado("https://no-andrespreumayr.smugmug.com/algo/");
    expect(r.estado).toBe("SIRVE");
  });

  test("sin enlace guardado no hay nada que ofrecer", () => {
    expect(estadoDelEnlaceGuardado(null)).toEqual({ estado: "SIN_ENLACE" });
    expect(estadoDelEnlaceGuardado(undefined)).toEqual({ estado: "SIN_ENLACE" });
    expect(estadoDelEnlaceGuardado("   ")).toEqual({ estado: "SIN_ENLACE" });
  });

  test("una frase escrita en el campo del enlace no es un enlace", () => {
    const r = estadoDelEnlaceGuardado("se suspendió el mismo día - sin aviso previo");
    expect(r).toEqual({ estado: "NO_ES_ENLACE" });
  });

  test("un guión solo tampoco es un enlace", () => {
    expect(estadoDelEnlaceGuardado("-")).toEqual({ estado: "NO_ES_ENLACE" });
  });

  test("lo que no es http ni https no se abre desde una fila de la bandeja", () => {
    // `javascript:` abriría código de quien cargó el dato; `ftp:` no lo abre ningún navegador.
    expect(estadoDelEnlaceGuardado("javascript:alert(1)").estado).toBe("NO_ES_ENLACE");
    expect(estadoDelEnlaceGuardado("ftp://archivos.example.com/album").estado).toBe(
      "NO_ES_ENLACE",
    );
  });

  test("los espacios de más alrededor no rompen el enlace", () => {
    const r = estadoDelEnlaceGuardado("  https://photos.app.goo.gl/abc  ");
    expect(r).toEqual({ estado: "SIRVE", url: "https://photos.app.goo.gl/abc" });
  });
});
