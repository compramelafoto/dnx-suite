import { beforeEach, describe, expect, it, vi } from "vitest";

const send = vi.fn();
const getSignedUrl = vi.fn();
vi.mock("@aws-sdk/client-s3", () => ({
  S3Client: class { send = send; },
  GetObjectCommand: class { constructor(public input: unknown) {} },
  PutObjectCommand: class { constructor(public input: unknown) {} },
  HeadObjectCommand: class { constructor(public input: unknown) {} },
  DeleteObjectCommand: class { constructor(public input: unknown) {} },
  CopyObjectCommand: class { constructor(public input: unknown) {} },
}));
vi.mock("@aws-sdk/s3-request-presigner", () => ({ getSignedUrl }));

const { borrarPrivado, claveDelBucketPrivado, existePrivado, leerPrivado, streamPrivado, subirPrivado, urlDeSubida } = await import("./r2-privado");

beforeEach(() => {
  send.mockReset();
  getSignedUrl.mockReset();
  vi.stubEnv("R2_ACCESS_KEY_ID", "a");
  vi.stubEnv("R2_SECRET_ACCESS_KEY", "b");
  vi.stubEnv("R2_ENDPOINT", "https://e.test");
  vi.stubEnv("MUESTRAS_R2_PRIVATE_BUCKET", "privado");
  vi.stubEnv("R2_BUCKET_NAME", "publico");
});

describe("claves del bucket privado", () => {
  it.each(["originales/7/ck1", "firmas/7.png", "ventas/ord1/certificado.pdf"])("acepta %s", (k) => expect(claveDelBucketPrivado(k)).toBe(true));
  it.each(["muestras/obras/a.webp", "originales/../firmas/7.png", "/originales/7", "originales/", "ventas/a b", "firmas//7.png", ""])(
    "rechaza %s",
    (k) => expect(claveDelBucketPrivado(k)).toBe(false),
  );
  it("una clave fuera de los prefijos tira y no toca el bucket", async () => {
    await expect(subirPrivado("muestras/x.webp", Buffer.from("x"), "image/png")).rejects.toThrow();
    await expect(leerPrivado("../x")).rejects.toThrow();
    await expect(urlDeSubida("otra/x", "image/jpeg", 10)).rejects.toThrow();
    await expect(borrarPrivado("muestras/x")).rejects.toThrow();
    expect(send).not.toHaveBeenCalled();
    expect(getSignedUrl).not.toHaveBeenCalled();
  });
});

