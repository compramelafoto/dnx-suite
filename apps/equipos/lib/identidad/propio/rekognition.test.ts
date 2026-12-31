import { describe, expect, it } from "vitest";
import { firmarPedido, numeroEnTexto } from "./rekognition";

describe("firmarPedido", () => {
  it("arma la firma V4 con la fecha, el alcance y los encabezados correctos", () => {
    const h = firmarPedido({
      cuerpo: "{}",
      operacion: "DetectFaces",
      cred: { accessKeyId: "AKIDEXAMPLE", secretAccessKey: "secreto", region: "us-east-1" },
      ahora: new Date("2026-11-28T20:30:05.123Z"),
    });
    expect(h["x-amz-date"]).toBe("20261128T203005Z");
    expect(h["x-amz-target"]).toBe("RekognitionService.DetectFaces");
    expect(h.authorization).toMatch(
      /^AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE\/20261128\/us-east-1\/rekognition\/aws4_request, SignedHeaders=content-type;host;x-amz-date;x-amz-target, Signature=[0-9a-f]{64}$/,
    );
  });
  it("cambia la firma si cambia el cuerpo", () => {
    const base = {
      operacion: "DetectFaces",
      cred: { accessKeyId: "A", secretAccessKey: "s", region: "us-east-1" },
      ahora: new Date("2026-11-28T20:30:05Z"),
    };
    expect(firmarPedido({ ...base, cuerpo: "{}" }).authorization).not.toBe(
      firmarPedido({ ...base, cuerpo: '{"a":1}' }).authorization,
    );
  });
});

describe("numeroEnTexto", () => {
  it("encuentra el número con o sin puntos", () => {
    expect(numeroEnTexto("30123456", "DOCUMENTO 30.123.456 APELLIDO PEREZ")).toBe(true);
    expect(numeroEnTexto("30123456", "DOCUMENTO 30 123 456")).toBe(true);
    expect(numeroEnTexto("30123456", "DOCUMENTO 30.123.457")).toBe(false);
  });
});
