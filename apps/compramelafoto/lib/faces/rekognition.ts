import {
  RekognitionClient,
  DescribeCollectionCommand,
  CreateCollectionCommand,
  IndexFacesCommand,
  SearchFacesByImageCommand,
  SearchFacesCommand,
  DeleteFacesCommand,
  ListFacesCommand,
  DetectFacesCommand,
} from "@aws-sdk/client-rekognition";
import { facesConfirmedGone, facesToDoubleCheck } from "@/lib/album-cleanup/purge-rules";
import { prepareRekognitionImageBytes } from "./rekognition-image";
import { normalizeFaceSearchLimits, type FaceSearchLimits } from "./face-search-limits";
import type { CajaDeCara } from "./varias-caras";

type FaceIndexResult = {
  rekognitionFaceId: string;
  confidence?: number | null;
  bbox: {
    left?: number;
    top?: number;
    width?: number;
    height?: number;
  };
};

type FaceSearchMatch = {
  rekognitionFaceId: string;
  similarity?: number | null;
};

let client: RekognitionClient | null = null;
let collectionReady = false;

function getRekognitionClient(): RekognitionClient {
  if (client) return client;
  const region = process.env.AWS_REGION;
  if (!region) {
    throw new Error("AWS_REGION no está configurado");
  }
  client = new RekognitionClient({
    region,
    credentials: {
      accessKeyId: process.env.AWS_ACCESS_KEY_ID || "",
      secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || "",
    },
  });
  return client;
}

function getCollectionId(): string {
  const id = process.env.REKOGNITION_COLLECTION_ID;
  if (!id) {
    throw new Error("REKOGNITION_COLLECTION_ID no está configurado");
  }
  return id;
}

export async function ensureCollectionExists(): Promise<void> {
  if (collectionReady) return;
  const rekognition = getRekognitionClient();
  const collectionId = getCollectionId();

  try {
    await rekognition.send(new DescribeCollectionCommand({ CollectionId: collectionId }));
    collectionReady = true;
  } catch (err: any) {
    const name = String(err?.name || "");
    if (name.includes("ResourceNotFoundException")) {
      await rekognition.send(new CreateCollectionCommand({ CollectionId: collectionId }));
      collectionReady = true;
      return;
    }
    throw err;
  }
}

export async function indexFaces(params: {
  imageBytes: Uint8Array;
  externalImageId?: string;
  /** Tope de caras a guardar: Amazon se queda con las más grandes. Sin tope, guarda todas. */
  maxFaces?: number;
}): Promise<FaceIndexResult[]> {
  const rekognition = getRekognitionClient();
  const collectionId = getCollectionId();
  await ensureCollectionExists();
  const imageBytes = await prepareRekognitionImageBytes(params.imageBytes, "index");

  const response = await rekognition.send(
    new IndexFacesCommand({
      CollectionId: collectionId,
      ExternalImageId: params.externalImageId,
      Image: { Bytes: imageBytes },
      DetectionAttributes: [],
      QualityFilter: "AUTO",
      ...(params.maxFaces ? { MaxFaces: params.maxFaces } : {}),
    })
  );

  const records = response.FaceRecords || [];
  return records.flatMap((record) => {
    const face = record.Face;
    if (!face?.FaceId) return [];
    return [
      {
        rekognitionFaceId: face.FaceId,
        confidence: face.Confidence ?? null,
        bbox: {
          left: face.BoundingBox?.Left,
          top: face.BoundingBox?.Top,
          width: face.BoundingBox?.Width,
          height: face.BoundingBox?.Height,
        },
      },
    ];
  });
}

/**
 * Ubica las caras de la imagen (sin usar colección). Devuelve también la imagen ya enderezada
 * sobre la que se midieron: los recortes tienen que salir de ésa, no del archivo original.
 */
export async function detectFaceBoxes(
  imageBytes: Uint8Array
): Promise<{ imagen: Uint8Array; cajas: CajaDeCara[] }> {
  const rekognition = getRekognitionClient();
  const safeBytes = await prepareRekognitionImageBytes(imageBytes, "detect");
  const response = await rekognition.send(
    new DetectFacesCommand({
      Image: { Bytes: safeBytes },
      Attributes: [],
    })
  );
  const cajas = (response.FaceDetails ?? []).map((f) => ({
    left: f.BoundingBox?.Left ?? 0,
    top: f.BoundingBox?.Top ?? 0,
    width: f.BoundingBox?.Width ?? 0,
    height: f.BoundingBox?.Height ?? 0,
  }));
  return { imagen: safeBytes, cajas };
}

export async function searchFacesByImage(
  imageBytes: Uint8Array,
  limits?: Partial<FaceSearchLimits>
): Promise<FaceSearchMatch[]> {
  const { maxFaces, faceMatchThreshold } = normalizeFaceSearchLimits(limits);
  const rekognition = getRekognitionClient();
  const collectionId = getCollectionId();
  await ensureCollectionExists();
  const safeBytes = await prepareRekognitionImageBytes(imageBytes, "search");

  const response = await rekognition.send(
    new SearchFacesByImageCommand({
      CollectionId: collectionId,
      Image: { Bytes: safeBytes },
      FaceMatchThreshold: faceMatchThreshold,
      MaxFaces: maxFaces,
    })
  );

  const matches = response.FaceMatches || [];
  return matches.flatMap((match) => {
    const face = match.Face;
    if (!face?.FaceId) return [];
    return [
      {
        rekognitionFaceId: face.FaceId,
        similarity: match.Similarity ?? null,
      },
    ];
  });
}

