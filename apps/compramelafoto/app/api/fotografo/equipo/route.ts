import { NextRequest, NextResponse } from "next/server";
import QRCode from "qrcode";
import { requireAuth } from "@/lib/auth";
import { Role } from "@/lib/prisma";
import { celularesDe, crearCodigo } from "@/lib/equipo/servicio";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SIN_CACHE = { "Cache-Control": "private, no-store" };
const ROLES = [Role.PHOTOGRAPHER, Role.LAB_PHOTOGRAPHER];

/** GET: celulares del fotógrafo (vinculados y códigos esperando). */
export async function GET() {
  const { error, user } = await requireAuth(ROLES);
  if (error || !user) return NextResponse.json({ error: "No autorizado" }, { status: 401, headers: SIN_CACHE });
  const celulares = await celularesDe(user.id);
  return NextResponse.json({ celulares }, { headers: SIN_CACHE });
}

/** POST: crea el código de vinculación y devuelve la dirección y el QR para mostrar en la PC. */
export async function POST(req: NextRequest) {
  const { error, user } = await requireAuth(ROLES);
  if (error || !user) return NextResponse.json({ error: "No autorizado" }, { status: 401, headers: SIN_CACHE });

  let nombre: unknown;
  try {
    nombre = ((await req.json()) as { nombre?: unknown })?.nombre;
  } catch {
    nombre = undefined;
  }

  const r = await crearCodigo(user.id, nombre as string);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400, headers: SIN_CACHE });

  const origen = (process.env.NEXT_PUBLIC_APP_URL || req.nextUrl.origin).replace(/\/+$/, "");
  const url = `${origen}/equipo/vincular/${encodeURIComponent(r.codigo)}`;
  const qrDataUrl = await QRCode.toDataURL(url, { margin: 1, width: 320 });
  return NextResponse.json({ id: r.id, url, qrDataUrl, venceAt: r.venceAt }, { headers: SIN_CACHE });
}
