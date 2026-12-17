import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { Role } from "@/lib/prisma";
import { darDeBaja, estadoDelCodigo } from "@/lib/equipo/servicio";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SIN_CACHE = { "Cache-Control": "private, no-store" };
const ROLES = [Role.PHOTOGRAPHER, Role.LAB_PHOTOGRAPHER];

function idValido(crudo: string): number | null {
  const n = Number(crudo);
  return /^\d+$/.test(crudo) && Number.isSafeInteger(n) && n > 0 && n <= 2147483647 ? n : null;
}

/** GET: estado del código (ESPERANDO / VINCULADO / VENCIDO) para que la PC sepa cuándo cerrar el QR. */
export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { error, user } = await requireAuth(ROLES);
  if (error || !user) return NextResponse.json({ error: "No autorizado" }, { status: 401, headers: SIN_CACHE });
  const id = idValido((await ctx.params).id);
  const estado = id === null ? null : await estadoDelCodigo(user.id, id);
  if (!estado) return NextResponse.json({ error: "No encontré ese celular." }, { status: 404, headers: SIN_CACHE });
  return NextResponse.json({ estado }, { headers: SIN_CACHE });
}

/** DELETE: da de baja el celular (deja de servir enseguida). */
export async function DELETE(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { error, user } = await requireAuth(ROLES);
  if (error || !user) return NextResponse.json({ error: "No autorizado" }, { status: 401, headers: SIN_CACHE });
  const id = idValido((await ctx.params).id);
  const ok = id !== null && (await darDeBaja(user.id, id));
  if (!ok) return NextResponse.json({ error: "No encontré ese celular." }, { status: 404, headers: SIN_CACHE });
  return new NextResponse(null, { status: 204, headers: SIN_CACHE });
}
