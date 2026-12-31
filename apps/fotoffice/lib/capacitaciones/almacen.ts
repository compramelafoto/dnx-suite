import "server-only";
import { flujoDeArchivo } from "@/lib/carpetas/almacen";
import { claveDelIndice, leerIndice, type Material } from "./catalogo";

async function textoDe(clave: string): Promise<string | null> {
  const flujo = await flujoDeArchivo(clave);
  if (!flujo) return null;
  const partes: Uint8Array[] = [];
  for await (const p of flujo) partes.push(p);
  return Buffer.concat(partes).toString("utf-8");
}

/** Los materiales del espacio, en el orden del índice. Sin bucket o sin índice: ninguno. */
export async function materialesDelEspacio(workspaceId: string): Promise<Material[]> {
  try {
    return leerIndice(await textoDe(claveDelIndice(workspaceId)));
  } catch (e) {
    console.error("[fotoffice][capacitaciones] no se pudo leer el índice", e instanceof Error ? e.name : "error");
    return [];
  }
}
