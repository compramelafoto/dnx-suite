import { NextRequest } from "next/server";
import { fotosDelInvitado } from "@/lib/fiesta-gratis/mis-fotos";
import { responderFoto } from "@/lib/fiesta-gratis/responder-foto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Foto de un invitado: `?ver=1` la muestra liviana; sin eso, la descarga en alta. */
export async function GET(req: NextRequest, ctx: { params: Promise<{ token: string; id: string }> }) {
  const { token, id } = await ctx.params;
  const datos = await fotosDelInvitado(token);
  return responderFoto(datos?.fotos.find((f) => f.id === Number(id)), req.nextUrl.searchParams.get("ver") === "1");
}
