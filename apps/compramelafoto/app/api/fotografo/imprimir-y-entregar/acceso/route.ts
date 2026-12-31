import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { Role } from "@/lib/prisma";
import { puedeVerImprimirYEntregar } from "@/lib/imprimir-y-entregar/acceso";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** ¿Este fotógrafo ve «Imprimir y entregar»? Ante cualquier falla, no. */
export async function GET() {
  const { error, user } = await requireAuth([Role.PHOTOGRAPHER, Role.LAB_PHOTOGRAPHER]);
  if (error || !user) return NextResponse.json({ enabled: false });
  try {
    return NextResponse.json({ enabled: await puedeVerImprimirYEntregar(user.id) });
  } catch {
    return NextResponse.json({ enabled: false });
  }
}
