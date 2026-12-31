"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireActiveWorkspaceRole } from "@/lib/access/active-context";
import { cambiarEstudio, cambiarPersona, desconectar, type Resultado } from "@/lib/conector/ajustes";

const RUTA = "/workspace/configuracion/claude";

/** El espacio y el rol salen siempre de la sesión; el permiso lo mira cada función de `lib/conector/ajustes`. */
async function quien() {
  const { workspace, role } = await requireActiveWorkspaceRole();
  return { workspaceId: workspace.id, role };
}

function volver(r: Resultado): void {
  revalidatePath(RUTA);
  if (!r.ok) redirect(`${RUTA}?error=${encodeURIComponent(r.error)}`);
  redirect(RUTA);
}

export async function cambiarEstudioAction(fd: FormData): Promise<void> {
  volver(await cambiarEstudio(await quien(), fd.get("encendido") === "1"));
}

export async function cambiarPersonaAction(fd: FormData): Promise<void> {
  volver(await cambiarPersona(await quien(), Number(fd.get("userId")), fd.get("habilitada") === "1"));
}

export async function desconectarAction(fd: FormData): Promise<void> {
  volver(await desconectar(await quien(), String(fd.get("conexionId") ?? ""), new Date()));
}
