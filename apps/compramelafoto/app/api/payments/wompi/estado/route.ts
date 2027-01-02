import { NextResponse, type NextRequest } from "next/server";
import { checkWompiReturn, type WompiReturnState } from "@/lib/international/intl-wompi-confirm";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Estado del pago de Wompi con el que volvió el comprador (la página de vuelta lo consulta cada
 * 5 s, hasta 2 min). Pública: sólo responde `{ state }`, hace a lo sumo una consulta a Wompi y
 * sólo confirma transacciones cuya referencia es de un intento de ESTE pedido.
 */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const orderId = Number(params.get("orderId"));
  const transactionId = params.get("id") ?? "";
  let state: WompiReturnState;
  try {
    ({ state } = await checkWompiReturn(orderId, transactionId));
  } catch (err) {
    // Wompi caído o respuesta ilegible: se sigue esperando (el cron lo confirma después).
    console.error("[intl-wompi] no se pudo consultar el estado", {
      orderId,
      err: err instanceof Error ? err.message : String(err),
    });
    state = "PENDING";
  }
  return NextResponse.json({ state }, { headers: { "Cache-Control": "no-store" } });
}
