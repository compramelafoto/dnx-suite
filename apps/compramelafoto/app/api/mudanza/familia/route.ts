import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { guardarTokenFamiliaMudanza, leerTokenFamiliaMudanza } from "@/lib/mudanza/store";
import { esAdminMudanza } from "../_auth";

export const dynamic = "force-dynamic";

/** Sólo el dueño ve, crea o apaga el enlace para la familia. */
export async function GET() {
  if (!(await esAdminMudanza())) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  return NextResponse.json({ token: await leerTokenFamiliaMudanza() });
}

/** Crea un enlace nuevo (el anterior deja de servir). */
export async function POST() {
  if (!(await esAdminMudanza())) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const token = randomBytes(18).toString("base64url");
  await guardarTokenFamiliaMudanza(token);
  return NextResponse.json({ token });
}

/** Apaga el enlace: quien entró con él pierde el acceso. */
export async function DELETE() {
  if (!(await esAdminMudanza())) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  await guardarTokenFamiliaMudanza(null);
  return NextResponse.json({ token: null });
}
