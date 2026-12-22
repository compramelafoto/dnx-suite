import "server-only";
import { prisma } from "@repo/db";
import { leerAlbum } from "@/lib/integrations/smugmug/albumes";
import { cuentaDeLaInstitucion } from "./carpeta-ong-server";
import {
  decidirMostrarSubida,
  estaCubriendo,
  type DecisionDeSubida,
} from "./subida-del-voluntario";

/**
 * El enlace con el que este voluntario sube sus fotos, o por qué no lo tiene.
 *
 * Las decisiones están en `subida-del-voluntario.ts`, que se prueba sin base ni red; acá se
 * conectan los cables.
 *
 * **La clave de subida se lee de SmugMug, no de nuestra base.** Así no hay dos verdades: si la
 * coordinación la cambia o la saca desde el panel de SmugMug, el enlace que mostramos la sigue
 * sin que nadie tenga que sincronizar nada. Cuesta un pedido por visita a la pantalla, que es
 * barato al lado de mostrar un enlace que ya no funciona.
 *
 * **Nunca tira.** Es una sección más de una pantalla que tiene que abrir igual: si SmugMug está
 * caído, el voluntario ve el resto de su invitación y no una pantalla de error.
 */
export async function enlaceParaSubir(input: {
  workspaceId: string;
  assignmentId: string;
  estadoDeLaAsignacion: string;
}): Promise<DecisionDeSubida> {
  // Primero lo barato: a quien se dio de baja no hay por qué irle a buscar nada a SmugMug.
  if (!estaCubriendo(input.estadoDeLaAsignacion)) {
    return { mostrar: false, motivo: "NO_ESTA_CUBRIENDO" };
  }

  const entrega = await prisma.coverageDeliverable.findFirst({
    where: {
      kind: "GALERIA",
      coverage: {
        workspaceId: input.workspaceId,
        assignments: { some: { id: input.assignmentId } },
      },
    },
    select: { externalAlbumKey: true },
    orderBy: { createdAt: "asc" },
  });
  const albumKey = entrega?.externalAlbumKey ?? null;
  if (!albumKey) return { mostrar: false, motivo: "SIN_ALBUM" };

  const cuenta = await cuentaDeLaInstitucion(input.workspaceId);
  if (!cuenta) return { mostrar: false, motivo: "SIN_CLAVE_DE_SUBIDA" };

  const leido = await leerAlbum(albumKey, cuenta.credencial);
  if (!leido.ok) return { mostrar: false, motivo: "SIN_CLAVE_DE_SUBIDA" };

  return decidirMostrarSubida({
    estadoDeLaAsignacion: input.estadoDeLaAsignacion,
    nickName: cuenta.nickName,
    albumKey,
    uploadKey: leido.album.uploadKey,
  });
}
