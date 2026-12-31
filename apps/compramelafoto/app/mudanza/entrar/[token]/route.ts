import { NextRequest, NextResponse } from "next/server";
import { leerTokenFamiliaMudanza } from "@/lib/mudanza/store";
import { MUDANZA_COOKIE_FAMILIA, mismoToken } from "@/app/api/mudanza/_auth";

export const dynamic = "force-dynamic";

/** Enlace para la familia: si la clave es la vigente, deja una cookie y abre la mudanza. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const vigente = await leerTokenFamiliaMudanza();
  const destino = new URL(vigente && mismoToken(token, vigente) ? "/mudanza" : "/mudanza/sin-acceso", req.url);
  const res = NextResponse.redirect(destino);
  if (vigente && mismoToken(token, vigente)) {
    res.cookies.set(MUDANZA_COOKIE_FAMILIA, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 180,
    });
  }
  return res;
}
