import "server-only";
import { NextResponse } from "next/server";
import { contextoRegistro } from "@/lib/registro-docente/contexto";
import { urlArchivoDeVersion, verVersion } from "@/lib/registro-docente/biblioteca-servidor";
import { archivosDeContenido } from "@/lib/registro-docente/planificacion";

const texto = (cuerpo: string, status: number) =>
  new NextResponse(cuerpo, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });

/**
 * «Ver» el archivo número `n` (en orden de aparición) de una versión de la biblioteca. Primero
 * resuelve la versión con las mismas reglas que la pantalla (por id sólo si es pública; por token
 * si llegó con el enlace; nunca una retirada) y recién después firma el enlace (vence a los 15 min).
 */
export async function abrirArchivoDeVersion(a: { id: string } | { token: string }, n: string): Promise<NextResponse> {
  const ctx = await contextoRegistro("MANAGE");
  if (!ctx) return texto("No tenés acceso a este archivo.", 403);
  const version = await verVersion(a);
  const indice = /^\d{1,4}$/.test(n) ? Number(n) : 0;
  // Misma numeración que la pantalla: por unidad, primero el material de la unidad y después el de sus clases.
  const archivo = version ? archivosDeContenido(version.contenido)[indice - 1] : undefined;
  if (!version || !archivo) return texto("Ese archivo ya no está disponible.", 404);
  const url = await urlArchivoDeVersion(version.id, archivo.clave);
  if (!url) return texto("Ese archivo ya no está disponible.", 404);
  return NextResponse.redirect(url, 302);
}
