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
    CopyObjectCommand: class CopyObjectCommand extends Cmd {},
  };
});

process.env.R2_ACCOUNT_ID = "acc";
process.env.R2_ACCESS_KEY_ID = "id";
process.env.R2_SECRET_ACCESS_KEY = "secret";
process.env.R2_ENDPOINT = "https://acc.r2.cloudflarestorage.com";
process.env.R2_PRIVATE_BUCKET = "privado";

const A = await import("./plan-almacen");
const ORIGEN = "registro-docente/plan/p1/m1.pdf";
const DESTINO = "registro-docente/biblioteca/v1/1.pdf";

beforeEach(() => {
  H.firmar.mockReset().mockResolvedValue("https://firmada");
  H.send.mockReset();
});

describe("almacenPlanConfigurado", () => {
  it("es verdadero con el bucket privado configurado", () => {
    expect(A.almacenPlanConfigurado()).toBe(true);
  });
});

describe("urlSubidaMaterial", () => {
  it("firma un PUT por 600 s con tipo y tamaño dentro de la firma", async () => {
    const url = await A.urlSubidaMaterial(ORIGEN, "application/pdf", 1000);
    expect(url).toBe("https://firmada");
    const [, cmd, opts] = H.firmar.mock.calls[0];
    expect(cmd.input).toMatchObject({ Bucket: "privado", Key: ORIGEN, ContentType: "application/pdf", ContentLength: 1000 });
    expect(opts.expiresIn).toBe(600);
    expect([...opts.signableHeaders]).toEqual(["content-type", "content-length"]);
  });

  it("rechaza un tipo o tamaño que no sirve", async () => {
    await expect(A.urlSubidaMaterial(ORIGEN, "text/html", 1000)).rejects.toThrow();
    await expect(A.urlSubidaMaterial(ORIGEN, "application/pdf", 0)).rejects.toThrow();
    expect(H.firmar).not.toHaveBeenCalled();
  });

  it("rechaza una clave fuera de registro-docente", async () => {
    await expect(A.urlSubidaMaterial("adjuntos/x/y", "application/pdf", 10)).rejects.toThrow();
    await expect(A.urlSubidaMaterial("registro-docente/../x.pdf", "application/pdf", 10)).rejects.toThrow();
  });
});

describe("urlVistaMaterial", () => {
  it("firma un GET por 900 s para ver en el navegador (inline)", async () => {
    await A.urlVistaMaterial(ORIGEN, "Guía 1.pdf");
    const [, cmd, opts] = H.firmar.mock.calls[0];
    expect(cmd.input.Bucket).toBe("privado");
    expect(cmd.input.Key).toBe(ORIGEN);
    expect(String(cmd.input.ResponseContentDisposition)).toMatch(/^inline; filename\*=UTF-8''Gu%C3%ADa%201\.pdf$/);
    expect(opts.expiresIn).toBe(900);
  });
});

describe("tamanoMaterial", () => {
  it("devuelve el tamaño del objeto", async () => {
    H.send.mockResolvedValue({ ContentLength: 42 });
    expect(await A.tamanoMaterial(ORIGEN)).toBe(42);
  });
  it("devuelve null si no existe", async () => {
    H.send.mockRejectedValue({ name: "NotFound" });
    expect(await A.tamanoMaterial(ORIGEN)).toBeNull();
  });
});

describe("copiarMaterial", () => {
  it("copia dentro del mismo bucket con el origen codificado por segmento", async () => {
    H.send.mockResolvedValue({});
    await A.copiarMaterial("registro-docente/plan/p 1/m#1.pdf", DESTINO);
    const cmd = H.send.mock.calls[0][0];
    expect(cmd.input).toEqual({
      Bucket: "privado",
      Key: DESTINO,
      CopySource: "privado/registro-docente/plan/p%201/m%231.pdf",
    });
  });
});

describe("borrarArchivoMaterial", () => {
  it("borra el objeto", async () => {
    H.send.mockResolvedValue({});
    await A.borrarArchivoMaterial(ORIGEN);
    expect(H.send.mock.calls[0][0].input).toEqual({ Bucket: "privado", Key: ORIGEN });
  });
  it("no falla si ya no existe", async () => {
    H.send.mockRejectedValue({ name: "NoSuchKey" });
    await expect(A.borrarArchivoMaterial(ORIGEN)).resolves.toBeUndefined();
  });
  it("propaga otros errores", async () => {
    H.send.mockRejectedValue(new Error("caído"));
    await expect(A.borrarArchivoMaterial(ORIGEN)).rejects.toThrow("caído");
  });
});
