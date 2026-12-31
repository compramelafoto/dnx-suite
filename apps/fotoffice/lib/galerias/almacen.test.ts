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
process.env.R2_BUCKET_NAME = "publico";
process.env.R2_PRIVATE_BUCKET = "privado";

const A = await import("./almacen");
const ORIG = "galerias/ws1/g1/f1/original";
const VISTA = "galerias/ws1/g1/f1/vista.jpg";
const MINI = "galerias/ws1/g1/f1/mini.jpg";

beforeEach(() => {
  H.firmar.mockReset().mockImplementation(async (_c: unknown, cmd: { input: { Key: string } }) => `https://firmada/${cmd.input.Key}`);
  H.send.mockReset();
});

describe("urlDeSubidaFoto con videos", () => {
  it("un MP4 o MOV de hasta 5 GB: una sola URL PUT de 60 minutos con tipo y largo en la firma", async () => {
    await A.urlDeSubidaFoto(ORIG, "video/mp4", 5_000_000_000);
    const [, cmd, opts] = H.firmar.mock.calls[0];
    expect(cmd.constructor.name).toBe("PutObjectCommand");
    expect(cmd.input).toEqual({ Bucket: "privado", Key: ORIG, ContentType: "video/mp4", ContentLength: 5_000_000_000 });
    expect(opts.expiresIn).toBe(3600);
    expect([...opts.signableHeaders].sort()).toEqual(["content-length", "content-type"]);
    await A.urlDeSubidaFoto(ORIG, "video/quicktime", 10);
    expect(H.firmar.mock.calls[1][2].expiresIn).toBe(3600);
  });
  it("rechaza más de 5 GB, otros videos y la foto de más de 50 MB", async () => {
    await expect(A.urlDeSubidaFoto(ORIG, "video/mp4", 5_000_000_001)).rejects.toThrow();
    await expect(A.urlDeSubidaFoto(ORIG, "video/x-msvideo", 10)).rejects.toThrow();
    await expect(A.urlDeSubidaFoto(ORIG, "video/mp4", 0)).rejects.toThrow();
    await expect(A.urlDeSubidaFoto(ORIG, "image/png", 52_428_801)).rejects.toThrow();
  });
});

describe("urlDeReproduccionVideo", () => {
  it("firma un GET inline de 1 hora, sólo del original", async () => {
    await A.urlDeReproduccionVideo(ORIG);
    const [, cmd, opts] = H.firmar.mock.calls[0];
    expect(cmd.constructor.name).toBe("GetObjectCommand");
    expect(cmd.input).toEqual({ Bucket: "privado", Key: ORIG, ResponseContentDisposition: "inline" });
    expect(opts.expiresIn).toBe(3600);
    await expect(A.urlDeReproduccionVideo(VISTA)).rejects.toThrow();
    await expect(A.urlDeReproduccionVideo("adjuntos/ws1/x")).rejects.toThrow();
  });
});

describe("urlDeSubidaFoto", () => {
  it("firma un PUT de 15 minutos con tipo y largo dentro de la firma, en el bucket privado", async () => {
    await A.urlDeSubidaFoto(ORIG, "image/jpeg", 1234);
    const [, cmd, opts] = H.firmar.mock.calls[0];
    expect(cmd.constructor.name).toBe("PutObjectCommand");
    expect(cmd.input).toEqual({ Bucket: "privado", Key: ORIG, ContentType: "image/jpeg", ContentLength: 1234 });
    expect(opts.expiresIn).toBe(900);
    expect([...opts.signableHeaders].sort()).toEqual(["content-length", "content-type"]);
  });
  it("rechaza tipos, tamaños (más de 50 MB) y claves que no corresponden", async () => {
    await expect(A.urlDeSubidaFoto(ORIG, "image/webp", 10)).rejects.toThrow();
    await expect(A.urlDeSubidaFoto(ORIG, "image/png", 52_428_801)).rejects.toThrow();
    await expect(A.urlDeSubidaFoto(ORIG, "image/png", 0)).rejects.toThrow();
    await expect(A.urlDeSubidaFoto(VISTA, "image/png", 10)).rejects.toThrow();
    await expect(A.urlDeSubidaFoto("adjuntos/ws1/x", "image/png", 10)).rejects.toThrow();
    expect((await A.urlDeSubidaFoto(ORIG, "image/png", 52_428_800)).length).toBeGreaterThan(0);
  });
});

