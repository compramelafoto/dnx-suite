import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { usuarioDeInstagram } from "@/lib/fiesta-gratis/instagram";
import { fotosDelInvitado } from "@/lib/fiesta-gratis/mis-fotos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Guarda el Instagram de quien ya recibió sus fotos y no lo había dejado al registrarse. */
export async function POST(req: NextRequest, ctx: { params: Promise<{ token: string }> }) {
  const datos = await fotosDelInvitado((await ctx.params).token);
  if (!datos) return NextResponse.json({ error: "Este enlace ya no funciona" }, { status: 404 });
  const body = await req.json().catch(() => null);
  const instagram = usuarioDeInstagram(typeof body?.instagram === "string" ? body.instagram : "");
  if (!instagram) {
    return NextResponse.json({ error: "Escribí sólo tu usuario, por ejemplo @juanaperez." }, { status: 400 });
  }
  await prisma.albumInterest.update({ where: { id: datos.interestId }, data: { instagram } });
  return NextResponse.json({ ok: true });
}
