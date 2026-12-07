/**
 * Laboratorios que FOTOFFICE puede sincronizar (lista compartida de precios).
 * Protegida con `Authorization: Bearer <CLF_CONSULTA_USUARIOS_SECRET>`.
 */
import { NextResponse } from "next/server";
import { listarLabsParaSync } from "@/lib/labs/lista-compartida/repositorio";
import { autorizadoSync } from "@/lib/labs/lista-compartida/reglas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SIN_CACHE = { "Cache-Control": "no-store" };

export async function GET(req: Request) {
  if (!autorizadoSync(req.headers.get("authorization"), process.env.CLF_CONSULTA_USUARIOS_SECRET)) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401, headers: SIN_CACHE });
  }
  const labs = await listarLabsParaSync();
  return NextResponse.json({ labs }, { headers: SIN_CACHE });
}
