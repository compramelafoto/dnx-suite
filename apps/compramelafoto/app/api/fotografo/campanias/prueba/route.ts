import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { Role } from "@/lib/prisma";
import { campaignsAllowedFor } from "@/lib/email-marketing/campaign-access";
import { checkRateLimit } from "@/lib/rate-limit";
import { TEST_SENDS_PER_HOUR } from "@/lib/email-marketing/photographer-campaign-rules";
import { sendCampaignTest } from "@/lib/email-marketing/photographer-campaigns";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Manda la campaña al correo del propio fotógrafo, sin cobrar. */
export async function POST(req: Request) {
  const { error, user } = await requireAuth([Role.PHOTOGRAPHER, Role.LAB_PHOTOGRAPHER]);
  if (error || !user) return NextResponse.json({ errors: [error || "No autorizado."] }, { status: 401 });
  if (!(await campaignsAllowedFor(user.id))) return NextResponse.json({ errors: ["No disponible."] }, { status: 404 });
  const limit = checkRateLimit({ key: `campaign-test:${user.id}`, limit: TEST_SENDS_PER_HOUR, windowMs: 60 * 60 * 1000 });
  if (!limit.allowed) {
    return NextResponse.json({ errors: [`Podés mandarte hasta ${TEST_SENDS_PER_HOUR} pruebas por hora.`] }, { status: 429 });
  }
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  try {
    const r = await sendCampaignTest(user.id, body);
    if (!r.ok) return NextResponse.json({ errors: r.errors }, { status: 400 });
    return NextResponse.json(r);
  } catch {
    console.error("[campanias] prueba falló", { userId: user.id });
    return NextResponse.json({ errors: ["No pudimos mandar la prueba. Probá de nuevo."] }, { status: 500 });
  }
}
