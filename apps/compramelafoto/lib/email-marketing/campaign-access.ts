/** Acceso a campañas por fotógrafo (servidor). Reglas: ./campaign-access-rules.ts */
import { prisma } from "@/lib/prisma";
import { campaignsEnabled } from "./photographer-campaign-rules";
import {
  CAMPAIGN_ACCESS_SETTING_KEY,
  campaignAccessAllows,
  parseCampaignAccess,
  type CampaignAccess,
} from "./campaign-access-rules";

export async function getCampaignAccess(): Promise<CampaignAccess> {
  const row = await prisma.systemSettings.findUnique({ where: { key: CAMPAIGN_ACCESS_SETTING_KEY } });
  return parseCampaignAccess(row?.isActive === false ? null : row?.value);
}

/** Interruptor general encendido y el fotógrafo habilitado (piloto o todos). */
export async function campaignsAllowedFor(userId: number): Promise<boolean> {
  if (!campaignsEnabled()) return false;
  return campaignAccessAllows(await getCampaignAccess(), userId);
}

export async function saveCampaignAccess(access: CampaignAccess): Promise<void> {
  const value = JSON.stringify(access);
  await prisma.systemSettings.upsert({
    where: { key: CAMPAIGN_ACCESS_SETTING_KEY },
    create: { key: CAMPAIGN_ACCESS_SETTING_KEY, value, description: "Quién puede usar las campañas de correo de CLF" },
    update: { value, isActive: true },
  });
}
