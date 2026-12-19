/**
 * Cron cada 5 minutos: confirma los pagos de Wompi (Colombia) que quedaron sin confirmar (PSE, pestaña
 * cerrada, tarjeta rechazada y después PSE en el mismo widget) y vence los de más de 48 h. Corre aunque CLF_INTL_WOMPI_ENABLED esté apagado: lo ya cobrado se confirma igual.
 * Auth: Bearer CRON_SECRET (o x-cron-secret).
 */
import { NextRequest, NextResponse } from "next/server";
import { sweepPendingWompiAttempts } from "@/lib/international/intl-wompi-sweep";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** No se empiezan intentos nuevos pasados 240 s: el resto queda para la corrida siguiente (5 min). */
const SWEEP_BUDGET_MS = 240_000;

function authorize(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;
  const header = req.headers.get("authorization") || "";
  const bearer = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  const alt = req.headers.get("x-cron-secret")?.trim() || "";
  return bearer === secret || alt === secret;
}

export async function GET(req: NextRequest) {
  if (!process.env.CRON_SECRET?.trim()) {
    return NextResponse.json({ ok: false, error: "CRON_SECRET not configured" }, { status: 503 });
  }
  if (!authorize(req)) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  try {
    const result = await sweepPendingWompiAttempts(new Date(), undefined, { budgetMs: SWEEP_BUDGET_MS });
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    console.error("[intl-wompi-sweep] error", err instanceof Error ? err.message : String(err));
    return NextResponse.json({ ok: false, error: "sweep_failed" }, { status: 502 });
  }
}
