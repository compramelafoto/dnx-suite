import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { Role } from "@/lib/prisma";
import { campaignsAllowedFor } from "@/lib/email-marketing/campaign-access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** ¿Este fotógrafo ve «Campañas» en el menú? */
export async function GET() {
  const { error, user } = await requireAuth([Role.PHOTOGRAPHER, Role.LAB_PHOTOGRAPHER]);
  if (error || !user) return NextResponse.json({ enabled: false });
  try {
    return NextResponse.json({ enabled: await campaignsAllowedFor(user.id) });
  } catch {
    return NextResponse.json({ enabled: false });
  }
}
