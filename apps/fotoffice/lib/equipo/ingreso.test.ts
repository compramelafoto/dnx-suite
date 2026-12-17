import { describe, expect, it } from "vitest";
import {
  demoraFrenteAlHorario,
  instruccionAccesoDirecto,
  leerMarcaDeEncendido,
  llegadaDelDia,
  primeraSenal,
  valorDeCookie,
} from "./ingreso";

/** 14/12/2026 08:58 en hora argentina (11:58 UTC). */
const ahora = new Date("2026-12-14T11:58:00Z");
const windows = new Date("2026-12-14T11:52:00Z"); // 8:52 argentina

describe("valorDeCookie", () => {
  it("guarda la hora de Windows y la de ahora", () => {
    expect(valorDeCookie(String(windows.getTime()), ahora)).toBe(`${windows.getTime()}.${ahora.getTime()}`);
  });

  it("rechaza horas mal escritas, futuras o de hace más de una jornada", () => {
    expect(valorDeCookie(null, ahora)).toBeNull();
    expect(valorDeCookie("abc", ahora)).toBeNull();
    expect(valorDeCookie(String(ahora.getTime() + 60 * 60 * 1000), ahora)).toBeNull();
    expect(valorDeCookie(String(ahora.getTime() - 20 * 60 * 60 * 1000), ahora)).toBeNull();
  });

  it("tolera unos minutos de reloj corrido en la computadora", () => {
    expect(valorDeCookie(String(ahora.getTime() + 3 * 60 * 1000), ahora)).not.toBeNull();
  });
});

describe("leerMarcaDeEncendido", () => {
  it("devuelve las dos horas si son de hoy", () => {
    const valor = valorDeCookie(String(windows.getTime()), ahora)!;
    const despues = new Date(ahora.getTime() + 2 * 60 * 1000);
    expect(leerMarcaDeEncendido(valor, despues)).toEqual({ windowsAt: windows, paginaAt: ahora });
  });

  it("ignora la cookie de ayer", () => {
    const valor = valorDeCookie(String(windows.getTime()), ahora)!;
    // 15/12 a las 1:00 argentina: la cookie sigue viva pero es del día anterior.
    expect(leerMarcaDeEncendido(valor, new Date("2026-12-15T04:00:00Z"))).toBeNull();
  });

  it("ignora valores sin sentido", () => {
    expect(leerMarcaDeEncendido(undefined, ahora)).toBeNull();
    expect(leerMarcaDeEncendido("basura", ahora)).toBeNull();
    // Windows dos horas después de abrir la página.
    expect(leerMarcaDeEncendido(`${ahora.getTime() + 2 * 3600_000}.${ahora.getTime()}`, ahora)).toBeNull();
  });
});

describe("llegada del día", () => {
  const l = llegadaDelDia("2026-12-14", {
    windowsAt: windows,
    paginaAt: ahora,
    sesionAt: new Date("2026-12-14T12:01:00Z"),
    panelAt: new Date("2026-12-14T12:01:30Z"),
  });

  it("pasa cada hora a minutos del día argentino", () => {
    expect(l).toEqual({ windowsMin: 532, paginaMin: 538, sesionMin: 541, panelMin: 541 });
  });

  it("toma la señal más temprana y la compara con la hora de entrada", () => {
    expect(primeraSenal(l)).toBe(532);
    expect(demoraFrenteAlHorario(l, 8 * 60)).toBe(52);
    expect(demoraFrenteAlHorario(l, 9 * 60)).toBe(0);
    expect(demoraFrenteAlHorario(l, null)).toBeNull();
  });

  it("sin el acceso directo, usa la sesión o el panel", () => {
    const sinWindows = llegadaDelDia("2026-12-14", { panelAt: new Date("2026-12-14T11:10:00Z") });
    expect(primeraSenal(sinWindows)).toBe(490);
  });
});

describe("instruccionAccesoDirecto", () => {
  it("abre la ruta de encendido del sitio con la hora de la computadora", () => {
    const t = instruccionAccesoDirecto("https://fotoffice.com/");
    expect(t).toContain("https://fotoffice.com/api/equipo/encendido?w=");
    expect(t).toContain("ToUnixTimeMilliseconds()");
    expect(t).toMatch(/^powershell /);
  });
});
