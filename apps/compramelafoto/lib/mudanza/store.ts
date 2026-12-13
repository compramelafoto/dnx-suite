import "server-only";
import { prisma } from "@/lib/prisma";
import {
  MUDANZA_CONFIG_KEY,
  MUDANZA_KEY_PREFIX,
  configDesdeValor,
  ordenarPacks,
  packDesdeFila,
  type MudanzaConfig,
  type MudanzaPack,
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

export async function leerPacksMudanza(config: MudanzaConfig): Promise<MudanzaPack[]> {
  const filas = await prisma.systemSettings.findMany({
    where: { key: { startsWith: MUDANZA_KEY_PREFIX } },
    select: { key: true, value: true },
  });
  return ordenarPacks(
    filas.map((f) => packDesdeFila(f.key, f.value)).filter((p): p is MudanzaPack => p !== null),
    config.ambientes,
  );
}
