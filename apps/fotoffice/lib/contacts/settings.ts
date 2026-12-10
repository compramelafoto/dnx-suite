import "server-only";
import { prisma } from "@repo/db";

/**
 * El interruptor de "agendar en Google" de cada módulo.
 *
 * Apagar un interruptor NO borra nada: ni el grupo, ni los contactos, ni el vínculo. Los
 * contactos viven en la cuenta de otra persona, y una casilla de nuestra pantalla no puede
 * borrarle datos a nadie. Volver a encenderlo retoma donde había quedado.
 */

export type ContactSyncSetting = {
  moduleKey: string;
  enabled: boolean;
  googleGroupResourceName: string | null;
  lastSyncAt: Date | null;
  lastSyncOk: boolean | null;
  lastSyncMessage: string | null;
  syncedContacts: number;
};

const CAMPOS = {
  moduleKey: true,
  enabled: true,
  googleGroupResourceName: true,
  lastSyncAt: true,
  lastSyncOk: true,
  lastSyncMessage: true,
  syncedContacts: true,
} as const;

export async function listContactSyncSettings(workspaceId: string): Promise<ContactSyncSetting[]> {
  return prisma.workspaceContactSyncSetting.findMany({ where: { workspaceId }, select: CAMPOS });
}

export async function getContactSyncSetting(
  workspaceId: string,
  moduleKey: string,
): Promise<ContactSyncSetting | null> {
  return prisma.workspaceContactSyncSetting.findUnique({
    where: { workspaceId_moduleKey: { workspaceId, moduleKey } },
    select: CAMPOS,
  });
}

export async function setContactSyncEnabled(input: {
  workspaceId: string;
  moduleKey: string;
  enabled: boolean;
  userId: number;
}): Promise<void> {
  const ahora = new Date();
  await prisma.workspaceContactSyncSetting.upsert({
    where: {
      workspaceId_moduleKey: { workspaceId: input.workspaceId, moduleKey: input.moduleKey },
    },
    create: {
      workspaceId: input.workspaceId,
      moduleKey: input.moduleKey,
      enabled: input.enabled,
      enabledByUserId: input.enabled ? input.userId : null,
      enabledAt: input.enabled ? ahora : null,
    },
    // `googleGroupResourceName` no se toca: si vuelven a encenderlo, los contactos siguen
    // en el grupo que ya existía y no se crea uno nuevo.
    update: {
      enabled: input.enabled,
      ...(input.enabled ? { enabledByUserId: input.userId, enabledAt: ahora } : {}),
    },
  });
}

export async function saveGroupResourceName(
  workspaceId: string,
  moduleKey: string,
  groupResourceName: string,
): Promise<void> {
  await prisma.workspaceContactSyncSetting.update({
    where: { workspaceId_moduleKey: { workspaceId, moduleKey } },
    data: { googleGroupResourceName: groupResourceName },
  });
}

export async function recordSyncResult(input: {
  workspaceId: string;
  moduleKey: string;
  ok: boolean;
  message: string | null;
  syncedContacts: number;
}): Promise<void> {
  await prisma.workspaceContactSyncSetting.update({
    where: {
      workspaceId_moduleKey: { workspaceId: input.workspaceId, moduleKey: input.moduleKey },
    },
    data: {
      lastSyncAt: new Date(),
      lastSyncOk: input.ok,
      lastSyncMessage: input.message,
      syncedContacts: input.syncedContacts,
    },
  });
}

/**
 * Los workspaces con ALGÚN módulo encendido, sin repetir y **la que hace más que no se
 * sincroniza, primero**.
 *
 * Sin el `Set`, un workspace con dos módulos encendidos leería la agenda entera dos veces
 * por corrida — el doble de cuota para el mismo resultado.
 *
 * El orden no es un detalle: la corrida tiene un presupuesto de tiempo (la función se corta a
 * los 300 segundos) y una sola institución lo puede consumir entero —la pausa de 750 ms entre
 * escrituras hace que 200 contactos tarden dos minutos y medio—. Con un orden fijo, la que iba
 * segunda no se sincronizaba NUNCA: así quedó la SFPR, un mes entero sin una sola pasada
 * mientras la primera de la lista se llevaba toda la corrida. Atendiendo primero a la más
 * atrasada, cada institución le llega el turno al día siguiente.
 *
 * `nulls: "first"` porque una institución que nunca se sincronizó es la más atrasada de todas.
 */
export async function listWorkspacesWithContactSync(): Promise<string[]> {
  const filas = await prisma.workspaceContactSyncSetting.findMany({
    where: { enabled: true },
    orderBy: [{ lastSyncAt: { sort: "asc", nulls: "first" } }],
    select: { workspaceId: true },
  });
  return [...new Set(filas.map((f) => f.workspaceId))];
}
