import { describe, expect, it } from "vitest";
import {
  avisoDeAlbumQueQuedo,
  carpetaMadreDeLasOngs,
  decidirBorrarAlbum,
  decidirCrearAlbum,
  nombreDeLaCarpetaDeLaOng,
} from "./album-del-evento";

describe("decidirCrearAlbum", () => {
  const base = {
    hayAceptadas: true,
    hayCuentaConectada: true,
    carpetaDeLaOng: "/ONGs/Banco" as string | null,
    entregaDeGaleria: null as { id: string; externalAlbumKey: string | null } | null,
  };

  it("crea el álbum cuando el primer voluntario acepta", () => {
    expect(decidirCrearAlbum(base)).toEqual({ crear: true, entregaId: null });
  });

  it("usa la entrega de galería que ya exista en vez de crear otra", () => {
    expect(
      decidirCrearAlbum({ ...base, entregaDeGaleria: { id: "d1", externalAlbumKey: null } }),
    ).toEqual({ crear: true, entregaId: "d1" });
  });

  /** Uno por evento, no uno por voluntario: el segundo que acepta no crea nada. */
  it("no crea un segundo álbum cuando la entrega ya tiene el suyo", () => {
    expect(
      decidirCrearAlbum({ ...base, entregaDeGaleria: { id: "d1", externalAlbumKey: "AbCdEf" } }),
    ).toEqual({ crear: false, motivo: "YA_TIENE" });
  });

  it("no crea nada mientras nadie aceptó", () => {
    expect(decidirCrearAlbum({ ...base, hayAceptadas: false })).toEqual({
      crear: false,
      motivo: "SIN_ACEPTADAS",
    });
  });

  it("no crea nada si la institución no conectó SmugMug", () => {
    expect(decidirCrearAlbum({ ...base, hayCuentaConectada: false })).toEqual({
      crear: false,
      motivo: "SIN_CUENTA",
    });
  });

  /** Una ONG sin carpeta elegida igual tiene álbum: la carpeta se crea antes. */
  it("sigue adelante cuando la ONG todavía no tiene carpeta elegida", () => {
    expect(decidirCrearAlbum({ ...base, carpetaDeLaOng: null })).toEqual({
      crear: true,
      entregaId: null,
    });
  });
});

describe("decidirBorrarAlbum", () => {
  const base = {
    albumKey: "AbCdEf" as string | null,
    coberturaCancelada: false,
    asignacionesVivas: 0,
    fotosSubidasDesdeFotoffice: 0,
  };

  it("borra cuando se cayó la última asignación y no subimos ninguna foto", () => {
    expect(decidirBorrarAlbum(base)).toEqual({ borrar: true, albumKey: "AbCdEf" });
  });

  it("borra cuando la cobertura se canceló", () => {
    expect(decidirBorrarAlbum({ ...base, coberturaCancelada: true })).toEqual({
      borrar: true,
      albumKey: "AbCdEf",
    });
  });

  it("no toca nada si todavía queda alguien asignado", () => {
    expect(decidirBorrarAlbum({ ...base, asignacionesVivas: 1 })).toEqual({
      borrar: false,
      motivo: "QUEDA_EQUIPO",
    });
  });

  /** La segunda condición: lo que subimos nosotros está registrado en la cola. */
  it("no toca nada si ya subimos fotos desde FotOffice", () => {
    expect(decidirBorrarAlbum({ ...base, fotosSubidasDesdeFotoffice: 3 })).toEqual({
      borrar: false,
      motivo: "TIENE_FOTOS",
    });
  });

  it("sin álbum no hay nada que borrar", () => {
    expect(decidirBorrarAlbum({ ...base, albumKey: null })).toEqual({
      borrar: false,
      motivo: "SIN_ALBUM",
    });
  });

  it("una cobertura cancelada con equipo todavía asignado tampoco se toca", () => {
    expect(
      decidirBorrarAlbum({ ...base, coberturaCancelada: true, asignacionesVivas: 2 }),
    ).toEqual({ borrar: false, motivo: "QUEDA_EQUIPO" });
  });
});

describe("avisoDeAlbumQueQuedo", () => {
  it("le dice al gestor cuántas fotos tiene y que lo borre a mano si quiere", () => {
    const texto = avisoDeAlbumQueQuedo({
      evento: "Jornada de salud",
      cantidadDeFotos: 12,
      webUri: "https://fotopositiva.smugmug.com/x",
    });
    expect(texto).toContain("Jornada de salud");
    expect(texto).toContain("12 fotos");
    expect(texto).toContain("https://fotopositiva.smugmug.com/x");
  });

  it("habla en singular cuando es una sola foto", () => {
    expect(
      avisoDeAlbumQueQuedo({ evento: "Colecta", cantidadDeFotos: 1, webUri: null }),
    ).toContain("1 foto ");
  });

  it("sin dirección, no deja un enlace roto", () => {
    const texto = avisoDeAlbumQueQuedo({ evento: "Colecta", cantidadDeFotos: 2, webUri: null });
    expect(texto).not.toContain("http");
  });
});

describe("carpetaMadreDeLasOngs", () => {
  it("sin ninguna carpeta elegida, cae en la raíz de la cuenta", () => {
    expect(carpetaMadreDeLasOngs([])).toBeNull();
  });

  it("deduce la carpeta madre que comparten las ONG que ya eligieron", () => {
    expect(
      carpetaMadreDeLasOngs(["/ONGs/Banco-de-Alimentos", "/ONGs/Comedor-San-Jose"]),
    ).toBe("/ONGs");
  });

  it("cuando hay varias madres, gana la más usada", () => {
    expect(
      carpetaMadreDeLasOngs([
        "/ONGs/Banco",
        "/ONGs/Comedor",
        "/Eventos-2024/Una-Sola",
      ]),
    ).toBe("/ONGs");
  });

  it("una carpeta colgada de la raíz deja la madre en la raíz", () => {
    expect(carpetaMadreDeLasOngs(["/Banco-de-Alimentos"])).toBeNull();
  });

  it("ignora las rutas vacías y las que vinieron sucias", () => {
    expect(carpetaMadreDeLasOngs(["", "   ", "ONGs/Banco/"])).toBe("/ONGs");
  });

  it("ante un empate, elige la misma siempre: la primera en orden alfabético", () => {
    expect(carpetaMadreDeLasOngs(["/B/Una", "/A/Otra"])).toBe("/A");
  });
});

describe("nombreDeLaCarpetaDeLaOng", () => {
  /** La carpeta se llama como la organización, no como la persona que escribió el pedido. */
  it("prefiere la razón social", () => {
    expect(
      nombreDeLaCarpetaDeLaOng({
        firstName: "María",
        lastName: "Pérez",
        businessName: "Banco de Alimentos",
      }),
    ).toBe("Banco de Alimentos");
  });

  it("si no hay razón social usa el nombre de la persona", () => {
    expect(
      nombreDeLaCarpetaDeLaOng({ firstName: "María", lastName: "Pérez", businessName: null }),
    ).toBe("María Pérez");
  });

  it("sin nada cargado no deja una carpeta sin nombre", () => {
    expect(
      nombreDeLaCarpetaDeLaOng({ firstName: null, lastName: null, businessName: "  " }),
    ).toBe("Organización");
  });
});