describe("operaciones", () => {
  it("la URL de subida firma el tamaño y el tipo, y vence en 10 minutos", async () => {
    getSignedUrl.mockResolvedValue("https://firmada.test/x");
    expect(await urlDeSubida("originales/7/ck1", "image/jpeg", 1234)).toBe("https://firmada.test/x");
    const [, comando, opciones] = getSignedUrl.mock.calls[0]!;
    expect(comando.input).toEqual({ Bucket: "privado", Key: "originales/7/ck1", ContentType: "image/jpeg", ContentLength: 1234 });
    expect(opciones).toEqual({ expiresIn: 600 });
  });
  it("sube sin caché pública", async () => {
    send.mockResolvedValue({});
    await subirPrivado("firmas/7.png", Buffer.from("x"), "image/png");
    expect(send.mock.calls[0]![0].input).toMatchObject({ Bucket: "privado", Key: "firmas/7.png", ContentType: "image/png", CacheControl: "private, no-store" });
  });
  it("leer devuelve los bytes, o null si no existe", async () => {
    send.mockResolvedValueOnce({ Body: { transformToByteArray: async () => new Uint8Array([1, 2, 3]) } });
    expect(await leerPrivado("originales/7/ck1")).toEqual(Buffer.from([1, 2, 3]));
    send.mockRejectedValueOnce(Object.assign(new Error("no"), { name: "NoSuchKey" }));
    expect(await leerPrivado("originales/7/ck2")).toBeNull();
  });
  it("existe devuelve tamaño y tipo, o null", async () => {
    send.mockResolvedValueOnce({ ContentLength: 10, ContentType: "image/png" });
    expect(await existePrivado("firmas/7.png")).toEqual({ bytes: 10, contentType: "image/png" });
    send.mockRejectedValueOnce(Object.assign(new Error("no"), { name: "NotFound", $metadata: { httpStatusCode: 404 } }));
    expect(await existePrivado("firmas/8.png")).toBeNull();
  });
  it("el bucket privado no puede ser el público (revisión)", async () => {
    vi.stubEnv("R2_BUCKET_NAME", "privado");
    await expect(subirPrivado("firmas/7.png", Buffer.from("x"), "image/png")).rejects.toThrow(/bucket público/);
    expect(send).not.toHaveBeenCalled();
  });
  it("un objeto más grande que el tope no se lee en memoria; se entrega por stream", async () => {
    send.mockResolvedValueOnce({ ContentLength: 200, Body: { transformToByteArray: async () => new Uint8Array(200) } });
    expect(await leerPrivado("originales/7/ck1", { maxBytes: 100 })).toBeNull();
    const stream = new ReadableStream();
    send.mockResolvedValueOnce({ ContentLength: 200, ContentType: "image/tiff", Body: { transformToWebStream: () => stream } });
    expect(await streamPrivado("originales/7/ck1")).toEqual({ stream, bytes: 200, contentType: "image/tiff" });
  });
  it("originales de expositores: cabecera con metadata, inicio por rango, copia y descarga firmada", async () => {
    const { cabeceraPrivado, copiarPrivado, leerInicioPrivado, urlDeDescargaPrivada } = await import("./r2-privado");
    send.mockResolvedValueOnce({ ContentLength: 10, ContentType: "image/tiff", Metadata: { nombre: "a.tif" } });
    expect(await cabeceraPrivado("originales-expositores/a1/w1")).toEqual({ bytes: 10, contentType: "image/tiff", metadata: { nombre: "a.tif" } });
    send.mockResolvedValueOnce({ Body: { transformToByteArray: async () => new Uint8Array([0xff, 0xd8, 0xff]) } });
    expect(await leerInicioPrivado("originales-expositores/a1/w1.subida-abcdefghijkl", 16)).toEqual(new Uint8Array([0xff, 0xd8, 0xff]));
    expect(send.mock.calls[1]![0].input).toMatchObject({ Range: "bytes=0-15" });
    send.mockResolvedValueOnce({});
    await copiarPrivado("originales-expositores/a1/w1.subida-abcdefghijkl", "originales-expositores/a1/w1", { contentType: "image/jpeg", metadata: { nombre: "x" } });
    expect(send.mock.calls[2]![0].input).toMatchObject({
      Bucket: "privado", Key: "originales-expositores/a1/w1", CopySource: "privado/originales-expositores/a1/w1.subida-abcdefghijkl",
      MetadataDirective: "REPLACE", ContentType: "image/jpeg", Metadata: { nombre: "x" },
    });
    getSignedUrl.mockResolvedValue("https://firmada.test/bajar");
    expect(await urlDeDescargaPrivada("originales-expositores/a1/w1", { contentDisposition: 'attachment; filename="a.jpg"', contentType: "image/jpeg" })).toBe("https://firmada.test/bajar");
    const [, comando, opciones] = getSignedUrl.mock.calls[0]!;
    expect(comando.input).toEqual({ Bucket: "privado", Key: "originales-expositores/a1/w1", ResponseContentDisposition: 'attachment; filename="a.jpg"', ResponseContentType: "image/jpeg" });
    expect(opciones).toEqual({ expiresIn: 300 });
    await expect(copiarPrivado("muestras/x", "originales-expositores/a1/w1", { contentType: "image/jpeg", metadata: {} })).rejects.toThrow();
  });
  it("sin bucket privado configurado, tira", async () => {
    vi.stubEnv("MUESTRAS_R2_PRIVATE_BUCKET", "");
    await expect(subirPrivado("firmas/7.png", Buffer.from("x"), "image/png")).rejects.toThrow(/bucket privado/);
  });
});
