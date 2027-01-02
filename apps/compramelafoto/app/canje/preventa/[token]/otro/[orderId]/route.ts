import { NextRequest, NextResponse } from "next/server";
import { cargarOtrosPacksPorElegir } from "@/lib/preventa-canjeable/otros-packs-por-elegir";
import { createPackAccessTokenForOrder, getOrderIdForPackAccessToken } from "@/lib/preventa-canjeable/pack-access-tokens";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * De un pack a otro de la misma familia. Los links se guardan cifrados y no se pueden volver a
 * leer, así que se crea uno nuevo; los que ya llegaron por correo siguen andando.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ token: string; orderId: string }> }) {
  const { token, orderId } = await params;
  const volver = NextResponse.redirect(new URL(`/canje/preventa/${encodeURIComponent(token)}`, req.url), 303);

  const actual = await getOrderIdForPackAccessToken(token);
  if (!actual.ok) return volver;
  const destino = (await cargarOtrosPacksPorElegir(actual.orderId)).find((p) => String(p.orderId) === orderId);
  if (!destino) return volver;
  const nuevo = await createPackAccessTokenForOrder(destino.orderId, { revokeExisting: false });
  if (!nuevo) return volver;

  return NextResponse.redirect(new URL(`/canje/preventa/${encodeURIComponent(nuevo.token)}`, req.url), 303);
}
