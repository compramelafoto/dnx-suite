import "server-only";
import { prisma } from "@/lib/prisma";
import {
  MUDANZA_CONFIG_KEY,
  MUDANZA_KEY_PREFIX,
  MUDANZA_MUEBLE_PREFIX,
  configDesdeValor,
  itemDesdeFila,
  ordenarItems,
  type MudanzaConfig,
  type MudanzaItem,
} from "./packs";

export async function leerConfigMudanza(): Promise<MudanzaConfig> {
  const fila = await prisma.systemSettings.findUnique({ where: { key: MUDANZA_CONFIG_KEY }, select: { value: true } });
  return configDesdeValor(fila?.value);
}

export async function guardarConfigMudanza(config: MudanzaConfig): Promise<void> {
  const value = JSON.stringify(config);
  await prisma.systemSettings.upsert({
    where: { key: MUDANZA_CONFIG_KEY },
    create: { key: MUDANZA_CONFIG_KEY, value, description: "Mudanza: ambientes y destinos" },
    update: { value },
  });
}

/** PACKs y muebles, ordenados por ambiente. */
export async function leerPacksMudanza(config: MudanzaConfig): Promise<MudanzaItem[]> {
  const filas = await prisma.systemSettings.findMany({
    where: { OR: [{ key: { startsWith: MUDANZA_KEY_PREFIX } }, { key: { startsWith: MUDANZA_MUEBLE_PREFIX } }] },
    select: { key: true, value: true },
  });
  return ordenarItems(
    filas.map((f) => itemDesdeFila(f.key, f.value)).filter((p): p is MudanzaItem => p !== null),
    config.ambientes,
  );
}
