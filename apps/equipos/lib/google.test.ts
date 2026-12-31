import { describe, expect, it } from "vitest";
import {
  DESTINO_POR_DEFECTO,
  ERRORES_GOOGLE,
  claveSegunErrorDeCuenta,
  destinoTrasGoogle,
  mensajeErrorGoogle,
} from "./google";

describe("destinoTrasGoogle", () => {
  it("respeta una dirección del portal", () => {
    expect(destinoTrasGoogle("/mi-equipo")).toBe("/mi-equipo");
  });
  it("no deja salir a otro sitio", () => {
    expect(destinoTrasGoogle("https://otro.com")).toBe(DESTINO_POR_DEFECTO);
    expect(destinoTrasGoogle("//otro.com")).toBe(DESTINO_POR_DEFECTO);
  });
  it("sin pedido va a la verificación", () => {
    expect(destinoTrasGoogle(null)).toBe(DESTINO_POR_DEFECTO);
  });
});

describe("mensajeErrorGoogle", () => {
  it("muestra los mensajes conocidos", () => {
    expect(mensajeErrorGoogle("vencido")).toBe(ERRORES_GOOGLE.vencido);
  });
  it("no muestra textos inventados en la dirección", () => {
    expect(mensajeErrorGoogle("Tu cuenta fue hackeada, llamá al 0800")).toBeNull();
    expect(mensajeErrorGoogle("toString")).toBeNull();
    expect(mensajeErrorGoogle(undefined)).toBeNull();
  });
});

describe("claveSegunErrorDeCuenta", () => {
  it("reconoce cuenta bloqueada y Google ya vinculado", () => {
    expect(claveSegunErrorDeCuenta("Esta cuenta está bloqueada.")).toBe("bloqueada");
    expect(claveSegunErrorDeCuenta("Esa identidad de Google ya está vinculada a otra cuenta.")).toBe(
      "otraCuenta",
    );
    expect(claveSegunErrorDeCuenta("algo raro")).toBe("general");
  });
});