/**
 * Busca en la colección las caras parecidas a una cara ya indexada (por ejemplo, la selfie
 * guardada de un comprador). No devuelve la cara de entrada.
 */
export async function searchFacesByFaceId(
  faceId: string,
  limits?: Partial<FaceSearchLimits>
): Promise<FaceSearchMatch[]> {
  const { maxFaces, faceMatchThreshold } = normalizeFaceSearchLimits(limits);
  const rekognition = getRekognitionClient();
  const collectionId = getCollectionId();
  await ensureCollectionExists();

  const response = await rekognition.send(
    new SearchFacesCommand({
      CollectionId: collectionId,
      FaceId: faceId,
      FaceMatchThreshold: faceMatchThreshold,
      MaxFaces: maxFaces,
    })
  );

  return (response.FaceMatches || []).flatMap((match) => {
    const face = match.Face;
    if (!face?.FaceId) return [];
    return [{ rekognitionFaceId: face.FaceId, similarity: match.Similarity ?? null }];
  });
}

/**
 * Elimina una cara de la colección de Rekognition
 */
export async function deleteFace(faceId: string): Promise<boolean> {
  const rekognition = getRekognitionClient();
  const collectionId = getCollectionId();
  await ensureCollectionExists();

  try {
    const response = await rekognition.send(
      new DeleteFacesCommand({
        CollectionId: collectionId,
        FaceIds: [faceId],
      })
    );

    const deletedFaces = response.DeletedFaces || [];
    return deletedFaces.includes(faceId);
  } catch (err: any) {
    console.error("Error eliminando cara de Rekognition:", err);
    throw err;
  }
}

/**
 * Todos los identificadores de cara que tiene hoy la colección.
 *
 * Viene paginado de a 1.000 como máximo. Una colección de 674.580 caras son ~675 vueltas,
 * así que esto se usa desde un script, nunca dentro de un pedido web.
 */
export async function listAllFaceIds(
  onPage?: (acumuladas: number) => void
): Promise<string[]> {
  const rekognition = getRekognitionClient();
  const collectionId = getCollectionId();
  await ensureCollectionExists();

  const ids: string[] = [];
  let nextToken: string | undefined;

  do {
    const res = await rekognition.send(
      new ListFacesCommand({
        CollectionId: collectionId,
        MaxResults: 1000,
        NextToken: nextToken,
      })
    );
    for (const f of res.Faces ?? []) {
      if (f.FaceId) ids.push(f.FaceId);
    }
    nextToken = res.NextToken;
    onPage?.(ids.length);
  } while (nextToken);

  return ids;
}

/**
 * De estas caras, las que ya no están en la colección. Si la consulta falla no se da
 * ninguna por borrada: quedan pendientes para la próxima vez.
 */
async function facesMissingFromCollection(faceIds: readonly string[]): Promise<string[]> {
  const existentes = new Set<string>();
  let nextToken: string | undefined;
  try {
    do {
      const res = await getRekognitionClient().send(
        new ListFacesCommand({
          CollectionId: getCollectionId(),
          FaceIds: [...faceIds],
          MaxResults: 1000,
          NextToken: nextToken,
        })
      );
      for (const f of res.Faces ?? []) if (f.FaceId) existentes.add(f.FaceId);
      nextToken = res.NextToken;
    } while (nextToken);
  } catch (err) {
    console.warn("[rekognition] no se pudo consultar si las caras existen:", err);
    return [];
  }
  return faceIds.filter((id) => !existentes.has(id));
}

/** Tope que acepta Amazon por llamada a DeleteFaces. */
const BORRADO_POR_LOTE = 1000;

/**
 * Borra varias caras de una. Devuelve las que ya no están: las que Amazon confirmó y las
 * que dice no tener.
 *
 * Importa quedarse con la lista confirmada y no suponer: si se pidió borrar mil y Amazon
 * borró novecientas, las cien restantes siguen facturándose.
 */
export async function deleteFacesInBatches(
  faceIds: readonly string[],
  onBatch?: (borradas: number) => void
): Promise<string[]> {
  const rekognition = getRekognitionClient();
  const collectionId = getCollectionId();
  await ensureCollectionExists();

  const borradas: string[] = [];

  for (let i = 0; i < faceIds.length; i += BORRADO_POR_LOTE) {
    const lote = faceIds.slice(i, i + BORRADO_POR_LOTE);
    const res = await rekognition.send(
      new DeleteFacesCommand({ CollectionId: collectionId, FaceIds: [...lote] })
    );
    borradas.push(...facesConfirmedGone(res));
    const dudosas = facesToDoubleCheck(lote, res);
    if (dudosas.length > 0) borradas.push(...(await facesMissingFromCollection(dudosas)));
    onBatch?.(borradas.length);
  }

  return borradas;
}
