import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  datosTomaDesdeExif,
  injertarExif,
  leerDatosToma,
  leerDatosTomaAlumno,
  leerExif,
  textoDatosToma,
  type ExifCrudo,
} from "./exif";

function foto(nombre: string): Uint8Array {
  return new Uint8Array(readFileSync(path.join(__dirname, "__fixtures__", nombre)));
}

const ESPERADO_CAMARA = {
  tiempo: "1/1000 s",
  diafragma: "f/2,8",
  iso: 400,
  focal: "50 mm",
  focal35: "75 mm (equiv. 35 mm)",
  compensacion: "+0,7 EV",
  programa: "Prioridad de diafragma",
  medicion: "Matricial (evaluativa)",
  flash: "No disparó",
  balanceBlancos: "Automático",
  fecha: "2026-12-12 19:41:03",
  camara: "NIKON Z 6_2",
  objetivo: "NIKKOR Z 50mm f/1.8 S",
  orientacion: "Horizontal (normal)",
  espacioColor: "Sin calibrar",
};

describe("leerExif + datosTomaDesdeExif", () => {
  it("lee los datos de toma de una foto de cámara (little endian)", () => {
    const crudo = leerExif(foto("camara.jpg"));
    expect(crudo?.ExposureTime).toBe(0.001);
    expect(crudo?.ExposureTimeFraccion).toEqual([1, 1000]);
    expect(datosTomaDesdeExif(crudo)).toEqual(ESPERADO_CAMARA);
  });

  it("no deja pasar número de serie, dueño, autor ni GPS", () => {
    const crudo = leerExif(foto("camara.jpg"));
    for (const json of [JSON.stringify(crudo), JSON.stringify(datosTomaDesdeExif(crudo))]) {
      expect(json).not.toContain("123");
      expect(json).not.toContain("456");
      expect(json).not.toContain("GPS");
      expect(json).not.toContain("Dueño");
      expect(json).not.toContain("Fulano");
    }
  });

  it("da lo mismo con big endian (Motorola)", () => {
    expect(datosTomaDesdeExif(leerExif(foto("motorola.jpg")))).toEqual(ESPERADO_CAMARA);
  });

  it("une marca y modelo del celular", () => {
    expect(datosTomaDesdeExif(leerExif(foto("celular.jpg")))).toEqual({
      camara: "Apple iPhone 15 Pro",
      focal35: "24 mm (equiv. 35 mm)",
      espacioColor: "Sin calibrar",
    });
  });

  it("lee el EXIF de un WebP y de un PNG", () => {
    expect(datosTomaDesdeExif(leerExif(foto("exif.webp")))).toEqual(ESPERADO_CAMARA);
    expect(datosTomaDesdeExif(leerExif(foto("exif.png")))).toMatchObject({
      tiempo: "2 s",
      diafragma: "f/8",
      iso: 100,
      camara: "Canon EOS R6",
    });
  });

  it("una foto sin EXIF da null", () => {
    expect(leerExif(foto("sin-exif.jpg"))).toBeNull();
    expect(datosTomaDesdeExif(leerExif(foto("sin-exif.jpg")))).toBeNull();
    expect(datosTomaDesdeExif(null)).toBeNull();
    expect(leerExif(new Uint8Array([1, 2, 3]))).toBeNull();
  });

  it("no lanza con bytes truncados en cualquier punto", () => {
    const original = foto("camara.jpg");
    for (let corte = 0; corte < original.length; corte++) {
      expect(() => datosTomaDesdeExif(leerExif(original.slice(0, corte)))).not.toThrow();
    }
    expect(() => leerExif(original.slice(0, original.length / 2))).not.toThrow();
  });

  it("termina con un IFD cuyo «siguiente» apunta a sí mismo", () => {
    // TIFF little endian: IFD0 en 8 con una entrada (Make) y «siguiente» = 8.
    const tiff = [
      0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00,
      0x01, 0x00,
      0x0f, 0x01, 0x02, 0x00, 0x04, 0x00, 0x00, 0x00, 0x41, 0x42, 0x43, 0x00,
      0x08, 0x00, 0x00, 0x00,
    ];
    const app1 = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00, ...tiff];
    const largo = app1.length + 2;
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe1, largo >> 8, largo & 0xff, ...app1, 0xff, 0xd9]);
    expect(leerExif(jpeg)).toEqual({ Make: "ABC" });
  });

  it("corta ante un IFD con demasiadas entradas o un puntero Exif fuera de rango", () => {
    const tiff = [
      0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00,
      0x02, 0x00,
      0x0f, 0x01, 0x02, 0x00, 0x04, 0x00, 0x00, 0x00, 0x41, 0x42, 0x43, 0x00,
      0x69, 0x87, 0x04, 0x00, 0x01, 0x00, 0x00, 0x00, 0xff, 0xff, 0xff, 0x7f,
      0x00, 0x00, 0x00, 0x00,
    ];
    const app1 = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00, ...tiff];
    const largo = app1.length + 2;
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe1, largo >> 8, largo & 0xff, ...app1, 0xff, 0xd9]);
    expect(leerExif(jpeg)).toEqual({ Make: "ABC" });

    const muchas = [0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0xf5, 0x01];
    const app1b = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00, ...muchas];
    const largob = app1b.length + 2;
    const jpegb = new Uint8Array([0xff, 0xd8, 0xff, 0xe1, largob >> 8, largob & 0xff, ...app1b, 0xff, 0xd9]);
    expect(leerExif(jpegb)).toBeNull();
  });
});

