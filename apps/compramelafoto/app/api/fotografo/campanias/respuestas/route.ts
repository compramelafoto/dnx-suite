import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { Role } from "@/lib/prisma";
import { campaignsAllowedFor } from "@/lib/email-marketing/campaign-access";
import { inboxEnabled, listInbox } from "@/lib/email-marketing/photographer-inbox";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Conversaciones con clientes que respondieron campañas. */
export async function GET() {
  const { error, user } = await requireAuth([Role.PHOTOGRAPHER, Role.LAB_PHOTOGRAPHER]);
  if (error || !user) return NextResponse.json({ error: error || "No autorizado." }, { status: 401 });
  if (!(await campaignsAllowedFor(user.id))) return NextResponse.json({ error: "No disponible." }, { status: 404 });
  try {
    return NextResponse.json({ active: inboxEnabled(), threads: await listInbox(user.id) });
  } catch {
    console.error("[bandeja-fotografo] GET falló", { userId: user.id });
    return NextResponse.json({ error: "No pudimos cargar tus respuestas." }, { status: 500 });
  }
}