describe("urlDeLecturaFoto", () => {
  it("GET inline por 1 hora, solo de vista y miniatura", async () => {
    await A.urlDeLecturaFoto(MINI);
    const [, cmd, opts] = H.firmar.mock.calls[0];
    expect(cmd.constructor.name).toBe("GetObjectCommand");
    expect(cmd.input).toEqual({ Bucket: "privado", Key: MINI, ResponseContentDisposition: "inline" });
    expect(opts.expiresIn).toBe(3600);
    await expect(A.urlDeLecturaFoto(ORIG)).rejects.toThrow();
  });
  it("por lote: una URL por foto y null si falla una clave", async () => {
    const m = await A.urlsDeLecturaPorLote([
      { id: "f1", viewKey: VISTA, thumbKey: MINI },
      { id: "f2", viewKey: null, thumbKey: "galerias/ws1/g1/f2/original" },
      { id: "f3", viewKey: null, thumbKey: null },
    ]);
    expect(m.get("f1")).toEqual({ thumbUrl: `https://firmada/${MINI}`, viewUrl: `https://firmada/${VISTA}` });
    expect(m.get("f2")).toEqual({ thumbUrl: null, viewUrl: null });
    expect(m.get("f3")).toEqual({ thumbUrl: null, viewUrl: null });
  });
});

describe("objetos", () => {
  it("tamanoDeObjeto devuelve el largo, o null si no existe", async () => {
    H.send.mockResolvedValueOnce({ ContentLength: 99 });
    expect(await A.tamanoDeObjeto(ORIG)).toBe(99);
    expect(H.send.mock.calls[0][0].constructor.name).toBe("HeadObjectCommand");
    H.send.mockRejectedValueOnce({ name: "NotFound" });
    expect(await A.tamanoDeObjeto(ORIG)).toBeNull();
    H.send.mockRejectedValueOnce(new Error("boom"));
    await expect(A.tamanoDeObjeto(ORIG)).rejects.toThrow("boom");
  });
  it("leerObjeto devuelve un Buffer; guardarObjeto manda tipo y cuerpo", async () => {
    H.send.mockResolvedValueOnce({ Body: { transformToByteArray: async () => new Uint8Array([1, 2, 3]) } });
    expect([...(await A.leerObjeto(ORIG))]).toEqual([1, 2, 3]);
    await A.guardarObjeto(VISTA, Buffer.from("abc"), "image/jpeg");
    expect(H.send.mock.calls[1][0].input).toMatchObject({ Bucket: "privado", Key: VISTA, ContentType: "image/jpeg", ContentLength: 3 });
  });
  it("borrarObjetoFoto ignora no encontrado y propaga lo demás", async () => {
    H.send.mockRejectedValueOnce({ $metadata: { httpStatusCode: 404 } });
    await expect(A.borrarObjetoFoto(MINI)).resolves.toBeUndefined();
    expect(H.send.mock.calls[0][0].input).toEqual({ Bucket: "privado", Key: MINI });
    H.send.mockRejectedValueOnce(new Error("x"));
    await expect(A.borrarObjetoFoto(MINI)).rejects.toThrow("x");
  });
  it("nunca toca claves fuera del formato de galería", async () => {
    await expect(A.tamanoDeObjeto("galerias/ws1/../x/original")).rejects.toThrow();
    await expect(A.borrarObjetoFoto("adjuntos/ws1/uuid")).rejects.toThrow();
    expect(H.send).not.toHaveBeenCalled();
  });
});

