import { NextResponse } from "next/server";
import { Role } from "@prisma/client";
import { requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { parseAdminGrant } from "@/lib/credits/admin-grant";
import { walletCurrencyFor } from "@/lib/credits/ledger";
import { addCreditMovement } from "@/lib/credits/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Bono o compensación en créditos (bolsillo de ganados, con vencimiento). Sólo administradores. */
export async function POST(req: Request) {
  const { error, user } = await requireAuth([Role.ADMIN]);
  if (error || !user) return NextResponse.json({ error: error || "No autorizado." }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const userId = Number(body.userId);
  if (!Number.isInteger(userId) || userId <= 0) return NextResponse.json({ error: "Falta el usuario." }, { status: 400 });
  const target = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, countryCode: true } });
  if (!target) return NextResponse.json({ error: "No existe ese usuario." }, { status: 404 });
  const currency = walletCurrencyFor(target.countryCode);
  const parsed = parseAdminGrant(body, currency, new Date());
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  await addCreditMovement({
    userId,
    currency,
    type: parsed.grant.type,
    bucket: "EARNED",
    amountMinor: parsed.grant.amountMinor,
    expiresAt: parsed.grant.expiresAt,
    note: parsed.grant.note,
    createdByUserId: user.id,
  });
  return NextResponse.json({ ok: true, currency });
}
