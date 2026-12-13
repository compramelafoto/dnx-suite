import { NextRequest, NextResponse } from "next/server";
import { generateR2Key, uploadToR2 } from "@/lib/r2-client";
import { requireMudanzaAdmin } from "../_auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PERMITIDOS = new Set(["image/jpeg", "image/png", "image/webp"]);
/** La pantalla achica la foto antes de mandarla; esto es sólo un tope. */
const MAX_BYTES = 4 * 1024 * 1024;

export async function POST(req: NextRequest) {
  if (!(await requireMudanzaAdmin())) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "Falta la foto" }, { status: 400 });
  const tipo = (file.type || "").toLowerCase();
  if (!PERMITIDOS.has(tipo)) return NextResponse.json({ error: "Formato no soportado" }, { status: 400 });
  if (file.size > MAX_BYTES) return NextResponse.json({ error: "La foto es demasiado pesada" }, { status: 400 });

  const ext = tipo === "image/png" ? "png" : tipo === "image/webp" ? "webp" : "jpg";
  const key = generateR2Key(`pack.${ext}`, "mudanza");
  try {
    const { url } = await uploadToR2(Buffer.from(await file.arrayBuffer()), key, tipo, { type: "mudanza_pack" });
    return NextResponse.json({ url });
  } catch (e) {
    console.error("POST /api/mudanza/upload", e);
    return NextResponse.json({ error: "No se pudo subir la foto" }, { status: 500 });
  }
}
