import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { dispositivoDelToken } from "@/lib/equipo/servicio";
import { COOKIE_EQUIPO } from "@/lib/equipo/reglas";
import { nombreDelFotografo } from "@/lib/print-batches/puerta-del-lab";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SIN_CACHE = { "Cache-Control": "private, no-store" };

/** GET: ¿este celular está vinculado? Devuelve nombre y fotógrafo (nunca datos del cliente). */
export async function GET(req: NextRequest) {
  const token = req.cookies.get(COOKIE_EQUIPO)?.value;
  const d = await dispositivoDelToken(token);
  if (!d) return NextResponse.json({ vinculado: false }, { headers: SIN_CACHE });

  const [u, fila] = await Promise.all([
    prisma.user.findUnique({ where: { id: d.fotografoId }, select: { name: true, companyName: true } }),
    prisma.dispositivoDeEquipo.findUnique({ where: { id: d.id }, select: { venceAt: true } }),
  ]);
  return NextResponse.json(
    {
      vinculado: true,
      nombre: d.nombre,
      fotografo: nombreDelFotografo(u ?? { name: null, companyName: null }),
      venceAt: fila?.venceAt ?? null,
    },
    { headers: SIN_CACHE },
  );
}
