"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@repo/db";
import { requireCoveragesCoordinator } from "@/lib/coverages/access";
import { asegurarAlbumDeLaCobertura } from "@/lib/coverages/album-del-evento-server";
import { emparejarAlbum } from "@/lib/coverages/emparejar-album";
import { cuentaDeLaInstitucion } from "@/lib/coverages/carpeta-ong-server";
import { rutasARevalidar } from "@/lib/coverages/galeria-panel-vista";
import { recordEvent } from "@/lib/coverages/events";
import { albumPorDireccion } from "@/lib/integrations/smugmug/cuenta";
import { leerAlbum } from "@/lib/integrations/smugmug/albumes";

/**
 * Emparejar una entrega con su álbum de SmugMug, o soltarlo.
 *
 * Cáscara: la sesión se pide acá y la regla vive en `lib/coverages/emparejar-album.ts`, con sus
 * dependencias inyectadas. La comprobación de que el álbum existe en la cuenta conectada no se
 * puede saltear — la clave viene del formulario.
 *
 * **Toda escritura filtra por `coverage: { workspaceId }`.** Una entrega de otra institución no se
 * puede emparejar ni entrando por la dirección directa: el `updateMany` no toca ninguna fila y la
 * pantalla dice que no se encontró.
 */

function volverA(coverageId: string, deliverableId: string, cola: string): string {
  return `/coberturas/c/${encodeURIComponent(coverageId)}/emparejar/${encodeURIComponent(deliverableId)}${cola}`;
}

export async function emparejarAction(formData: FormData): Promise<void> {
  const { user, workspace } = await requireCoveragesCoordinator();

  const coverageId = String(formData.get("coverageId") ?? "").trim();
  const deliverableId = String(formData.get("deliverableId") ?? "").trim();
  const loEscrito = String(formData.get("album") ?? "");
  if (!coverageId || !deliverableId) redirect("/coberturas");

  const cuenta = await cuentaDeLaInstitucion(workspace.id);
  if (!cuenta) {
    redirect(volverA(coverageId, deliverableId, "?error=sin_cuenta"));
  }

  const r = await emparejarAlbum(
    {
      workspaceId: workspace.id,
      coverageId,
      deliverableId,
      userId: user.id,
      actorLabel: user.name ?? user.email,
    },
    loEscrito,
    {
      leerAlbum: (albumKey) => leerAlbum(albumKey, cuenta.credencial),
      albumPorDireccion: (direccion) => albumPorDireccion(direccion, cuenta.credencial),
      guardar: async (datos) => {
        const { count } = await prisma.coverageDeliverable.updateMany({
          where: { id: datos.deliverableId, coverage: { workspaceId: datos.workspaceId } },
          data: {
            externalProvider: datos.externalProvider,
            externalAlbumUri: datos.externalAlbumUri,
            externalAlbumKey: datos.externalAlbumKey,
          },
        });
        return count;
      },
      anotar: async (nota) => {
        await recordEvent(prisma, {
          workspaceId: workspace.id,
          entityType: "DELIVERABLE",
          entityId: deliverableId,
          type: "NOTA",
          actorUserId: user.id,
          actorLabel: user.name ?? user.email,
          note: nota,
        });
      },
    },
  );

  if (!r.ok) {
    redirect(volverA(coverageId, deliverableId, `?error=${encodeURIComponent(r.error)}`));
  }

  for (const ruta of rutasARevalidar(coverageId)) revalidatePath(ruta);
  redirect(`/coberturas/c/${encodeURIComponent(coverageId)}?emparejada=1`);
}

/**
 * Suelta el álbum de una entrega. No borra nada en SmugMug: la entrega vuelve a mostrar su enlace
 * guardado, que es como estaba antes de emparejarla.
 */
export async function soltarAlbumAction(formData: FormData): Promise<void> {
  const { user, workspace } = await requireCoveragesCoordinator();

  const coverageId = String(formData.get("coverageId") ?? "").trim();
  const deliverableId = String(formData.get("deliverableId") ?? "").trim();
  if (!coverageId || !deliverableId) redirect("/coberturas");

  const { count } = await prisma.coverageDeliverable.updateMany({
    where: { id: deliverableId, coverage: { workspaceId: workspace.id } },
    data: { externalProvider: null, externalAlbumUri: null, externalAlbumKey: null },
  });

  if (count > 0) {
    await recordEvent(prisma, {
      workspaceId: workspace.id,
      entityType: "DELIVERABLE",
      entityId: deliverableId,
      type: "NOTA",
      actorUserId: user.id,
      actorLabel: user.name ?? user.email,
      note: "Se soltó el álbum de SmugMug de esta entrega. En SmugMug no se borró nada.",
    });
  }

  for (const ruta of rutasARevalidar(coverageId)) revalidatePath(ruta);
  redirect(volverA(coverageId, deliverableId, "?ok=soltada"));
}

/**
 * Crea el álbum del evento ahora, desde la pantalla de emparejar.
 *
 * Existe porque el camino normal —el álbum nace cuando el primer voluntario acepta— no alcanza
 * para lo que ya pasó: las coberturas viejas de Foto Positiva tienen su equipo aceptado desde
 * hace meses y nadie va a volver a aceptar nada. También sirve cuando SmugMug estaba caído en el
 * momento de la aceptación. No crea un segundo álbum si la entrega ya tiene el suyo.
 */
export async function crearAlbumAhoraAction(formData: FormData): Promise<void> {
  const { user, workspace } = await requireCoveragesCoordinator();

  const coverageId = String(formData.get("coverageId") ?? "").trim();
  const deliverableId = String(formData.get("deliverableId") ?? "").trim();
  if (!coverageId || !deliverableId) redirect("/coberturas");

  const r = await asegurarAlbumDeLaCobertura({
    workspaceId: workspace.id,
    coverageId,
    actorUserId: user.id,
    actorLabel: user.name ?? user.email,
  });

  if (!r.creado) {
    redirect(volverA(coverageId, deliverableId, `?error=${encodeURIComponent(avisoDeNoCreado(r.motivo))}`));
  }

  for (const ruta of rutasARevalidar(coverageId)) revalidatePath(ruta);
  redirect(`/coberturas/c/${encodeURIComponent(coverageId)}?emparejada=1`);
}

/** Por qué no se creó, en palabras de quien coordina y no del sistema. */
function avisoDeNoCreado(motivo: "SIN_ACEPTADAS" | "YA_TIENE" | "SIN_CUENTA" | "SMUGMUG_FALLO"): string {
  if (motivo === "SIN_ACEPTADAS") {
    return "Todavía no aceptó nadie: el álbum se crea cuando hay equipo. Si ya tenés el álbum hecho, pegá su clave acá abajo.";
  }
  if (motivo === "YA_TIENE") return "Esta cobertura ya tiene su álbum.";
  if (motivo === "SIN_CUENTA") {
    return "La institución no tiene SmugMug conectado. Se conecta desde Configuración → Integraciones.";
  }
  return "SmugMug no pudo crear el álbum en este momento. Probá de nuevo en un rato.";
}
