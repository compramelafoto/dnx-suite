import { describe, expect, it } from "vitest";
import {
  avisoDeLectura, elegirCarpetaDeOng, padreDe, tramosDe, type DepsDeCarpeta
} from "./carpeta-ong";

function deps(sobre: Partial<DepsDeCarpeta> = {}): DepsDeCarpeta {
  return {
    carpetasDisponibles: async () => ({
      ok: true,
      carpetas: [
        {
          nombre: "Banco de Alimentos",
          urlPath: "/ONGs/Banco-de-Alimentos",
          uri: "/api/v2/folder/user/fotopositiva/ONGs/Banco-de-Alimentos",
          webUri: null,
          privacidad: "Unlisted",
        },
      ],
      hayMas: false,
    }),
    guardar: async () => undefined,
    ...sobre,
  };
}

const CTX = { workspaceId: "w1", clientId: "c1", userId: 7 };

describe("elegirCarpetaDeOng", () => {
  it("guarda la carpeta elegida con su nombre y su privacidad", async () => {
    let guardado: unknown = null;
    const r = await elegirCarpetaDeOng(
      CTX,
      "/ONGs/Banco-de-Alimentos",
      deps({
        guardar: async (datos) => {
          guardado = datos;
        },
      }),
    );

    expect(r).toEqual({ ok: true, nombre: "Banco de Alimentos" });
    expect(guardado).toEqual({
      workspaceId: "w1",
      clientId: "c1",
      folderUrlPath: "/ONGs/Banco-de-Alimentos",
      folderUri: "/api/v2/folder/user/fotopositiva/ONGs/Banco-de-Alimentos",
      folderName: "Banco de Alimentos",
      folderPrivacy: "Unlisted",
      chosenByUserId: 7,
    });
  });

  /**
   * Es el control que importa: la ruta la manda el navegador en un campo oculto, así que sin
   * esto cualquiera podría apuntar la carpeta de una ONG a cualquier lugar de la cuenta.
   */
  it("no guarda una carpeta que no está en la cuenta", async () => {
    let guardo = false;
    const r = await elegirCarpetaDeOng(
      CTX,
      "/ONGs/Inventada",
      deps({
        guardar: async () => {
          guardo = true;
        },
      }),
    );

    expect(r).toEqual({
      ok: false,
      error: "Esa carpeta no está en la cuenta de SmugMug. Actualizá la lista y elegila de nuevo.",
    });
    expect(guardo).toBe(false);
  });

  it("sin carpeta elegida no guarda nada", async () => {
    const r = await elegirCarpetaDeOng(CTX, "   ", deps());
    expect(r.ok).toBe(false);
  });

  it("cuando no se puede leer la cuenta, lo dice en castellano y no guarda", async () => {
    const r = await elegirCarpetaDeOng(CTX, "/ONGs/Banco-de-Alimentos", deps({
      carpetasDisponibles: async () => ({ ok: false, motivo: "SIN_PERMISO", detalle: null }),
    }));
    expect(r.ok).toBe(false);
    expect(r.ok === false && r.error).toContain("volver a conectar");
  });
});

describe("padreDe", () => {
  it("de una subcarpeta devuelve la de arriba", () => {
    expect(padreDe("/ONGs/Banco-de-Alimentos")).toBe("/ONGs");
  });

  it("de una de primer nivel devuelve la raíz", () => {
    expect(padreDe("/ONGs")).toBeNull();
  });

  it("de la raíz no hay padre", () => {
    expect(padreDe(null)).toBeNull();
    expect(padreDe("/")).toBeNull();
  });
});

describe("tramosDe", () => {
  it("arma las migas para poder volver a cualquier nivel", () => {
    expect(tramosDe("/ONGs/Banco-de-Alimentos")).toEqual([
      { nombre: "ONGs", urlPath: "/ONGs" },
      { nombre: "Banco-de-Alimentos", urlPath: "/ONGs/Banco-de-Alimentos" },
    ]);
  });

  it("en la raíz no hay migas", () => {
    expect(tramosDe(null)).toEqual([]);
  });
});

describe("avisoDeLectura", () => {
  it("cada motivo dice qué hacer, y ninguno deja a la persona sin salida", () => {
    expect(avisoDeLectura("SIN_PERMISO")).toContain("volver a conectar");
    expect(avisoDeLectura("NO_EXISTE")).toContain("otra");
    expect(avisoDeLectura("SIN_CONEXION")).toContain("en un rato");
  });

  /**
   * «Sin cuenta» no es un fallo de SmugMug sino algo que falta configurar, y entra acá porque las
   * funciones que leen la cuenta lo devuelven junto a los demás motivos: si no estuviera, la
   * pantalla tendría que distinguirlo con un `if` suelto antes de pedir el texto.
   */
  it("sin cuenta conectada manda a Integraciones, no a probar de nuevo", () => {
    const texto = avisoDeLectura("SIN_CUENTA");
    expect(texto).toContain("Integraciones");
    expect(texto).not.toContain("en un rato");
  });
});
