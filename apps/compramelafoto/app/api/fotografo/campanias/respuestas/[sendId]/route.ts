import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { Role } from "@/lib/prisma";
import { campaignsAllowedFor } from "@/lib/email-marketing/campaign-access";
import { openThread, replyInThread } from "@/lib/email-marketing/photographer-inbox";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ sendId: string }> };

async function photographer() {
  const { error, user } = await requireAuth([Role.PHOTOGRAPHER, Role.LAB_PHOTOGRAPHER]);
  if (error || !user) return { res: NextResponse.json({ error: error || "No autorizado." }, { status: 401 }) };
  if (!(await campaignsAllowedFor(user.id))) return { res: NextResponse.json({ error: "No disponible." }, { status: 404 }) };
  return { user };
}

/** Una conversación completa (marca como leído lo recibido). */
export async function GET(_req: Request, ctx: Ctx) {
  const p = await photographer();
  if (!p.user) return p.res;
  const { sendId } = await ctx.params;
  const messages = await openThread(p.user.id, sendId);
  if (!messages) return NextResponse.json({ error: "No encontramos esa conversación." }, { status: 404 });
  return NextResponse.json({ messages });
}

/** Contestar desde el panel. */
export async function POST(req: Request, ctx: Ctx) {
  const p = await photographer();
  if (!p.user) return p.res;
  const { sendId } = await ctx.params;
  const body = (await req.json().catch(() => ({}))) as { body?: unknown };
  try {
    const r = await replyInThread(p.user.id, sendId, body.body);
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch {
    console.error("[bandeja-fotografo] responder falló", { userId: p.user.id });
    return NextResponse.json({ error: "No pudimos mandar la respuesta. Probá de nuevo." }, { status: 500 });
  }
}
