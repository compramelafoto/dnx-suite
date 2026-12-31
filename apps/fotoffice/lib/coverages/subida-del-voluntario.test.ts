import { describe, expect, it } from "vitest";
import {
  claveDeSubida,
  decidirMostrarSubida,
  enlaceDeSubida,
} from "./subida-del-voluntario";

describe("claveDeSubida", () => {
  it("devuelve algo largo, en minúsculas y números", () => {
    const clave = claveDeSubida();
    expect(clave).toMatch(/^[a-z0-9]{16}$/);
  });

  it("no repite la misma clave dos veces seguidas", () => {
    const vistas = new Set(Array.from({ length: 50 }, () => claveDeSubida()));
    expect(vistas.size).toBe(50);
  });
});

describe("enlaceDeSubida", () => {
  it("arma la dirección de subida de invitados de SmugMug", () => {
    expect(
      enlaceDeSubida({ nickName: "fotopositiva", albumKey: "FTRJTb", uploadKey: "abc123" }),
    ).toBe("https://fotopositiva.smugmug.com/upload/FTRJTb/abc123");
  });

  it("no inventa una dirección cuando falta la clave de subida", () => {
    expect(
      enlaceDeSubida({ nickName: "fotopositiva", albumKey: "FTRJTb", uploadKey: null }),
    ).toBeNull();
  });

  it("no inventa una dirección cuando falta el álbum", () => {
    expect(
      enlaceDeSubida({ nickName: "fotopositiva", albumKey: null, uploadKey: "abc123" }),
    ).toBeNull();
  });

  it("no inventa una dirección cuando falta el nombre de la cuenta", () => {
    expect(enlaceDeSubida({ nickName: "", albumKey: "FTRJTb", uploadKey: "abc123" })).toBeNull();
  });

  it("escapa lo que podría romper la dirección", () => {
    expect(
      enlaceDeSubida({ nickName: "foto positiva", albumKey: "a/b", uploadKey: "x y" }),
    ).toBe("https://foto%20positiva.smugmug.com/upload/a%2Fb/x%20y");
  });
});

describe("decidirMostrarSubida", () => {
  const base = {
    estadoDeLaAsignacion: "ACEPTADA",
    nickName: "fotopositiva",
    albumKey: "FTRJTb" as string | null,
    uploadKey: "abc123" as string | null,
  };

  it("le muestra el enlace a quien aceptó cubrir", () => {
    expect(decidirMostrarSubida(base)).toEqual({
      mostrar: true,
      enlace: "https://fotopositiva.smugmug.com/upload/FTRJTb/abc123",
    });
  });

  for (const estado of ["CONFIRMADA", "CUMPLIDA"]) {
    it(`también se lo muestra cuando la asignación está ${estado}`, () => {
      const r = decidirMostrarSubida({ ...base, estadoDeLaAsignacion: estado });
      expect(r.mostrar).toBe(true);
    });
  }

  for (const estado of ["PROPUESTA", "CANCELADA", "RECHAZADA", "REEMPLAZADA"]) {
    it(`no se lo muestra a quien está ${estado}: no va a cubrir el evento`, () => {
      expect(decidirMostrarSubida({ ...base, estadoDeLaAsignacion: estado })).toEqual({
        mostrar: false,
        motivo: "NO_ESTA_CUBRIENDO",
      });
    });
  }

  it("no lo muestra cuando la cobertura todavía no tiene álbum", () => {
    expect(decidirMostrarSubida({ ...base, albumKey: null })).toEqual({
      mostrar: false,
      motivo: "SIN_ALBUM",
    });
  });

  it("no lo muestra cuando el álbum no tiene clave de subida", () => {
    expect(decidirMostrarSubida({ ...base, uploadKey: null })).toEqual({
      mostrar: false,
      motivo: "SIN_CLAVE_DE_SUBIDA",
    });
  });

  it("mira primero si está cubriendo: a quien se dio de baja no le dice nada del álbum", () => {
    expect(
      decidirMostrarSubida({ ...base, estadoDeLaAsignacion: "CANCELADA", albumKey: null }),
    ).toEqual({ mostrar: false, motivo: "NO_ESTA_CUBRIENDO" });
  });
});
