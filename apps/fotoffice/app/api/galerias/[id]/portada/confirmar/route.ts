import { NextResponse } from "next/server";
import { contextoDeGalerias } from "@/lib/galerias/contexto";
import { confirmarPortada } from "@/lib/galerias/portada-y-musica";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** Procesar la portada (leer, una derivada, una subida) entra de sobra en un minuto. */
export const maxDuration = 60;

/**
 * Confirma que el navegador subió la portada y la procesa (vista JPEG). Antes de tocar nada: sesión, workspace, módulo
 * `gallery` encendido y permiso de Gestionar (null = 403 sin decir el motivo); después la clave tiene que ser una subida
 * temporal de portada de esa galería. Cuerpo: `{ "clave": "..." }` en JSON.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await contextoDeGalerias("operar");
  if (!ctx) return NextResponse.json({ error: "No tenés permiso para hacer esto." }, { status: 403 });
  if (!(request.headers.get("content-type") ?? "").toLowerCase().includes("application/json")) {
    return NextResponse.json({ error: "Los datos no son válidos." }, { status: 415 });
  }
  let cuerpo: unknown;
  try {
    cuerpo = await request.json();
  } catch {
    return NextResponse.json({ error: "Los datos no son válidos." }, { status: 400 });
  }
  const clave = cuerpo && typeof cuerpo === "object" ? (cuerpo as { clave?: unknown }).clave : undefined;
  const { id } = await params;
  const r = await confirmarPortada(ctx, id, clave);
  if (!r.ok) return NextResponse.json({ ok: false, error: r.error }, { status: 422 });
  return NextResponse.json({ ok: true });
}
