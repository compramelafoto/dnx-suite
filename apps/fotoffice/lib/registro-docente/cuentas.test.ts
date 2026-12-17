import { describe, expect, it } from "vitest";
import {
  ALFABETO_CODIGO,
  decodificarParametro,
  estadoCuenta,
  estadoInvitacion,
  esCorreoValido,
  generarCodigoCurso,
  normalizarCodigo,
  normalizarCorreo,
  venceInvitacion,
} from "./cuentas";

const AHORA = new Date("2027-03-10T12:00:00Z");
const ANTES = new Date("2027-03-01T12:00:00Z");
const DESPUES = new Date("2027-03-20T12:00:00Z");

describe("correo", () => {
  it("normaliza espacios y mayúsculas", () => {
    expect(normalizarCorreo(" Lucia.Gomez@Gmail.com ")).toBe("lucia.gomez@gmail.com");
  });
  it("valida la forma básica", () => {
    expect(esCorreoValido("a@b.co")).toBe(true);
    expect(esCorreoValido("lucia")).toBe(false);
  });
});

describe("estadoInvitacion", () => {
  it("aceptada gana aunque esté vencida", () => {
    expect(estadoInvitacion({ acceptedAt: ANTES, revokedAt: null, expiresAt: ANTES }, AHORA)).toBe("ACEPTADA");
  });
  it("revocada", () => {
    expect(estadoInvitacion({ acceptedAt: null, revokedAt: ANTES, expiresAt: DESPUES }, AHORA)).toBe("REVOCADA");
  });
  it("vencida", () => {
    expect(estadoInvitacion({ acceptedAt: null, revokedAt: null, expiresAt: ANTES }, AHORA)).toBe("VENCIDA");
  });
  it("pendiente", () => {
    expect(estadoInvitacion({ acceptedAt: null, revokedAt: null, expiresAt: DESPUES }, AHORA)).toBe("PENDIENTE");
  });
});

describe("venceInvitacion", () => {
  it("suma 14 días", () => {
    expect(venceInvitacion(new Date("2027-03-01T12:00:00Z")).toISOString()).toBe("2027-03-15T12:00:00.000Z");
  });
});

describe("código de curso", () => {
  it("con azar fijo en 0 da el primer carácter repetido", () => {
    expect(generarCodigoCurso(() => 0)).toBe("AAAAAA");
  });
  it("al azar: 6 caracteres del alfabeto", () => {
    const azar = (n: number) => Math.floor(Math.random() * n);
    for (let i = 0; i < 200; i++) {
      const c = generarCodigoCurso(azar);
      expect(c).toHaveLength(6);
      for (const ch of c) expect(ALFABETO_CODIGO).toContain(ch);
    }
  });
  it("normaliza espacios, guiones y minúsculas", () => {
    expect(normalizarCodigo(" abc-23k ")).toBe("ABC23K");
  });
  it("rechaza caracteres fuera del alfabeto o largo incorrecto", () => {
    expect(normalizarCodigo("ABC1O0")).toBeNull();
    expect(normalizarCodigo("ABC23")).toBeNull();
  });
});

describe("estadoCuenta", () => {
  const vigente = { acceptedAt: null, revokedAt: null, expiresAt: DESPUES, sentAt: ANTES, sendFailedAt: null };
  it("vinculado aunque no tenga correo", () => {
    expect(estadoCuenta({ email: null, userId: 5, ultimaInvitacion: null }, AHORA)).toBe("VINCULADO");
  });
  it("sin correo", () => {
    expect(estadoCuenta({ email: null, userId: null, ultimaInvitacion: null }, AHORA)).toBe("SIN_CORREO");
  });
  it("con correo y sin invitación", () => {
    expect(estadoCuenta({ email: "a@b.co", userId: null, ultimaInvitacion: null }, AHORA)).toBe("SIN_INVITAR");
  });
  it("invitado", () => {
    expect(estadoCuenta({ email: "a@b.co", userId: null, ultimaInvitacion: vigente }, AHORA)).toBe("INVITADO");
  });
  it("envío fallido", () => {
    expect(
      estadoCuenta(
        { email: "a@b.co", userId: null, ultimaInvitacion: { ...vigente, sentAt: null, sendFailedAt: ANTES } },
        AHORA,
      ),
    ).toBe("ENVIO_FALLIDO");
  });
  it("invitación vencida", () => {
    expect(
      estadoCuenta({ email: "a@b.co", userId: null, ultimaInvitacion: { ...vigente, expiresAt: ANTES } }, AHORA),
    ).toBe("INVITACION_VENCIDA");
  });
  it("invitación revocada vuelve a sin invitar", () => {
    expect(
      estadoCuenta({ email: "a@b.co", userId: null, ultimaInvitacion: { ...vigente, revokedAt: ANTES } }, AHORA),
    ).toBe("SIN_INVITAR");
  });
});

describe("decodificarParametro", () => {
  it("decodifica un parámetro bien formado", () => {
    expect(decodificarParametro("abc%2Ddef")).toBe("abc-def");
    expect(decodificarParametro("ABC234")).toBe("ABC234");
  });

  it("un `%` roto da cadena vacía en vez de lanzar", () => {
    expect(decodificarParametro("%E0%A4%A")).toBe("");
    expect(decodificarParametro("%")).toBe("");
  });
});
