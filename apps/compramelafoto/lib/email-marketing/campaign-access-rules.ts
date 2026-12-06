/**
 * Quién puede usar las campañas de correo (reglas puras).
 * - "pilot": sólo los fotógrafos de la lista (sin ajuste guardado, la lista está vacía: nadie).
 * - "all": todos los fotógrafos.
 * Además, siempre hace falta CLF_CAMPAIGNS_ENABLED=1 (interruptor general).
 */
export const CAMPAIGN_ACCESS_SETTING_KEY = "clf_campaigns_access";
export const MAX_PILOT_USERS = 200;

export type CampaignAccess = { mode: "pilot" | "all"; userIds: number[] };

const cleanIds = (ids: unknown[]): number[] =>
  [...new Set(ids.map((x) => Number(x)).filter((n) => Number.isInteger(n) && n > 0))].slice(0, MAX_PILOT_USERS);

export function parseCampaignAccess(raw: string | null | undefined): CampaignAccess {
  try {
    const v = raw ? (JSON.parse(raw) as { mode?: unknown; userIds?: unknown }) : {};
    return {
      mode: v.mode === "all" ? "all" : "pilot",
      userIds: Array.isArray(v.userIds) ? cleanIds(v.userIds) : [],
    };
  } catch {
    return { mode: "pilot", userIds: [] };
  }
}

export function campaignAccessAllows(access: CampaignAccess, userId: number): boolean {
  return access.mode === "all" || access.userIds.includes(userId);
}

/** "1203, 805 620" → [1203, 805, 620]. Rechaza lo que no sea un número de usuario. */
export function parsePilotIdsInput(text: string): { ok: true; userIds: number[] } | { ok: false; error: string } {
  const parts = text.split(/[\s,;]+/).map((p) => p.trim()).filter(Boolean);
  const bad = parts.filter((p) => !/^\d+$/.test(p) || Number(p) <= 0);
  if (bad.length) return { ok: false, error: `Esto no es un número de usuario: ${bad.slice(0, 3).join(", ")}` };
  if (parts.length > MAX_PILOT_USERS) return { ok: false, error: `Como mucho ${MAX_PILOT_USERS} fotógrafos en el piloto.` };
  return { ok: true, userIds: cleanIds(parts) };
}
