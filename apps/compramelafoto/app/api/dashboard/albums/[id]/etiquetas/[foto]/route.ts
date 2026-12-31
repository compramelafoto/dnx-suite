import { NextRequest } from "next/server";
import { getAuthUser } from "@/lib/auth";
import { fotosParaEtiquetar } from "@/lib/fiesta-gratis/mis-fotos";
import { responderFoto } from "@/lib/fiesta-gratis/responder-foto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Foto para armar la historia: sólo para el dueño del álbum. */
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string; foto: string }> }) {
  const { id, foto } = await ctx.params;
  const user = await getAuthUser();
  const datos = user && Number.isInteger(Number(id)) ? await fotosParaEtiquetar(Number(id), user.id) : null;
  return responderFoto(datos?.fotos.find((f) => f.id === Number(foto)), req.nextUrl.searchParams.get("ver") === "1");
}
