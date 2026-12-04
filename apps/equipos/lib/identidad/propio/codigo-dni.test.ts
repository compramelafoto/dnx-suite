import { describe, expect, it } from "vitest";
import { leerCodigoDni, nombreLegal } from "./codigo-dni";

describe("leerCodigoDni", () => {
  it("lee el DNI tarjeta (código en el frente)", () => {
    expect(leerCodigoDni("00500286618@PEREZ@JUAN CARLOS@M@30123456@A@15/03/1985@20/06/2016@200")).toEqual({
      dni: "30123456",
      apellido: "PEREZ",
      nombre: "JUAN CARLOS",
      sexo: "M",
      nacimiento: "1985-03-15",
    });
  });
  it("lee el DNI anterior (código al dorso)", () => {
    expect(
      leerCodigoDni("@7123456    @A@1@GOMEZ@ANA MARIA@ARGENTINA@01/02/1960@F@20/06/2010@00012345678@7000 @"),
    ).toEqual({ dni: "7123456", apellido: "GOMEZ", nombre: "ANA MARIA", sexo: "F", nacimiento: "1960-02-01" });
  });
  it("descarta textos que no son un DNI", () => {
    expect(leerCodigoDni("https://ejemplo.com")).toBeNull();
    expect(leerCodigoDni("1@2@3")).toBeNull();
    expect(leerCodigoDni("00500286618@PEREZ@JUAN@M@301234@A@15/03/1985@20/06/2016@200")).toBeNull();
    expect(leerCodigoDni("00500286618@PEREZ@JUAN@M@30123456@A@31/02/1985@20/06/2016@200")).toBeNull();
    expect(leerCodigoDni("00500286618@PEREZ@JUAN@Z@30123456@A@15/03/1985@20/06/2016@200")).toBeNull();
    expect(leerCodigoDni(null)).toBeNull();
  });
});

describe("nombreLegal", () => {
  it("pone nombre y apellido con mayúscula inicial", () => {
    expect(nombreLegal({ apellido: "PÉREZ GARCÍA", nombre: "JUAN CARLOS" })).toBe("Juan Carlos Pérez García");
  });
});
