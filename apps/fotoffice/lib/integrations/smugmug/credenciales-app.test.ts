import { describe, expect, it } from "vitest";
import { leerCredencialesDeLaApp } from "./credenciales-app";

describe("leerCredencialesDeLaApp", () => {
  it("devuelve las dos mitades cuando están", () => {
    expect(
      leerCredencialesDeLaApp({
        SMUGMUG_API_KEY: " clave ",
        SMUGMUG_API_SECRET: " secreto ",
      } as NodeJS.ProcessEnv),
    ).toEqual({ consumerKey: "clave", consumerSecret: "secreto" });
  });

  it("sin el secreto no hay nada: con la clave sola no se puede firmar", () => {
    expect(
      leerCredencialesDeLaApp({ SMUGMUG_API_KEY: "clave" } as NodeJS.ProcessEnv),
    ).toBeNull();
  });

  it("sin la clave tampoco", () => {
    expect(
      leerCredencialesDeLaApp({ SMUGMUG_API_SECRET: "secreto" } as NodeJS.ProcessEnv),
    ).toBeNull();
  });

  it("vacías cuentan como ausentes", () => {
    expect(
      leerCredencialesDeLaApp({
        SMUGMUG_API_KEY: "   ",
        SMUGMUG_API_SECRET: "secreto",
      } as NodeJS.ProcessEnv),
    ).toBeNull();
  });
});
