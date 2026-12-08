import { beforeEach, describe, expect, it, vi } from "vitest";

const send = vi.fn(async () => ({}));
const firmar = vi.fn(async () => "https://firmada.example/x");
vi.mock("@/lib/ficha/adjuntos-r2", () => ({ clienteR2Privado: () => ({ send }), bucketR2Privado: () => "bucket-test" }));
vi.mock("@aws-sdk/s3-request-presigner", () => ({ getSignedUrl: (...a: unknown[]) => (firmar as (...x: unknown[]) => Promise<string>)(...a) }));

import { claveHistoria, guardarHistoria, urlFirmadaHistoria } from "./almacen-historias";

beforeEach(() => { send.mockClear(); firmar.mockClear(); });

describe("claveHistoria", () => {
  it("arma historias/{ws}/{id}.{ext}", () => {
    expect(claveHistoria("ws1", "h1", "jpg")).toBe("historias/ws1/h1.jpg");
    expect(claveHistoria("ws1", "h1", "mp4")).toBe("historias/ws1/h1.mp4");
  });
  it("rechaza ids con / o ..", () => {
    expect(() => claveHistoria("a/b", "h", "jpg")).toThrow();
    expect(() => claveHistoria("ws", "..", "jpg")).toThrow();
    expect(() => claveHistoria("", "h", "jpg")).toThrow();
  });
});

describe("guardarHistoria", () => {
  it("sube con PutObject al bucket privado", async () => {
    await guardarHistoria("historias/ws/h.jpg", Buffer.from("abc"), "image/jpeg");
    expect(send).toHaveBeenCalledTimes(1);
    const input = (send.mock.calls[0] as unknown as [{ input: Record<string, unknown> }])[0].input;
    expect(input).toMatchObject({ Bucket: "bucket-test", Key: "historias/ws/h.jpg", ContentType: "image/jpeg", ContentLength: 3 });
  });
  it("rechaza claves fuera de historias/", async () => {
    await expect(guardarHistoria("galerias/x.jpg", Buffer.from("a"), "image/jpeg")).rejects.toThrow();
  });
});

describe("urlFirmadaHistoria", () => {
  it("firma 3600 s por defecto", async () => {
    expect(await urlFirmadaHistoria("historias/ws/h.jpg")).toBe("https://firmada.example/x");
    expect((firmar.mock.calls[0] as unknown[])[2]).toEqual({ expiresIn: 3600 });
  });
});
