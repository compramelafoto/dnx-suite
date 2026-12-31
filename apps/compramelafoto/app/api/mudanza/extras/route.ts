import { NextRequest, NextResponse } from "next/server";
import { aplicarOperacion } from "@/lib/mudanza/extras";
import { guardarExtrasMudanza, leerExtrasMudanza } from "@/lib/mudanza/store";
import { requireMudanzaAdmin } from "../_auth";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!(await requireMudanzaAdmin())) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  return NextResponse.json({ extras: await leerExtrasMudanza() });
}

/** Un cambio por vez: { op: "guardarTarea" | "borrarTarea" | "guardarGasto" | "borrarGasto", ... }. */
export async function POST(req: NextRequest) {
  if (!(await requireMudanzaAdmin())) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const r = aplicarOperacion(await leerExtrasMudanza(), await req.json().catch(() => null));
  if ("error" in r) return NextResponse.json({ error: r.error }, { status: 400 });
  await guardarExtrasMudanza(r);
  return NextResponse.json({ extras: r });
}