describe("leerExif ante un archivo armado a propósito", () => {
  it("un PNG con 500 Make de 8 MB cada uno termina rápido y corta el texto a 128", () => {
    const entradas = 500;
    const inicioTexto = 8 + 2 + entradas * 12 + 4;
    const largoTexto = 8_000_000;
    const tiff = new Uint8Array(inicioTexto + largoTexto);
    const v = new DataView(tiff.buffer);
    tiff[0] = 0x49;
    tiff[1] = 0x49;
    v.setUint16(2, 42, true);
    v.setUint32(4, 8, true);
    v.setUint16(8, entradas, true);
    for (let i = 0; i < entradas; i++) {
      const a = 10 + i * 12;
      v.setUint16(a, 0x010f, true); // Make
      v.setUint16(a + 2, 2, true); // ASCII
      v.setUint32(a + 4, largoTexto, true);
      v.setUint32(a + 8, inicioTexto, true);
    }
    tiff.fill(0x41, inicioTexto);
    const firma = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    const png = new Uint8Array(8 + 8 + tiff.length + 4);
    png.set(firma, 0);
    new DataView(png.buffer).setUint32(8, tiff.length);
    png.set([0x65, 0x58, 0x49, 0x66], 12); // eXIf
    png.set(tiff, 16);

    const antes = performance.now();
    const crudo = leerExif(png);
    const tardo = performance.now() - antes;
    expect(tardo).toBeLessThan(50);
    expect(typeof crudo?.Make).toBe("string");
    expect((crudo?.Make as string).length).toBeLessThanOrEqual(128);
  });
});

