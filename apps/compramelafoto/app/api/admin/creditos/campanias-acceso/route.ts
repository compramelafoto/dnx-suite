import { NextResponse } from "next/server";
import { Role } from "@prisma/client";
import { requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { parsePilotIdsInput } from "@/lib/email-marketing/campaign-access-rules";
import { saveCampaignAccess } from "@/lib/email-marketing/campaign-access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Guarda quién usa las campañas: piloto (lista de usuarios) o todos. Sólo administradores. */
export async function POST(req: Request) {
  const { error, user } = await requireAuth([Role.ADMIN]);
  if (error || !user) return NextResponse.json({ error: error || "No autorizado." }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { mode?: unknown; userIds?: unknown };
  const mode = body.mode === "all" ? "all" : "pilot";
  const parsed = parsePilotIdsInput(typeof body.userIds === "string" ? body.userIds : "");
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const found = await prisma.user.findMany({
    where: { id: { in: parsed.userIds }, role: { in: [Role.PHOTOGRAPHER, Role.LAB_PHOTOGRAPHER] } },
    select: { id: true },
  });
  const ok = new Set(found.map((u) => u.id));
  const missing = parsed.userIds.filter((id) => !ok.has(id));
  if (missing.length) {
    return NextResponse.json({ error: `Estos números no son fotógrafos: ${missing.slice(0, 5).join(", ")}` }, { status: 400 });
  }
  await saveCampaignAccess({ mode, userIds: parsed.userIds });
  return NextResponse.json({ ok: true, mode, userIds: parsed.userIds });
}
