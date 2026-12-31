import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { Role } from "@/lib/prisma";
import { creditsEnabled } from "@/lib/credits/config";
import { creditsView, walletCurrencyOfUser } from "@/lib/credits/view";
import { getArsPacks } from "@/lib/credits/mp-purchase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Créditos en pesos del fotógrafo argentino (sólo con CLF_CREDITS_ENABLED).
 * Los fotógrafos del exterior ven su saldo en dólares en "Saldo para comisiones".
 */
export async function GET() {
  const { error, user } = await requireAuth([Role.PHOTOGRAPHER, Role.LAB_PHOTOGRAPHER]);
  if (error || !user) return NextResponse.json({ error: error || "No autorizado." }, { status: 401 });
  if (!creditsEnabled()) return NextResponse.json({ error: "No disponible." }, { status: 404 });
  try {
    const currency = await walletCurrencyOfUser(user.id);
    if (currency !== "ARS") return NextResponse.json({ error: "No disponible." }, { status: 404 });
    const [view, packs] = await Promise.all([creditsView(user.id, currency), getArsPacks()]);
    return NextResponse.json({ ...view, packs });
  } catch {
    console.error("[creditos] GET falló");
    return NextResponse.json({ error: "No pudimos cargar tus créditos. Probá de nuevo." }, { status: 500 });
  }
}
