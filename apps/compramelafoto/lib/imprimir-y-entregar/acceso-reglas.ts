/** Quién ve «Imprimir y entregar» mientras está en prueba. Mismo formato que el acceso a campañas. */
import { campaignAccessAllows, parseCampaignAccess } from "@/lib/email-marketing/campaign-access-rules";

/** `SystemSettings.key`. Valor: {"mode":"pilot","userIds":[…]} o {"mode":"all"}. */
export const ACCESO_KEY = "clf_imprimir_y_entregar_access";

export function puedeVer(ajuste: { value: string | null; isActive: boolean } | null, userId: number): boolean {
  if (!ajuste?.isActive) return false;
  return campaignAccessAllows(parseCampaignAccess(ajuste.value), userId);
}
