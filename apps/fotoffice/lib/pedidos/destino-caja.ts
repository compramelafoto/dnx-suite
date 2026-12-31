import "server-only";
import { prisma } from "@repo/db";
import { resolveDepositTarget } from "@/lib/cash/auto-deposit";
import { CASH_MODULE_KEY } from "@/lib/cash/constants";
import { isModuleEnabledForWorkspace } from "@/lib/modules/gating";
import type { MedioCobro } from "./constantes";

export type DestinoCaja = { ok: true; id: string; nombre: string } | { ok: false; motivo: "SIN_CAJA" | "SIN_CUENTA" };

/**
 * En qué cuenta de Caja va a entrar un cobro (o de cuál sale un pago) según el medio. Sólo lee, para
 * mostrarlo antes de anotar: la misma regla y las mismas cuentas que usan `cobros` y `cuentas-pagar`.
 */
export async function destinoDeCaja(workspaceId: string, medio: MedioCobro): Promise<DestinoCaja> {
  if (!(await isModuleEnabledForWorkspace(workspaceId, CASH_MODULE_KEY))) return { ok: false, motivo: "SIN_CAJA" };
  const accounts = await prisma.cashAccount.findMany({
    where: { workspaceId, isActive: true },
    select: { id: true, name: true, kind: true, isDefault: true, isVault: true },
    orderBy: { order: "asc" },
  });
  const d = resolveDepositTarget({ cashEnabled: true, paymentMethod: medio, accounts, categories: [], categoryName: "" });
  return d.ok ? { ok: true, id: d.accountId, nombre: accounts.find((a) => a.id === d.accountId)!.name } : { ok: false, motivo: "SIN_CUENTA" };
}
