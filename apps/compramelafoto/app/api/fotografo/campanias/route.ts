import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { Role } from "@/lib/prisma";
import { campaignsAllowedFor } from "@/lib/email-marketing/campaign-access";
import { campaignOverview, sendPhotographerCampaign } from "@/lib/email-marketing/photographer-campaigns";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function photographer() {
  const { error, user } = await requireAuth([Role.PHOTOGRAPHER, Role.LAB_PHOTOGRAPHER]);
  if (error || !user) return { res: NextResponse.json({ error: error || "No autorizado." }, { status: 401 }) };
  if (!(await campaignsAllowedFor(user.id))) return { res: NextResponse.json({ error: "No disponible." }, { status: 404 }) };
  return { user };
}

/** A cuántos clientes llega una campaña, cuánto cuesta y las campañas anteriores. */
export async function GET() {
  const p = await photographer();
  if (!p.user) return p.res;
  try {
    return NextResponse.json(await campaignOverview(p.user.id));
  } catch {
    console.error("[campanias] GET falló", { userId: p.user.id });
    return NextResponse.json({ error: "No pudimos cargar tus campañas." }, { status: 500 });
  }
}

/** Manda una campaña: valida, cobra en créditos y la deja en cola. */
export async function POST(req: Request) {
  const p = await photographer();
  if (!p.user) return p.res;
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  try {
    const r = await sendPhotographerCampaign(p.user.id, body);
    if (!r.ok) return NextResponse.json({ errors: r.errors }, { status: 400 });
    return NextResponse.json(r);
  } catch {
    console.error("[campanias] POST falló", { userId: p.user.id });
    return NextResponse.json({ errors: ["No pudimos mandar la campaña. Probá de nuevo."] }, { status: 500 });
  }
}
