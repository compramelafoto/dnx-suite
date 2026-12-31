import "server-only";
import { prisma } from "@repo/db";
import { rolEnMuestra } from "@/lib/equipo/permisos";
import { frenarPorUsuario } from "@/lib/limite";
import { getUsuario } from "@/lib/usuario";
import { cabeceraPrivado, urlDeDescargaPrivada } from "@/lib/ventas/r2-privado";
import {
  claveDeOriginalExpositor, contentDispositionDeDescarga, decodificarNombre, nombreDeDescarga, puedeDescargarOriginales,
  type OriginalGuardado,
} from "./original";

/**
 * Lecturas del original en alta de las obras de expositores (`original.ts`): si está y cómo se
 * llama (un `HEAD` al bucket privado por obra) y la descarga para quien organiza.
 */

/** El original de una obra, `null` si no hay. Lanza si el bucket no responde. */
async function leerOriginal(activityId: string, exhibitorWorkId: string): Promise<OriginalGuardado | null> {
  const meta = await cabeceraPrivado(claveDeOriginalExpositor(activityId, exhibitorWorkId));
  if (!meta) return null;
  return { nombre: decodificarNombre(meta.metadata.nombre), bytes: meta.bytes, mime: meta.contentType };
}

/**
 * El original de cada obra (de a 8 consultas a la vez). Una obra que falta en el mapa es que no se
 * pudo averiguar (bucket sin configurar o caído): la pantalla lo dice en vez de afirmar que no hay.
 */
export async function originalesDeObras(obras: { id: string; activityId: string }[]): Promise<Map<string, OriginalGuardado | null>> {
  const out = new Map<string, OriginalGuardado | null>();
  const cola = [...obras];
  let avisado = false;
  const trabajar = async () => {
    for (let o = cola.shift(); o; o = cola.shift()) {
      try {
        out.set(o.id, await leerOriginal(o.activityId, o.id));
      } catch (err) {
        if (!avisado) console.error("[muestras][expositores] originales:", err instanceof Error ? err.message : String(err));
        avisado = true;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(8, cola.length) }, trabajar));
  return out;
}

const SIN_CACHE = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff" };
const noHay = () => new Response("No existe.", { status: 404, headers: { ...SIN_CACHE, "Content-Type": "text/plain; charset=utf-8" } });

/**
 * Descarga del original: quien organiza (permiso `exhibitors`), super admin o quien lo subió. Sin
 * permiso o sin archivo, 404 (nunca se dice si existe). Redirige a una URL firmada de 5 minutos con
 * `Content-Disposition: attachment` y el nombre original: el archivo no pasa por la función.
 */
export async function descargarOriginalDeExpositor(exhibitorWorkId: string): Promise<Response> {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(exhibitorWorkId)) return noHay();
  const usuario = await getUsuario();
  if (!usuario) return noHay();
  if (!frenarPorUsuario("descargarOriginalExpositor", usuario.id).allowed) {
    return new Response("Bajaste muchos archivos seguidos. Esperá un rato y probá de nuevo.", { status: 429, headers: { ...SIN_CACHE, "Content-Type": "text/plain; charset=utf-8" } });
  }
  const w = await prisma.culturalExhibitorWork.findUnique({
    where: { id: exhibitorWorkId },
    select: { id: true, activityId: true, title: true, exhibitor: { select: { activityId: true, userId: true, displayName: true } } },
  });
  // La obra tiene que ser de la muestra de su participación (la base no lo impide).
  if (!w || w.activityId !== w.exhibitor.activityId) return noHay();
  if (w.exhibitor.userId !== usuario.id) {
    const rol = await rolEnMuestra(w.activityId, usuario);
    if (!rol || !puedeDescargarOriginales({ esSuperAdmin: usuario.esSuperAdmin, role: rol.role })) return noHay();
  }
  const clave = claveDeOriginalExpositor(w.activityId, w.id);
  try {
    const meta = await cabeceraPrivado(clave);
    if (!meta) return noHay();
    const nombre = nombreDeDescarga({ nombreOriginal: decodificarNombre(meta.metadata.nombre), autor: w.exhibitor.displayName, titulo: w.title, mime: meta.contentType });
    const url = await urlDeDescargaPrivada(clave, { contentDisposition: contentDispositionDeDescarga(nombre), contentType: meta.contentType ?? undefined });
    return new Response(null, { status: 302, headers: { ...SIN_CACHE, Location: url } });
  } catch (err) {
    console.error("[muestras][expositores] descarga del original:", err instanceof Error ? err.message : String(err));
    return new Response("No pudimos preparar la descarga. Probá de nuevo en unos minutos.", { status: 503, headers: { ...SIN_CACHE, "Content-Type": "text/plain; charset=utf-8" } });
  }
}