describe("copiarObjeto", () => {
  const ORIG2 = "galerias/ws1/g1/f2/original";
  it("copia dentro del bucket privado sin bajar el archivo (CopyObject con la clave de origen)", async () => {
    H.send.mockResolvedValueOnce({});
    expect(await A.copiarObjeto(ORIG, ORIG2)).toBe(true);
    expect(H.send.mock.calls[0][0].constructor.name).toBe("CopyObjectCommand");
    expect(H.send.mock.calls[0][0].input).toEqual({ Bucket: "privado", Key: ORIG2, CopySource: `privado/${ORIG}`, MetadataDirective: "COPY" });
  });
  it("devuelve false si el origen no existe y propaga cualquier otro error", async () => {
    H.send.mockRejectedValueOnce({ name: "NoSuchKey" });
    expect(await A.copiarObjeto(ORIG, ORIG2)).toBe(false);
    H.send.mockRejectedValueOnce(new Error("boom"));
    await expect(A.copiarObjeto(ORIG, ORIG2)).rejects.toThrow("boom");
  });
  it("no copia entre workspaces, ni entre tipos de objeto, ni con claves raras", async () => {
    await expect(A.copiarObjeto(ORIG, "galerias/ws2/g1/f2/original")).rejects.toThrow();
    await expect(A.copiarObjeto(ORIG, "galerias/ws1/g1/f2/vista.jpg")).rejects.toThrow();
    await expect(A.copiarObjeto(VISTA, "galerias/ws1/g1/f2/mini.jpg")).rejects.toThrow();
    await expect(A.copiarObjeto("adjuntos/ws1/uuid", ORIG2)).rejects.toThrow();
    await expect(A.copiarObjeto(ORIG, "galerias/ws1/../f2/original")).rejects.toThrow();
    expect(H.send).not.toHaveBeenCalled();
  });
});

describe("portada y música en el almacén", () => {
  const PORTADA = "galerias/ws1/g1/portada/p1.jpg";
  const PORT_ORIG = "galerias/ws1/g1/portada/p1-original";
  const MUSICA = "galerias/ws1/g1/musica/m1.mp3";

  it("urlDeLecturaFoto lee la portada procesada pero nunca la temporal ni la música", async () => {
    await A.urlDeLecturaFoto(PORTADA);
    await expect(A.urlDeLecturaFoto(PORT_ORIG)).rejects.toThrow();
    await expect(A.urlDeLecturaFoto(MUSICA)).rejects.toThrow();
  });

  it("urlDeLecturaMusica: GET inline de 1 hora, audio/mpeg, sólo música", async () => {
    await A.urlDeLecturaMusica(MUSICA);
    const [, cmd, opts] = H.firmar.mock.calls[0];
    expect(cmd.input).toEqual({ Bucket: "privado", Key: MUSICA, ResponseContentDisposition: "inline", ResponseContentType: "audio/mpeg" });
    expect(opts.expiresIn).toBe(3600);
    await expect(A.urlDeLecturaMusica(PORTADA)).rejects.toThrow();
    await expect(A.urlDeLecturaMusica(ORIG)).rejects.toThrow();
  });

  it("urlDeSubidaPortada sólo firma la temporal y urlDeSubidaMusica sólo el mp3", async () => {
    await A.urlDeSubidaPortada(PORT_ORIG, "image/png", 10);
    expect(H.firmar.mock.calls[0][1].input).toEqual({ Bucket: "privado", Key: PORT_ORIG, ContentType: "image/png", ContentLength: 10 });
    await expect(A.urlDeSubidaPortada(PORTADA, "image/png", 10)).rejects.toThrow();
    await expect(A.urlDeSubidaPortada(PORT_ORIG, "image/webp", 10)).rejects.toThrow();
    await expect(A.urlDeSubidaPortada(PORT_ORIG, "image/png", 52_428_801)).rejects.toThrow();
    await A.urlDeSubidaMusica(MUSICA, "audio/mpeg", 1000);
    await expect(A.urlDeSubidaMusica(MUSICA, "audio/wav", 1000)).rejects.toThrow();
    await expect(A.urlDeSubidaMusica(MUSICA, "audio/mpeg", 20 * 1024 * 1024 + 1)).rejects.toThrow();
    await expect(A.urlDeSubidaMusica(PORTADA, "audio/mpeg", 1000)).rejects.toThrow();
  });
});
