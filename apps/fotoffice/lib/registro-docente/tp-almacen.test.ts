import { beforeEach, describe, expect, it, vi } from "vitest";

const H = vi.hoisted(() => ({ firmar: vi.fn(), send: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@aws-sdk/s3-request-presigner", () => ({ getSignedUrl: H.firmar }));
vi.mock("@aws-sdk/client-s3", () => {
  class Cmd {
    constructor(public input: Record<string, unknown>) {}
  }
  class S3Client {
    constructor(public config: unknown) {}
    send = H.send;
  }
  return {
    S3Client,
    PutObjectCommand: class PutObjectCommand extends Cmd {},
    GetObjectCommand: class GetObjectCommand extends Cmd {},
    HeadObjectCommand: class HeadObjectCommand extends Cmd {},
    DeleteObjectCommand: class DeleteObjectCommand extends Cmd {},
  };
});

process.env.R2_ACCOUNT_ID = "acc";
process.env.R2_ACCESS_KEY_ID = "id";
process.env.R2_SECRET_ACCESS_KEY = "secret";
process.env.R2_ENDPOINT = "https://acc.r2.cloudflarestorage.com";
process.env.R2_BUCKET_NAME = "publico";
process.env.R2_PRIVATE_BUCKET = "privado";

const A = await import("./tp-almacen");
const CLAVE = "registro-docente/tp/tp1/ent1/foto1.jpg";

beforeEach(() => {
  H.firmar.mockReset().mockResolvedValue("https://firmada");
  H.send.mockReset();
});

describe("almacenTpConfigurado", () => {
  it("exige el bucket privado", () => {
    expect(A.almacenTpConfigurado()).toBe(true);
    const antes = process.env.R2_PRIVATE_BUCKET;
    delete process.env.R2_PRIVATE_BUCKET;
    expect(A.almacenTpConfigurado()).toBe(false);
    process.env.R2_PRIVATE_BUCKET = antes;
  });
});

describe("urlSubidaFoto", () => {
  it("PUT al bucket privado, tipo y tamaño fijados, vence en 600", async () => {
    expect(await A.urlSubidaFoto(CLAVE, "image/jpeg", 1234)).toBe("https://firmada");
    const [, cmd, opts] = H.firmar.mock.calls[0];
    expect(cmd.input).toEqual({ Bucket: "privado", Key: CLAVE, ContentType: "image/jpeg", ContentLength: 1234 });
    expect(opts.expiresIn).toBe(600);
    expect([...opts.signableHeaders]).toEqual(["content-type", "content-length"]);
  });
  it("rechaza clave inválida, tipo no permitido o extensión que no coincide, sin firmar", async () => {
    await expect(A.urlSubidaFoto("otra/cosa.jpg", "image/jpeg", 10)).rejects.toThrow();
    await expect(A.urlSubidaFoto("registro-docente/tp/a/b/../c.jpg", "image/jpeg", 10)).rejects.toThrow();
    await expect(A.urlSubidaFoto("registro-docente/tp/a/b/x.pdf", "image/jpeg", 10)).rejects.toThrow();
    await expect(A.urlSubidaFoto(CLAVE, "application/pdf", 10)).rejects.toThrow();
    await expect(A.urlSubidaFoto(CLAVE, "image/png", 10)).rejects.toThrow();
    expect(H.firmar).not.toHaveBeenCalled();
  });
  it("rechaza tamaño cero, negativo o por encima del máximo", async () => {
    await expect(A.urlSubidaFoto(CLAVE, "image/jpeg", 0)).rejects.toThrow();
    await expect(A.urlSubidaFoto(CLAVE, "image/jpeg", -1)).rejects.toThrow();
    await expect(A.urlSubidaFoto(CLAVE, "image/jpeg", 8 * 1024 * 1024 + 1)).rejects.toThrow();
    expect(H.firmar).not.toHaveBeenCalled();
    await A.urlSubidaFoto(CLAVE, "image/jpeg", 8 * 1024 * 1024);
    expect(H.firmar).toHaveBeenCalledTimes(1);
  });
});

describe("urlVistaFoto", () => {
  it("GET al bucket privado, 900 s, inline", async () => {
    await A.urlVistaFoto(CLAVE);
    const [, cmd, opts] = H.firmar.mock.calls[0];
    expect(cmd.input.Bucket).toBe("privado");
    expect(cmd.input.Key).toBe(CLAVE);
    expect(String(cmd.input.ResponseContentDisposition)).toMatch(/^inline/);
    expect(opts.expiresIn).toBe(900);
  });
  it("rechaza claves inválidas", async () => {
    await expect(A.urlVistaFoto("adjuntos/ws1/x")).rejects.toThrow();
    expect(H.firmar).not.toHaveBeenCalled();
  });
});

describe("tamanoFoto / borrarFoto", () => {
  it("HEAD devuelve el tamaño del bucket privado", async () => {
    H.send.mockResolvedValue({ ContentLength: 99 });
    expect(await A.tamanoFoto(CLAVE)).toBe(99);
    expect(H.send.mock.calls[0][0].input).toEqual({ Bucket: "privado", Key: CLAVE });
  });
  it("HEAD de algo que no existe → null; otro error se propaga", async () => {
    H.send.mockRejectedValueOnce({ name: "NotFound", $metadata: { httpStatusCode: 404 } });
    expect(await A.tamanoFoto(CLAVE)).toBeNull();
    H.send.mockRejectedValueOnce(new Error("red"));
    await expect(A.tamanoFoto(CLAVE)).rejects.toThrow("red");
  });
  it("borrar ignora «no encontrado», propaga otros errores y usa el bucket privado", async () => {
    H.send.mockRejectedValueOnce({ name: "NoSuchKey" });
    await expect(A.borrarFoto(CLAVE)).resolves.toBeUndefined();
    expect(H.send.mock.calls[0][0].input).toEqual({ Bucket: "privado", Key: CLAVE });
    H.send.mockRejectedValueOnce(new Error("boom"));
    await expect(A.borrarFoto(CLAVE)).rejects.toThrow("boom");
    await expect(A.borrarFoto("otra/cosa")).rejects.toThrow();
  });
  it("nunca toca el bucket público", () => {
    const todos = [...H.firmar.mock.calls, ...H.send.mock.calls].map((c) => JSON.stringify(c));
    expect(todos.join()).not.toContain("publico");
  });
});

describe("material del TP", () => {
  const MAT = "registro-docente/tp/tp1/material/m1.pdf";
  it("urlSubidaMaterial firma PDF e imágenes hasta 15 MB", async () => {
    await A.urlSubidaMaterial(MAT, "application/pdf", 15 * 1024 * 1024);
    const [, cmd, opts] = H.firmar.mock.calls[0];
    expect(cmd.input).toEqual({ Bucket: "privado", Key: MAT, ContentType: "application/pdf", ContentLength: 15 * 1024 * 1024 });
    expect(opts.expiresIn).toBe(600);
    await A.urlSubidaMaterial("registro-docente/tp/tp1/material/m2.png", "image/png", 10);
    expect(H.firmar).toHaveBeenCalledTimes(2);
  });
  it("rechaza 16 MB, text/html, extensión que no coincide y claves de entrega, sin firmar", async () => {
    await expect(A.urlSubidaMaterial(MAT, "application/pdf", 16 * 1024 * 1024)).rejects.toThrow();
    await expect(A.urlSubidaMaterial(MAT, "text/html", 10)).rejects.toThrow();
    await expect(A.urlSubidaMaterial(MAT, "image/png", 10)).rejects.toThrow();
    await expect(A.urlSubidaMaterial(MAT, "application/pdf", 0)).rejects.toThrow();
    await expect(A.urlSubidaMaterial(CLAVE, "image/jpeg", 10)).rejects.toThrow();
    expect(H.firmar).not.toHaveBeenCalled();
  });
  it("urlVistaMaterial: 900 s, inline, sólo claves de material", async () => {
    await A.urlVistaMaterial(MAT);
    const [, cmd, opts] = H.firmar.mock.calls[0];
    expect(cmd.input.Key).toBe(MAT);
    expect(String(cmd.input.ResponseContentDisposition)).toMatch(/^inline/);
    expect(opts.expiresIn).toBe(900);
    await expect(A.urlVistaMaterial(CLAVE)).rejects.toThrow();
  });
  it("borrarMaterial es idempotente y propaga otros errores", async () => {
    H.send.mockRejectedValueOnce({ name: "NoSuchKey" });
    await expect(A.borrarMaterial(MAT)).resolves.toBeUndefined();
    expect(H.send.mock.calls[0][0].input).toEqual({ Bucket: "privado", Key: MAT });
    H.send.mockRejectedValueOnce(new Error("boom"));
    await expect(A.borrarMaterial(MAT)).rejects.toThrow("boom");
    await expect(A.borrarMaterial(CLAVE)).rejects.toThrow();
  });
  it("leerObjeto lee fotos y material del bucket privado, y nada más", async () => {
    H.send.mockResolvedValue({ Body: { transformToByteArray: async () => new Uint8Array([1, 2, 3]) } });
    expect([...(await A.leerObjeto(MAT))]).toEqual([1, 2, 3]);
    expect([...(await A.leerObjeto(CLAVE))]).toEqual([1, 2, 3]);
    expect(H.send.mock.calls[0][0].input).toEqual({ Bucket: "privado", Key: MAT });
    await expect(A.leerObjeto("adjuntos/ws1/x.pdf")).rejects.toThrow();
    expect(H.send).toHaveBeenCalledTimes(2);
  });
});

describe("subidas de un TP de fotografía", () => {
  const SUBIDA = "registro-docente/tp-subidas/tp1/ent1/foto1.jpg";
  it("se firma el PUT, se mide, se lee y se borra una subida", async () => {
    await A.urlSubidaFoto(SUBIDA, "image/jpeg", 10);
    expect(H.firmar.mock.calls[0][1].input.Key).toBe(SUBIDA);
    H.send.mockResolvedValueOnce({ ContentLength: 10 });
    expect(await A.tamanoFoto(SUBIDA)).toBe(10);
    H.send.mockResolvedValueOnce({ Body: { transformToByteArray: async () => new Uint8Array([1]) } });
    expect(await A.leerObjeto(SUBIDA)).toEqual(new Uint8Array([1]));
    H.send.mockResolvedValueOnce({});
    await A.borrarFoto(SUBIDA);
    expect(H.send.mock.calls.at(-1)![0].input.Key).toBe(SUBIDA);
  });
  it("nunca se firma una vista ni se guarda la versión limpia en una subida", async () => {
    await expect(A.urlVistaFoto(SUBIDA)).rejects.toThrow();
    await expect(A.guardarFotoLimpia(SUBIDA, "image/jpeg", new Uint8Array([1]))).rejects.toThrow();
    expect(H.firmar).not.toHaveBeenCalled();
    expect(H.send).not.toHaveBeenCalled();
  });
});
