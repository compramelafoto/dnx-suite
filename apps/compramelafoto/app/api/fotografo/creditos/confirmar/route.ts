import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { Role } from "@/lib/prisma";
import { creditsEnabled } from "@/lib/credits/config";
import { confirmArsCreditPayment } from "@/lib/credits/mp-purchase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Al volver de Mercado Pago: acredita ya, sin esperar el aviso. Sólo pagos del propio fotógrafo. */
export async function POST(req: Request) {
  const { error, user } = await requireAuth([Role.PHOTOGRAPHER, Role.LAB_PHOTOGRAPHER]);
  if (error || !user) return NextResponse.json({ error: error || "No autorizado." }, { status: 401 });
  if (!creditsEnabled()) return NextResponse.json({ error: "No disponible." }, { status: 404 });
  const body = (await req.json().catch(() => ({}))) as { paymentId?: unknown };
  const paymentId = String(body.paymentId ?? "").trim();
  if (!/^\d+$/.test(paymentId)) return NextResponse.json({ error: "Falta el pago." }, { status: 400 });
  try {
    return NextResponse.json(await confirmArsCreditPayment(paymentId, user.id));
  } catch {
    return NextResponse.json({ error: "Todavía no pudimos confirmar el pago." }, { status: 502 });
  }
}
