"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireCoveragesCoordinator } from "@/lib/coverages/access";
import { elegirCarpetaDeOng, padreDe } from "@/lib/coverages/carpeta-ong";
import {
  carpetasParaElegir,
  guardarCarpetaDeOng,
  olvidarCarpetaDeOng,
} from "@/lib/coverages/carpeta-ong-server";

/**
 * Elegir —o soltar— la carpeta de SmugMug de una ONG.
 *
 * Cáscaras a propósito: la sesión se pide acá y la regla vive en `lib/coverages/carpeta-ong.ts`,
 * con sus dependencias inyectadas. La comprobación de que la carpeta existe de verdad en la
 * cuenta **no se puede saltear**: la ruta viene de un campo del formulario.
 */

function pantalla(clientId: string, carpeta: string | null): string {
  const base = `/coberturas/carpetas/${encodeURIComponent(clientId)}`;
  return carpeta ? `${base}?carpeta=${encodeURIComponent(carpeta)}` : base;
}

export async function elegirCarpetaAction(formData: FormData): Promise<void> {
  const { user, workspace } = await requireCoveragesCoordinator();

  const clientId = String(formData.get("clientId") ?? "").trim();
  const folderUrlPath = String(formData.get("folderUrlPath") ?? "").trim();
  if (!clientId) redirect("/coberturas");

  const r = await elegirCarpetaDeOng(
    { workspaceId: workspace.id, clientId, userId: user.id },
    folderUrlPath,
    {
      // Para saber si `/ONGs/Banco` existe hay que pedir las carpetas que cuelgan de `/ONGs`.
      carpetasDisponibles: async () => {
        const lista = await carpetasParaElegir(workspace.id, padreDe(folderUrlPath));
        if (lista.ok) return lista;
        return lista.motivo === "SIN_CUENTA"
          ? { ok: false as const, motivo: "SIN_PERMISO" as const, detalle: null }
          : lista;
      },
      guardar: guardarCarpetaDeOng,
    },
  );

  const volverA = padreDe(folderUrlPath);
  if (!r.ok) {
    redirect(`${pantalla(clientId, volverA)}${volverA ? "&" : "?"}error=${encodeURIComponent(r.error)}`);
  }

  revalidatePath(`/clientes/${clientId}`);
  revalidatePath(pantalla(clientId, null));
  redirect(`${pantalla(clientId, volverA)}${volverA ? "&" : "?"}ok=guardada`);
}

/** Dejar de apuntar a ninguna carpeta. Lo que ya está en SmugMug no se toca. */
export async function soltarCarpetaAction(formData: FormData): Promise<void> {
  const { workspace } = await requireCoveragesCoordinator();

  const clientId = String(formData.get("clientId") ?? "").trim();
  if (!clientId) redirect("/coberturas");

  await olvidarCarpetaDeOng(workspace.id, clientId);
  revalidatePath(`/clientes/${clientId}`);
  revalidatePath(pantalla(clientId, null));
  redirect(`${pantalla(clientId, null)}?ok=soltada`);
}
