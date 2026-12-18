import { NextRequest, NextResponse } from "next/server";
import { canjearCodigo } from "@/lib/equipo/servicio";
import { COOKIE_EQUIPO, DURACION_VINCULO_DIAS } from "@/lib/equipo/reglas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SIN_CACHE = { "Cache-Control": "private, no-store" };

/** POST: el celular canjea el código del QR de vinculación y recibe su cookie de 180 días. */
export async function POST(req: NextRequest) {
  let codigo: unknown;
  try {
    codigo = ((await req.json()) as { codigo?: unknown })?.codigo;
  } catch {
    return NextResponse.json({ error: "No pude leer el código." }, { status: 400, headers: SIN_CACHE });
  }
  if (typeof codigo !== "string" || !codigo.trim()) {
    return NextResponse.json({ error: "Falta el código." }, { status: 400, headers: SIN_CACHE });
  }

  const r = await canjearCodigo(codigo.trim());
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: 400, headers: SIN_CACHE });

  const res = NextResponse.json(
    { nombre: r.dispositivo.nombre, fotografo: r.dispositivo.fotografo, venceAt: r.dispositivo.venceAt },
    { headers: SIN_CACHE },
  );
  res.cookies.set(COOKIE_EQUIPO, r.token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: DURACION_VINCULO_DIAS * 24 * 60 * 60,
  });
  return res;
}
