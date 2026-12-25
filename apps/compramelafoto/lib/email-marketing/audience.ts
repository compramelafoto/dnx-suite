/**
 * Obtiene destinatarios elegibles para campañas de email marketing
 */

import { prisma } from "@/lib/prisma";
import { buildAudienceWhere, type AudienceFilters } from "./audience-where";

export type { AudienceFilters, AudienceRole } from "./audience-where";

export interface RecipientRow {
  id: number;
  email: string;
  name: string | null;
  firstName: string;
  lastName: string;
  workspaceName: string;
  role: string;
  referralCode: string | null;
  unsubscribeToken: string | null;
}

export async function getAudienceRecipients(
  filters: AudienceFilters,
  options?: { limit?: number; offset?: number }
): Promise<RecipientRow[]> {
  const users = await prisma.user.findMany({
    where: buildAudienceWhere(filters),
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      companyName: true,
      referralCodeOwned: { select: { code: true } },
      unsubscribeToken: true,
    },
    take: options?.limit ?? 50000,
    skip: options?.offset ?? 0,
  });

  return users.map((u) => {
    const parts = (u.name || "").trim().split(/\s+/);
    const firstName = parts[0] || "";
    const lastName = parts.slice(1).join(" ") || "";
    return {
      id: u.id,
      email: u.email,
      name: u.name,
      firstName,
      lastName,
      workspaceName: u.companyName || "ComprameLaFoto",
      role: u.role,
      referralCode: u.referralCodeOwned?.code ?? null,
      unsubscribeToken: u.unsubscribeToken,
    };
  });
}

export async function countAudienceRecipients(filters: AudienceFilters): Promise<number> {
  return prisma.user.count({ where: buildAudienceWhere(filters) });
}
