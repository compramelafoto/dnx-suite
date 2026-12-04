import { describe, expect, it } from "vitest";
import { dictaminar, type Controles } from "./decision";

const bien: Controles = {
  datos: { dni: "30123456", apellido: "PEREZ", nombre: "JUAN", sexo: "M", nacimiento: "1985-03-15" },
  numeroImpreso: true,
  carasEnDni: 1,
  carasEnFrente: 1,
  similitudDni: 97,
  gestos: [
    { gesto: "izquierda", caras: 1, similitud: 99, yaw: -32, ojosAbiertos: true, confianzaOjos: 95 },
    { gesto: "derecha", caras: 1, similitud: 98, yaw: 29, ojosAbiertos: true, confianzaOjos: 95 },
    { gesto: "parpadeo", caras: 1, similitud: 99, yaw: 2, ojosAbiertos: false, confianzaOjos: 88 },
  ],
};

const conGesto = (gesto: string, cambios: object): Controles => ({
  ...bien,
  gestos: bien.gestos.map((g) => (g.gesto === gesto ? { ...g, ...cambios } : g)),
});

describe("dictaminar", () => {
  it("aprueba cuando todo coincide", () => {
    expect(dictaminar(bien)).toEqual({ resultado: "aprobada" });
  });
  it("rechaza si la cara claramente no es la del DNI", () => {
    expect(dictaminar({ ...bien, similitudDni: 40 })).toEqual({ resultado: "rechazada", motivo: "CARA_NO_COINCIDE" });
  });
  it("manda a revisión un parecido intermedio", () => {
    expect(dictaminar({ ...bien, similitudDni: 80 })).toMatchObject({ resultado: "revision" });
  });
  it("manda a revisión si el código no se leyó (número cargado a mano)", () => {
    expect(dictaminar({ ...bien, datos: null })).toMatchObject({ resultado: "revision" });
  });
  it("manda a revisión si el número del código no está impreso en la foto", () => {
    expect(dictaminar({ ...bien, numeroImpreso: false })).toMatchObject({ resultado: "revision" });
  });
  it("una foto impresa que no gira: revisión", () => {
    expect(dictaminar(conGesto("izquierda", { yaw: 3 }))).toMatchObject({ resultado: "revision" });
  });
  it("girar dos veces para el mismo lado no cuenta", () => {
    expect(dictaminar(conGesto("derecha", { yaw: -25 }))).toMatchObject({ resultado: "revision" });
  });
  it("si no cerró los ojos en el parpadeo: revisión", () => {
    expect(dictaminar(conGesto("parpadeo", { ojosAbiertos: true }))).toMatchObject({ resultado: "revision" });
  });
  it("otra persona en un gesto: revisión", () => {
    expect(dictaminar(conGesto("derecha", { similitud: 50 }))).toMatchObject({ resultado: "revision" });
  });
  it("dos caras en la foto de frente no se rechazan solas: revisión", () => {
    expect(dictaminar({ ...bien, carasEnFrente: 2, similitudDni: 30 })).toMatchObject({ resultado: "revision" });
  });
  it("falta un gesto: revisión", () => {
    expect(dictaminar({ ...bien, gestos: bien.gestos.slice(0, 2) })).toMatchObject({ resultado: "revision" });
  });
});