describe("datosTomaDesdeExif: formatos", () => {
  it("formatea tiempos largos, fracciones no unitarias y compensación negativa", () => {
    const e: ExifCrudo = {
      ExposureTime: 0.01,
      ExposureTimeFraccion: [10, 1000],
      ExposureBiasValue: -1.3333,
      FocalLength: 6.765,
      ExposureProgram: 4,
      MeteringMode: 3,
      Flash: 25,
      WhiteBalance: 1,
    };
    expect(datosTomaDesdeExif(e)).toEqual({
      tiempo: "1/100 s",
      compensacion: "-1,3 EV",
      focal: "6,8 mm",
      programa: "Prioridad de tiempo de exposición",
      medicion: "Puntual",
      flash: "Disparó",
      balanceBlancos: "Manual",
    });
    expect(datosTomaDesdeExif({ ExposureTime: 2.5, ExposureTimeFraccion: [5, 2] })).toEqual({ tiempo: "2,5 s" });
    expect(datosTomaDesdeExif({ ExposureTime: 1, ExposureTimeFraccion: [1, 1] })).toEqual({ tiempo: "1 s" });
    expect(datosTomaDesdeExif({ ExposureBiasValue: 0 })).toEqual({ compensacion: "0 EV" });
  });

  it("une marca y objetivo sin repetir, y arma el rango del objetivo", () => {
    expect(
      datosTomaDesdeExif({
        Make: "SONY",
        Model: "ILCE-7M3",
        LensMake: "Sony",
        LensModel: "FE 24-70mm F2.8 GM",
        LensInfo: [24, 70, 2.8, 2.8],
      }),
    ).toEqual({ camara: "SONY ILCE-7M3", objetivo: "Sony FE 24-70mm F2.8 GM", objetivoRango: "24-70 mm f/2,8" });
    expect(
      datosTomaDesdeExif({ Make: "Canon", Model: "Canon EOS R6", LensInfo: [18, 55, 3.5, 5.6] }),
    ).toEqual({ camara: "Canon EOS R6", objetivoRango: "18-55 mm f/3,5-5,6" });
  });

  it("traduce el resto de los campos del dispositivo", () => {
    expect(
      datosTomaDesdeExif({
        Software: "Adobe Lightroom Classic 13.0",
        PixelXDimension: 6000,
        PixelYDimension: 4000,
        Orientation: 6,
        ColorSpace: 1,
        SceneCaptureType: 2,
        DigitalZoomRatio: 2,
        SubjectDistance: 1.5,
        SubjectDistanceRange: 1,
      }),
    ).toEqual({
      software: "Adobe Lightroom Classic 13.0",
      ancho: 6000,
      alto: 4000,
      orientacion: "Girada 90° en sentido horario",
      espacioColor: "sRGB",
      escena: "Retrato",
      zoomDigital: "2x",
      distanciaSujeto: "1,5 m",
      enfoque: "Macro",
    });
  });

  it("devuelve null si no queda ningún campo", () => {
    expect(datosTomaDesdeExif({ ExposureProgram: 0, Make: "  " })).toBeNull();
  });
});

describe("textoDatosToma", () => {
  it("arma los renglones en español", () => {
    const renglones = textoDatosToma(ESPERADO_CAMARA);
    expect(renglones).toContain("Tiempo de exposición: 1/1000 s");
    expect(renglones).toContain("Diafragma: f/2,8");
    expect(renglones).toContain("ISO: 400");
    expect(renglones).toContain("Cámara: NIKON Z 6_2");
    expect(renglones.join("\n")).not.toMatch(/velocidad/i);
    expect(textoDatosToma({ ancho: 6000, alto: 4000 })).toEqual(["Tamaño original: 6000 × 4000 px"]);
  });
});

