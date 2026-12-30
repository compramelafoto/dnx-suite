import { prisma, type Prisma } from "@repo/db";
import { diffCampos, type Actor } from "@/lib/ficha/eventos";
import { CAMPOS_AUDITADOS_CLIENTE } from "./audit";
import type { ClientFormValues } from "./client-form";

/**
 * Guarda cambios de un cliente del espacio y los anota en su historial, todo o nada. Sólo toca los
 * campos presentes. El permiso lo mira quien llama. `false` si no existe o es de otro espacio.
 */
export async function guardarCliente(workspaceId: string, clientId: string, cambios: Partial<ClientFormValues>, actor: Actor): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    // El `where` de un update tiene que ser único: el espacio se verifica leyendo antes, acá adentro.
    const antes = await tx.client.findFirst({ where: { id: clientId, workspaceId } });
    if (!antes) return false;
    await tx.client.update({ where: { id: clientId }, data: cambios });
    const diferencias = diffCampos(antes, cambios, CAMPOS_AUDITADOS_CLIENTE.filter((c) => c in cambios));
    if (Object.keys(diferencias).length > 0) {
      await tx.clientAudit.create({
        data: { workspaceId, clientId, action: "UPDATED", actorUserId: actor.userId, actorLabel: actor.label, changesJson: diferencias as Prisma.InputJsonValue },
      });
    }
    return true;
  });
}
