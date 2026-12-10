import { describe, expect, test } from "vitest";

import { tokenDeGaleriaCliente } from "@/lib/galerias/enlace";
import {
  hashDeToken,
  rutaDeEntrega,
  tokenDeAccesoAGaleria,
  urlDeEntrega,
} from "./galeria-enlace";

const FECHA = new Date("2026-12-09T10:00:00Z");
const CLAVE = "clave-de-prueba";

describe("tokenDeAccesoAGaleria", () => {
  test("el mismo acceso con la misma fecha da siempre el mismo token", () => {
    const a = tokenDeAccesoAGaleria("acc1", FECHA, CLAVE);
    const b = tokenDeAccesoAGaleria("acc1", FECHA, CLAVE);
    expect(a).toBe(b);
  });

  test("regenerar cambia el token porque cambia la fecha de emisión", () => {
    const a = tokenDeAccesoAGaleria("acc1", FECHA, CLAVE);
    const b = tokenDeAccesoAGaleria("acc1", new Date("2026-12-09T10:00:01Z"), CLAVE);
    expect(a).not.toBe(b);
  });

  test("dos accesos distintos no comparten token", () => {
    expect(tokenDeAccesoAGaleria("acc1", FECHA, CLAVE)).not.toBe(
      tokenDeAccesoAGaleria("acc2", FECHA, CLAVE),
    );
  });

  test("con otra clave, otro token: sin la clave no se adivina", () => {
    expect(tokenDeAccesoAGaleria("acc1", FECHA, CLAVE)).not.toBe(
      tokenDeAccesoAGaleria("acc1", FECHA, "otra-clave"),
    );
  });

  test("un token de galería de cliente no sirve como token de entrega", () => {
    expect(tokenDeAccesoAGaleria("x", FECHA, CLAVE)).not.toBe(
      tokenDeGaleriaCliente("x", FECHA, CLAVE),
    );
  });

  test("el token no lleva adentro el id del acceso", () => {
    expect(tokenDeAccesoAGaleria("acc1", FECHA, CLAVE)).not.toContain("acc1");
  });

  test("en la base va el hash, no el token", () => {
    const token = tokenDeAccesoAGaleria("acc1", FECHA, CLAVE);
    const hash = hashDeToken(token);
    expect(hash).toHaveLength(64);
    expect(hash).not.toBe(token);
  });
});

describe("rutaDeEntrega y urlDeEntrega", () => {
  test("la ruta lleva la institución y el token", () => {
    expect(rutaDeEntrega("foto-positiva", "abc123")).toBe("/entrega/foto-positiva/abc123");
  });

  test("un slug o un token con caracteres raros se escapan", () => {
    expect(rutaDeEntrega("a b", "c/d")).toBe("/entrega/a%20b/c%2Fd");
  });

  test("con dominio propio, la dirección va por ese dominio", () => {
    expect(
      urlDeEntrega({
        customDomain: "fotopositiva.com",
        appOrigin: "https://fotoffice.com",
        slug: "foto-positiva",
        token: "abc",
      }),
    ).toBe("https://fotopositiva.com/entrega/foto-positiva/abc");
  });

  test("sin dominio propio, va bajo el origen de FOTOFFICE", () => {
    expect(
      urlDeEntrega({
        customDomain: null,
        appOrigin: "https://fotoffice.com",
        slug: "foto-positiva",
        token: "abc",
      }),
    ).toBe("https://fotoffice.com/entrega/foto-positiva/abc");
  });

  test("sin slug no hay cómo armarla, y vuelve null en vez de una dirección rota", () => {
    expect(
      urlDeEntrega({
        customDomain: null,
        appOrigin: "https://fotoffice.com",
        slug: null,
        token: "abc",
      }),
    ).toBeNull();
  });
});
