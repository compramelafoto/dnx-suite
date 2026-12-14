import "server-only";
import { prisma } from "@/lib/prisma";
import { MUDANZA_EXTRAS_KEY, extrasDesdeValor, type MudanzaExtras } from "./extras";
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

/** Tareas y gastos. */
export async function leerExtrasMudanza(): Promise<MudanzaExtras> {
  const fila = await prisma.systemSettings.findUnique({ where: { key: MUDANZA_EXTRAS_KEY }, select: { value: true } });
  return extrasDesdeValor(fila?.value);
}

export async function guardarExtrasMudanza(extras: MudanzaExtras): Promise<void> {
  const value = JSON.stringify(extras);
  await prisma.systemSettings.upsert({
    where: { key: MUDANZA_EXTRAS_KEY },
    create: { key: MUDANZA_EXTRAS_KEY, value, description: "Mudanza: tareas y gastos" },
    update: { value },
  });
}

const MUDANZA_FAMILIA_KEY = "mudanza_familia";

/** Clave del enlace para la familia (null = apagado). */
export async function leerTokenFamiliaMudanza(): Promise<string | null> {
  const fila = await prisma.systemSettings.findUnique({ where: { key: MUDANZA_FAMILIA_KEY }, select: { value: true } });
  return fila?.value && fila.value.length >= 20 ? fila.value : null;
}

export async function guardarTokenFamiliaMudanza(token: string | null): Promise<void> {
  if (!token) {
    await prisma.systemSettings.deleteMany({ where: { key: MUDANZA_FAMILIA_KEY } });
    return;
  }
  await prisma.systemSettings.upsert({
    where: { key: MUDANZA_FAMILIA_KEY },
    create: { key: MUDANZA_FAMILIA_KEY, value: token, description: "Mudanza: enlace para la familia" },
    update: { value: token },
  });
}
