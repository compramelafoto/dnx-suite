import { createHash, createHmac } from "node:crypto";

/**
 * Llamadas a Amazon Rekognition firmadas a mano (AWS Signature V4) con `node:crypto`,
 * para no sumar el SDK de Rekognition al portal. Usa la cuenta de AWS de CLF
 * (AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, AWS_REGION). Las imágenes viajan en el cuerpo
 * y Amazon no las guarda (no se usan colecciones).
 */

type Credenciales = { accessKeyId: string; secretAccessKey: string; region: string };

function credenciales(): Credenciales {
  const accessKeyId = process.env.AWS_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.AWS_SECRET_ACCESS_KEY?.trim();
  const region = process.env.AWS_REGION?.trim() || "us-east-1";
  if (!accessKeyId || !secretAccessKey) throw new Error("Faltan AWS_ACCESS_KEY_ID y AWS_SECRET_ACCESS_KEY");
  return { accessKeyId, secretAccessKey, region };
}

const sha256 = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");
const hmac = (k: Buffer | string, s: string) => createHmac("sha256", k).update(s, "utf8").digest();

/** Arma los encabezados firmados de una llamada JSON de Rekognition. Exportada para probarla. */
export function firmarPedido(p: {
  cuerpo: string;
  operacion: string;
  cred: Credenciales;
  ahora: Date;
}): Record<string, string> {
  const host = `rekognition.${p.cred.region}.amazonaws.com`;
  const amzDate = p.ahora.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dia = amzDate.slice(0, 8);
  const target = `RekognitionService.${p.operacion}`;
  const tipo = "application/x-amz-json-1.1";
  const firmados = "content-type;host;x-amz-date;x-amz-target";
  const canonico = [
    "POST",
    "/",
    "",
    `content-type:${tipo}\nhost:${host}\nx-amz-date:${amzDate}\nx-amz-target:${target}\n`,
    firmados,
    sha256(p.cuerpo),
  ].join("\n");
  const alcance = `${dia}/${p.cred.region}/rekognition/aws4_request`;
  const aFirmar = ["AWS4-HMAC-SHA256", amzDate, alcance, sha256(canonico)].join("\n");
  const clave = hmac(hmac(hmac(hmac(`AWS4${p.cred.secretAccessKey}`, dia), p.cred.region), "rekognition"), "aws4_request");
  const firma = createHmac("sha256", clave).update(aFirmar, "utf8").digest("hex");
  return {
    "content-type": tipo,
    "x-amz-date": amzDate,
    "x-amz-target": target,
    authorization: `AWS4-HMAC-SHA256 Credential=${p.cred.accessKeyId}/${alcance}, SignedHeaders=${firmados}, Signature=${firma}`,
  };
}

async function llamar<T>(operacion: string, entrada: object): Promise<T> {
  const cred = credenciales();
  const cuerpo = JSON.stringify(entrada);
  const res = await fetch(`https://rekognition.${cred.region}.amazonaws.com/`, {
    method: "POST",
    headers: firmarPedido({ cuerpo, operacion, cred, ahora: new Date() }),
    body: cuerpo,
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const tipo = String(data.__type ?? "").split("#").pop() || `HTTP ${res.status}`;
    // Una imagen sin cara se informa como error de parámetro: no es una falla del servicio.
    if (tipo === "InvalidParameterException") return { __sinCara: true } as T;
    throw new Error(`Rekognition ${operacion}: ${tipo}`);
  }
  return data as T;
}

const img = (b: Buffer) => ({ Bytes: b.toString("base64") });

/** Mayor parecido (0 a 100) entre la cara principal de `origen` y alguna cara de `destino`. */
export async function compararCaras(origen: Buffer, destino: Buffer): Promise<number | null> {
  const r = await llamar<{ FaceMatches?: { Similarity?: number }[]; __sinCara?: boolean }>("CompareFaces", {
    SourceImage: img(origen),
    TargetImage: img(destino),
    SimilarityThreshold: 0,
  });
  if (r.__sinCara) return null;
  const valores = (r.FaceMatches ?? []).map((m) => m.Similarity ?? 0);
  return valores.length ? Math.max(...valores) : 0;
}

export type Cara = { yaw: number | null; ojosAbiertos: boolean | null; confianzaOjos: number | null };

export async function detectarCaras(imagen: Buffer): Promise<Cara[]> {
  const r = await llamar<{
    FaceDetails?: { Pose?: { Yaw?: number }; EyesOpen?: { Value?: boolean; Confidence?: number }; Confidence?: number }[];
    __sinCara?: boolean;
  }>("DetectFaces", { Image: img(imagen), Attributes: ["ALL"] });
  return (r.FaceDetails ?? [])
    .filter((f) => (f.Confidence ?? 0) >= 90)
    .map((f) => ({
      yaw: f.Pose?.Yaw ?? null,
      ojosAbiertos: f.EyesOpen?.Value ?? null,
      confianzaOjos: f.EyesOpen?.Confidence ?? null,
    }));
}

/** Todo el texto leído en la imagen, en una sola línea, para buscar el número del DNI. */
export async function leerTexto(imagen: Buffer): Promise<string> {
  const r = await llamar<{ TextDetections?: { DetectedText?: string; Type?: string }[] }>("DetectText", {
    Image: img(imagen),
  });
  return (r.TextDetections ?? [])
    .filter((t) => t.Type === "LINE")
    .map((t) => t.DetectedText ?? "")
    .join(" ");
}

/** ¿El número aparece impreso? Ignora puntos y espacios («30.123.456» = «30123456»). */
export function numeroEnTexto(dni: string, texto: string): boolean {
  return texto.replace(/[.\s]/g, "").includes(dni);
}
