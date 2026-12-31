import { describe, expect, it } from "vitest";
import { enHorarioDeEnvio, MARCA_RECORDATORIO, momentoDelSeguimiento, textoDelRecordatorio, tocaRecordar, tocaSeguimientoDeEvento } from "./recordatorio-pago";

const AHORA = new Date("2026-10-29T15:00:00Z");
const hace = (horas: number) => new Date(AHORA.getTime() - horas * 3_600_000);

// Hora de Argentina (UTC−3) → Date.
const ar = (iso: string) => new Date(`${iso}-03:00`);

describe("tocaRecordar (pago y consultas: entre las 20 y las 23:30 h, sólo de 8 a 20 h)", () => {
  it("de día, entre las 20 y las 23:30 h desde el último mensaje del cliente", () => {
    const u = ar("2026-11-20T14:00:00"); // ideal: 10:00 del día siguiente
    expect(tocaRecordar(u, ar("2026-11-21T09:45:00"))).toBe(false);
    expect(tocaRecordar(u, ar("2026-11-21T10:00:00"))).toBe(true);
    expect(tocaRecordar(u, ar("2026-11-21T13:00:00"))).toBe(true);
    expect(tocaRecordar(u, ar("2026-11-21T13:45:00"))).toBe(false);
    expect(tocaRecordar(null, ar("2026-11-21T10:00:00"))).toBe(false);
  });
  it("si el tramo cae de noche, sale a las 8 si todavía entra", () => {
    const u = ar("2026-11-20T09:00:00"); // ideal: 05:00; a las 8 van 23 h
    expect(tocaRecordar(u, ar("2026-11-21T05:00:00"))).toBe(false);
    expect(tocaRecordar(u, ar("2026-11-21T07:45:00"))).toBe(false);
    expect(tocaRecordar(u, ar("2026-11-21T08:00:00"))).toBe(true);
  });
  it("si todo el tramo cae de noche, sale la tarde anterior, antes de las 20", () => {
    const u = ar("2026-11-20T02:00:00"); // ideal: 22:00 del mismo día; a las 8 del otro ya cerró
    expect(tocaRecordar(u, ar("2026-11-20T19:15:00"))).toBe(false);
    expect(tocaRecordar(u, ar("2026-11-20T19:30:00"))).toBe(true);
    expect(tocaRecordar(u, ar("2026-11-20T20:00:00"))).toBe(false);
    expect(tocaRecordar(u, ar("2026-11-20T22:00:00"))).toBe(false);
  });
});

describe("momentoDelSeguimiento (22 h después del último mensaje, de 8 a 20 h, sin pasar las 24 h)", () => {
  it("si a las 22 h cae en horario, sale a las 22 h", () => {
    expect(momentoDelSeguimiento(ar("2026-11-20T12:00:00"))).toEqual(ar("2026-11-21T10:00:00"));
    expect(momentoDelSeguimiento(ar("2026-11-20T21:30:00"))).toEqual(ar("2026-11-21T19:30:00"));
  });
  it("si a las 22 h es de madrugada pero abre (8 h) antes de las 24 h, sale a las 8", () => {
    // 22 h después = 07:00; 23 h = 08:00.
    expect(momentoDelSeguimiento(ar("2026-11-20T09:00:00"))).toEqual(ar("2026-11-21T08:00:00"));
    // 22 h después = 06:30; a las 8 van 23,5 h: todavía entra.
    expect(momentoDelSeguimiento(ar("2026-11-20T08:30:00"))).toEqual(ar("2026-11-21T08:00:00"));
  });
  it("si todo el final de la ventana cae de noche, sale la tarde anterior antes de las 20", () => {
    // 22 h después = 20:30 (fuera de horario) y la ventana cierra a las 22:30: sale a las 19:30.
    expect(momentoDelSeguimiento(ar("2026-11-20T22:30:00"))).toEqual(ar("2026-11-21T19:30:00"));
    // 22 h después = 03:00: sale a las 19:30 del mismo día del mensaje.
    expect(momentoDelSeguimiento(ar("2026-11-20T05:00:00"))).toEqual(ar("2026-11-20T19:30:00"));
  });
});

