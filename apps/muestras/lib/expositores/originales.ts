"use server";

import { randomInt } from "node:crypto";
import { revalidatePath } from "next/cache";
import { frenarPorUsuario } from "@/lib/limite";
import { getUsuario, type Usuario } from "@/lib/usuario";
import { borrarPrivado, cabeceraPrivado, copiarPrivado, leerInicioPrivado, urlDeSubida } from "@/lib/ventas/r2-privado";
import { motivoDeFreno, obraPropia } from "./obra-propia";
import {
  ORIGINAL_EXPOSITOR_MAX_BYTES, claveDeOriginalExpositor, claveDeSubidaExpositor, codificarNombre, esClaveDeSubidaExpositor,
  nombreOriginalLimpio, problemaDeArchivoOriginal, puedeSubirOriginalEnEstado, tipoPorFirma, type OriginalGuardado,
} from "./original";

/**
 * El archivo original en alta de una obra de expositor (para imprimir): quien expone pide una URL
 * firmada, el navegador sube directo al bucket privado (Vercel no acepta cuerpos grandes) y después
 * confirma. Las mismas reglas que editar la obra: la obra es suya, sigue en la muestra y la muestra
 * no está cancelada ni cerrada. No toca la base: el estado es el objeto en el bucket.
 */

type Fallo = { ok: false; errores: string[] };
const fallo = (texto: string): Fallo => ({ ok: false, errores: [texto] });
const NO_EXISTE = fallo("La obra no existe.");
const NO_ENCONTRADO = fallo("No encontramos el archivo subido. Probá de nuevo.");
const SIN_BUCKET = fallo("No pudimos guardar el original. Probá de nuevo en unos minutos.");

const esId = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(v);
const sufijo = () => Array.from({ length: 12 }, () => "abcdefghijklmnopqrstuvwxyz0123456789"[randomInt(36)]).join("");

/** Sesión, freno, obra propia y reglas de la muestra. */
type ObraParaOriginal = { usuario: Usuario; obra: NonNullable<Awaited<ReturnType<typeof obraPropia>>> };

async function obraParaOriginal(exhibitorWorkId: unknown): Promise<ObraParaOriginal | { error: Fallo }> {
  const usuario = await getUsuario();
  if (!usuario) return { error: fallo("Tenés que ingresar.") };
  if (!esId(exhibitorWorkId)) return { error: NO_EXISTE };
  if (!frenarPorUsuario("originalExpositor", usuario.id).allowed) return { error: fallo("Hiciste muchos cambios seguidos. Esperá un rato y probá de nuevo.") };
  const w = await obraPropia(exhibitorWorkId, usuario);
  if (!w) return { error: NO_EXISTE };
  const freno = motivoDeFreno(w.exhibitor, new Date());
  if (freno) return { error: fallo(freno) };
  if (!puedeSubirOriginalEnEstado(w.status)) return { error: fallo("La organización sacó esta obra de la muestra.") };
  return { usuario, obra: w };
}

/** La URL firmada (10 minutos) para subir el original a una clave temporal de esta obra. */
export async function pedirSubidaDeOriginalExpositor(
  exhibitorWorkId: string,
  archivo: { mime: string; bytes: number },
): Promise<{ ok: true; url: string; clave: string } | Fallo> {
  const problema = problemaDeArchivoOriginal({ mime: archivo?.mime, bytes: archivo?.bytes });
  if (problema) return fallo(problema);
  const r = await obraParaOriginal(exhibitorWorkId);
  if ("error" in r) return r.error;
  const clave = claveDeSubidaExpositor(r.obra.activityId, r.obra.id, sufijo());
  try {
    return { ok: true, url: await urlDeSubida(clave, archivo.mime, archivo.bytes), clave };
  } catch (err) {
    console.error("[muestras][expositores] url de subida del original:", err instanceof Error ? err.message : String(err));
    return fallo("No pudimos preparar la subida. Probá de nuevo en unos minutos.");
  }
}

/**
 * Después del `PUT`: revisa tamaño y formato real (por la firma del archivo, porque el tipo no queda
 * firmado en la URL) y recién entonces lo copia a la clave final con su nombre en la metadata. Si
 * no sirve, se borra y queda el original anterior (si había).
 */
export async function confirmarOriginalExpositor(
  exhibitorWorkId: string,
  clave: string,
  nombre: string,
): Promise<{ ok: true; original: OriginalGuardado } | Fallo> {
  const r = await obraParaOriginal(exhibitorWorkId);
  if ("error" in r) return r.error;
  const { obra, usuario } = r;
  if (!esClaveDeSubidaExpositor(clave, obra.activityId, obra.id)) return NO_ENCONTRADO;
  const descartar = () => borrarPrivado(clave).catch(() => {});
  try {
    const meta = await cabeceraPrivado(clave);
    if (!meta) return NO_ENCONTRADO;
    if (meta.bytes > ORIGINAL_EXPOSITOR_MAX_BYTES) {
      await descartar();
      return fallo(`El original puede pesar hasta ${ORIGINAL_EXPOSITOR_MAX_BYTES / (1024 * 1024)} MB.`);
    }
    const inicio = await leerInicioPrivado(clave);
    const mime = inicio ? tipoPorFirma(inicio) : null;
    if (!mime) {
      await descartar();
      return fallo("El archivo no es un JPG, TIFF o PNG válido. Quedó el original anterior, si había uno.");
    }
    const limpio = nombreOriginalLimpio(nombre);
    await copiarPrivado(clave, claveDeOriginalExpositor(obra.activityId, obra.id), {
      contentType: mime,
      metadata: {
        ...(limpio ? { nombre: codificarNombre(limpio) } : {}),
        bytes: String(meta.bytes),
        tipo: mime,
        "subido-por": String(usuario.id),
      },
    });
    await descartar();
    revalidatePath(`/panel/expositor/${obra.exhibitor.id}`);
    revalidatePath(`/panel/muestras/${obra.activityId}/expositores`);
    return { ok: true, original: { nombre: limpio, bytes: meta.bytes, mime } };
  } catch (err) {
    console.error("[muestras][expositores] confirmar original:", err instanceof Error ? err.message : String(err));
    await descartar();
    return SIN_BUCKET;
  }
}
