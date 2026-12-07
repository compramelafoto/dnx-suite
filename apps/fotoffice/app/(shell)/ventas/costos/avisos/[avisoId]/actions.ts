"use server";

import { revalidatePath } from "next/cache";
import { requireSalesAdmin } from "@/lib/sales/access";
import { actualizarPreciosDelAviso, dejarAvisoAsi, usarListaCompartida } from "@/lib/labs-compartidos/avisos";

type Resultado<T = object> = ({ ok: true } & T) | { ok: false; error: string };

/** Los avisos se ven en tres lados: el aviso mismo, Costos y márgenes y el tablero. */
function refrescar() {
  revalidatePath("/ventas/costos");
  revalidatePath("/ventas/catalogo");
  revalidatePath("/dashboard");
}

export async function actualizarPreciosAction(avisoId: string, productIds: string[]): Promise<Resultado<{ actualizados: number }>> {
  const { workspace, user } = await requireSalesAdmin();
  const r = await actualizarPreciosDelAviso(workspace.id, avisoId, productIds.slice(0, 2000), user.id);
  if (r.ok) refrescar();
  return r;
}

export async function dejarAsiAction(avisoId: string): Promise<Resultado> {
  const { workspace, user } = await requireSalesAdmin();
  const ok = await dejarAvisoAsi(workspace.id, avisoId, user.id);
  if (!ok) return { ok: false, error: "Este aviso ya se resolvió." };
  refrescar();
  return { ok: true };
}

export async function usarListaCompartidaAction(avisoId: string): Promise<Resultado<{ cambios: number }>> {
  const { workspace } = await requireSalesAdmin();
  const r = await usarListaCompartida(workspace.id, avisoId);
  if (r.ok) refrescar();
  return r;
}