describe("tocaSeguimientoDeEvento", () => {
  it("sale desde el momento elegido, sólo de 8 a 20 h y nunca pasadas las 23:45 h", () => {
    const u = ar("2026-11-20T12:00:00");
    expect(tocaSeguimientoDeEvento(u, ar("2026-11-21T09:45:00"))).toBe(false);
    expect(tocaSeguimientoDeEvento(u, ar("2026-11-21T10:00:00"))).toBe(true);
    expect(tocaSeguimientoDeEvento(u, ar("2026-11-21T11:30:00"))).toBe(true);
    expect(tocaSeguimientoDeEvento(u, ar("2026-11-21T12:00:00"))).toBe(false);
    const noche = ar("2026-11-20T05:00:00");
    expect(tocaSeguimientoDeEvento(noche, ar("2026-11-20T19:15:00"))).toBe(false);
    expect(tocaSeguimientoDeEvento(noche, ar("2026-11-20T19:30:00"))).toBe(true);
    expect(tocaSeguimientoDeEvento(noche, ar("2026-11-20T19:45:00"))).toBe(true);
    expect(tocaSeguimientoDeEvento(noche, ar("2026-11-20T20:00:00"))).toBe(false);
    expect(tocaSeguimientoDeEvento(null, ar("2026-11-21T10:00:00"))).toBe(false);
  });
  it("nunca de 20 a 8 h, cualquier día", () => {
    expect(enHorarioDeEnvio(ar("2026-11-20T07:59:00"))).toBe(false);
    expect(enHorarioDeEnvio(ar("2026-11-20T08:00:00"))).toBe(true);
    expect(enHorarioDeEnvio(ar("2026-11-20T19:59:00"))).toBe(true);
    expect(enHorarioDeEnvio(ar("2026-11-20T20:00:00"))).toBe(false);
    expect(enHorarioDeEnvio(ar("2026-11-22T21:00:00"))).toBe(false); // domingo
    expect(enHorarioDeEnvio(ar("2026-11-22T10:00:00"))).toBe(true); // domingo
  });
});

describe("textoDelRecordatorio", () => {
  it("pedido del catálogo: el número, lo que falta pagar y el enlace", () => {
    const t = textoDelRecordatorio("Daniel Cuart", { tipo: "PEDIDO", numero: "2026-0042", aPagar: 43000, url: "https://fotoffice.com/p/tok", creado: AHORA });
    expect(t).toContain("¡Hola Daniel!");
    expect(t).toContain("2026-0042");
    expect(t).toContain("43.000");
    expect(t).toContain("https://fotoffice.com/p/tok");
  });

  it("copias: ofrece mandar el enlace de nuevo (el de Mercado Pago no se guarda)", () => {
    const t = textoDelRecordatorio(null, { tipo: "IMPRESION", numero: 12, aPagar: 5000, creado: AHORA });
    expect(t.startsWith("¡Hola!")).toBe(true);
    expect(t).toContain("N° 12");
    expect(t).toContain("5.000");
    expect(t).toContain("enlace");
  });

  it("si el estudio cobra por transferencia, no manda el link: pide el comprobante y ofrece los datos", () => {
    const t = textoDelRecordatorio("Lucía", { tipo: "PEDIDO", numero: "2026-0042", aPagar: 43000, url: "https://fotoffice.com/p/tok", creado: AHORA }, true);
    expect(t).not.toContain("https://");
    expect(t).toContain("comprobante");
    expect(t).toContain("datos para transferir");
    expect(textoDelRecordatorio(null, { tipo: "IMPRESION", numero: 12, aPagar: 5000, creado: AHORA }, true)).not.toContain("enlace");
  });

  it("la marca del chat dice qué pedido se recordó", () => {
    expect(MARCA_RECORDATORIO).toBe("Recordatorio de pago enviado");
  });
});
