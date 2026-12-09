import { describe, expect, it } from "vitest";
import { botonesCoordinacion, cuandoTexto, leerBotonPunto, tarjetaCoordinacion, textoConfirmadoAlCliente } from "./coordinacion-puro";

// Jueves 10/12/2026 a las 17 h de Buenos Aires (UTC−3).
const JUEVES_17 = new Date("2026-12-10T20:00:00.000Z");
const PUNTO = { nombre: "Lavalle 525", direccion: "Lavalle 525", localidad: "Rosario" };

describe("cuandoTexto", () => {
  it("día, fecha y hora de Buenos Aires; los minutos sólo si no es en punto", () => {
    expect(cuandoTexto(JUEVES_17)).toBe("el jueves 10/12 a las 17 h");
    expect(cuandoTexto(new Date("2026-12-12T11:30:00.000Z"))).toBe("el sábado 12/12 a las 8:30 h");
  });
});

describe("tarjetaCoordinacion", () => {
  it("la tarjeta de una entrega, como en el diseño", () => {
    const c = { tipo: "ENTREGA" as const, inicio: JUEVES_17, nombreCliente: "María Gómez", detalle: "3 VHS y 1 DVD" };
    expect(tarjetaCoordinacion(c, PUNTO)).toBe("📼 Entrega en Lavalle 525\nMaría Gómez · 3 VHS y 1 DVD\nQuiere ir el jueves 10/12 a las 17 h");
  });

  it("escapa el HTML de lo que escribió el cliente y nombra el envío por Uber y el retiro", () => {
    const uber = tarjetaCoordinacion({ tipo: "ENVIO_UBER", inicio: JUEVES_17, nombreCliente: "Ana <b>", detalle: "2 VHS & 1 CD" }, PUNTO);
    expect(uber).toContain("Envío por Uber a Lavalle 525");
    expect(uber).toContain("Ana &lt;b&gt; · 2 VHS &amp; 1 CD");
    expect(uber).toContain("Lo manda el jueves 10/12 a las 17 h");
    const retiro = tarjetaCoordinacion({ tipo: "RETIRO", inicio: JUEVES_17, nombreCliente: "Ana", detalle: "" }, PUNTO);
    expect(retiro.split("\n")).toEqual(["📼 Retiro en Lavalle 525", "Ana", "Quiere ir el jueves 10/12 a las 17 h"]);
  });
});

describe("botones", () => {
  it("tres botones con el id; ida y vuelta, y nunca más de 64 caracteres", () => {
    const id = "c".repeat(30);
    const teclado = botonesCoordinacion(id);
    const datos = teclado.inline_keyboard.flat().map((b) => ("callback_data" in b ? b.callback_data : ""));
    expect(teclado.inline_keyboard.flat().map((b) => b.text)).toEqual(["Sí, puede", "Otro horario", "Ese día no"]);
    expect(datos).toEqual([`pr:si:${id}`, `pr:otro:${id}`, `pr:no:${id}`]);
    expect(datos.every((d) => d.length <= 64)).toBe(true);
    expect(datos.map(leerBotonPunto)).toEqual([
      { accion: "si", id },
      { accion: "otro", id },
      { accion: "no", id },
    ]);
  });

  it("lo que no es un botón del punto da null", () => {
    expect(leerBotonPunto("bj:r:ckchat0000000001")).toBeNull();
    expect(leerBotonPunto("pr:tal-vez:ckcoordinacion01")).toBeNull();
    expect(leerBotonPunto("pr:si:")).toBeNull();
    expect(leerBotonPunto("pr:si:ck coordinacion")).toBeNull();
  });
});

describe("textoConfirmadoAlCliente", () => {
  it("con la dirección y la localidad del punto", () => {
    expect(textoConfirmadoAlCliente("ENTREGA", JUEVES_17, PUNTO)).toBe("¡Listo! Te esperamos el jueves 10/12 a las 17 h en Lavalle 525, Rosario.");
    expect(textoConfirmadoAlCliente("ENVIO_UBER", JUEVES_17, { ...PUNTO, localidad: "" })).toBe("¡Listo! Lo recibimos el jueves 10/12 a las 17 h en Lavalle 525.");
  });
});
