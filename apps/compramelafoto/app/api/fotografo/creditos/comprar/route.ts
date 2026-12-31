import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { Role } from "@/lib/prisma";
import { creditsEnabled } from "@/lib/credits/config";
import { walletCurrencyOfUser } from "@/lib/credits/view";
import { startArsCreditPurchase } from "@/lib/credits/mp-purchase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Inicia la compra de créditos en pesos. Exige aceptar los términos de créditos. */
export async function POST(req: Request) {
  const { error, user } = await requireAuth([Role.PHOTOGRAPHER, Role.LAB_PHOTOGRAPHER]);
  if (error || !user) return NextResponse.json({ error: error || "No autorizado." }, { status: 401 });
  if (!creditsEnabled()) return NextResponse.json({ error: "No disponible." }, { status: 404 });
  if ((await walletCurrencyOfUser(user.id)) !== "ARS") {
    return NextResponse.json({ error: "Desde el exterior los créditos se cargan con PayPal." }, { status: 400 });
  }
  const body = (await req.json().catch(() => ({}))) as { pesos?: unknown; acceptTerms?: unknown };
  if (body.acceptTerms !== true) {
    return NextResponse.json({ error: "Tenés que aceptar las condiciones de los créditos." }, { status: 400 });
  }
  try {
    const r = await startArsCreditPurchase(user.id, Number(body.pesos));
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 });
    return NextResponse.json({ url: r.url });
  } catch {
    console.error("[creditos] comprar falló", { userId: user.id });
    return NextResponse.json({ error: "No pudimos abrir Mercado Pago. Probá de nuevo." }, { status: 500 });
  }
}