describe("injertarExif", () => {
  it("el EXIF injertado en una foto achicada se vuelve a leer", () => {
    const salida = injertarExif(foto("camara.jpg"), foto("sin-exif.jpg"));
    expect(salida[0]).toBe(0xff);
    expect(salida[1]).toBe(0xd8);
    expect(leerExif(salida)?.ExposureTime).toBe(0.001);
    expect(datosTomaDesdeExif(leerExif(salida))?.camara).toBe("NIKON Z 6_2");
  });

  it("copia el APP1 entero del original (GPS y series incluidos: el servidor los quita al confirmar)", () => {
    const original = foto("camara.jpg");
    expect([original[2], original[3]]).toEqual([0xff, 0xe1]);
    const largo = (original[4] << 8) | original[5];
    const app1 = original.slice(2, 2 + 2 + largo);
    const salida = injertarExif(original, foto("sin-exif.jpg"));
    expect(Array.from(salida.slice(2, 2 + app1.length))).toEqual(Array.from(app1));
  });

  it("deja la orientación en normal, porque el navegador ya giró los píxeles", () => {
    const original = foto("camara.jpg");
    const girada = original.slice();
    // Cambia Orientation (0x0112, little endian) de 1 a 6 en la copia.
    for (let i = 0; i < girada.length - 9; i++) {
      if (girada[i] === 0x12 && girada[i + 1] === 0x01 && girada[i + 2] === 0x03 && girada[i + 3] === 0x00) {
        girada[i + 8] = 6;
        break;
      }
    }
    expect(leerExif(girada)?.Orientation).toBe(6);
    expect(leerExif(injertarExif(girada, foto("sin-exif.jpg")))?.Orientation).toBe(1);
    expect(leerExif(girada)?.Orientation).toBe(6);
  });

  it("devuelve la misma referencia si alguno no es JPEG o el original no tiene EXIF", () => {
    const nueva = foto("sin-exif.jpg");
    const png = foto("exif.png");
    expect(injertarExif(png, nueva)).toBe(nueva);
    expect(injertarExif(foto("camara.jpg"), png)).toBe(png);
    expect(injertarExif(foto("sin-exif.jpg"), nueva)).toBe(nueva);
  });

  it("no duplica el EXIF si la nueva ya traía uno", () => {
    const salida = injertarExif(foto("camara.jpg"), foto("celular.jpg"));
    const crudo = leerExif(salida);
    expect(crudo?.Model).toBe("NIKON Z 6_2");
    let app1 = 0;
    for (let i = 0; i < salida.length - 9; i++) {
      if (salida[i] === 0xff && salida[i + 1] === 0xe1 && salida[i + 4] === 0x45 && salida[i + 5] === 0x78) app1++;
    }
    expect(app1).toBe(1);
  });
});

describe("leerDatosTomaAlumno", () => {
  it("recorta a 20 caracteres y descarta los vacíos", () => {
    expect(leerDatosTomaAlumno({ tiempo: " 1/250 ", diafragma: "", iso: "x".repeat(30) })).toEqual({
      tiempo: "1/250",
      iso: "x".repeat(20),
    });
    expect(leerDatosTomaAlumno({ iso: 800 })).toEqual({ iso: "800" });
  });

  it("devuelve null si no hay nada útil", () => {
    expect(leerDatosTomaAlumno(null)).toBeNull();
    expect(leerDatosTomaAlumno("hola")).toBeNull();
    expect(leerDatosTomaAlumno({ tiempo: "   ", otro: "x" })).toBeNull();
  });
});

describe("leerDatosToma (lo guardado en la base)", () => {
  it("devuelve tal cual unos datos de toma bien formados", () => {
    const d = { tiempo: "1/250 s", diafragma: "f/8", iso: 200, camara: "Canon EOS R6", ancho: 6000, alto: 4000 };
    expect(leerDatosToma(d)).toEqual(d);
  });

  it("descarta claves desconocidas (GPS, serie, dueño) y valores del tipo equivocado", () => {
    expect(
      leerDatosToma({
        tiempo: 5,
        diafragma: "f/2,8",
        iso: "400",
        ancho: Number.NaN,
        latitud: "-32,9",
        BodySerialNumber: "123",
        dueno: "Pepe",
        camara: { marca: "x" },
      }),
    ).toEqual({ diafragma: "f/2,8" });
  });

  it("recorta los textos largos y saca los vacíos", () => {
    const r = leerDatosToma({ camara: "x".repeat(500), objetivo: "   " });
    expect(r!.camara!.length).toBeLessThanOrEqual(120);
    expect(r).not.toHaveProperty("objetivo");
  });

  it("null, arreglos, textos u objetos vacíos → null", () => {
    for (const v of [null, undefined, "1/250", [1, 2], {}, { latitud: 1 }]) expect(leerDatosToma(v)).toBeNull();
  });
});
