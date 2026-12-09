import { NextResponse } from "next/server";
import { contextoCapacitaciones } from "@/lib/capacitaciones/acceso";
import { esSlugValido } from "@/lib/capacitaciones/catalogo";
import { guardarEvaluacion, guardarTareas, vistaDelAlumno } from "@/lib/capacitaciones/practica";
import { correccionesDe, estadoDe, guardarEstado, practicaDe } from "@/lib/capacitaciones/respuestas";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const PRIVADO = { "Cache-Control": "private, no-store" } as const;
const MAX_CUERPO = 64 * 1024;

function error(mensaje: string, status: number) {
  return NextResponse.json({ error: mensaje }, { status, headers: PRIVADO });
}

/**
 * Las respuestas de la persona que tiene la sesión a la práctica de un material: el cuaderno
 * las pide al abrirse (GET) y las guarda módulo por módulo (PUT). Cada persona ve y escribe solo
 * lo suyo; las correcciones del dueño se leen acá y se escriben desde «Avance del equipo».
 */
export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const ctx = await contextoCapacitaciones();
  if (!ctx) return error("no encontrado", 404);
  const { slug } = await params;
  if (!esSlugValido(slug)) return error("no encontrado", 404);
  const [estado, correcciones] = await Promise.all([estadoDe(ctx.workspaceId, slug, ctx.userId), correccionesDe(ctx.workspaceId, slug, ctx.userId)]);
  return NextResponse.json(vistaDelAlumno(estado, correcciones), { headers: PRIVADO });
}

export async function PUT(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  // JSON obligatorio: un formulario de otro sitio no puede mandarlo sin permiso del navegador.
  if (!(request.headers.get("content-type") ?? "").includes("application/json")) return error("formato no admitido", 415);
  const origen = request.headers.get("origin");
  if (origen && origen !== new URL(request.url).origin) return error("origen no permitido", 403);

  const ctx = await contextoCapacitaciones();
  if (!ctx) return error("no encontrado", 404);
  const { slug } = await params;
  if (!esSlugValido(slug)) return error("no encontrado", 404);

  const crudo = await request.text();
  if (crudo.length > MAX_CUERPO) return error("Las respuestas son demasiado largas.", 413);
  let cuerpo: Record<string, unknown>;
  try {
    cuerpo = JSON.parse(crudo) as Record<string, unknown>;
  } catch {
    return error("formato no admitido", 400);
  }
  const modulo = typeof cuerpo?.modulo === "string" ? cuerpo.modulo : "";

  const practica = await practicaDe(ctx.workspaceId, slug);
  if (!practica) return error("Este material no tiene tareas.", 404);
  const estado = await estadoDe(ctx.workspaceId, slug, ctx.userId);
  const ahora = new Date();
  const r =
    cuerpo.tipo === "evaluacion"
      ? guardarEvaluacion(estado, practica, modulo, cuerpo.elegidas, ahora)
      : cuerpo.tipo === "tareas"
        ? guardarTareas(estado, practica, modulo, cuerpo.tareas, ahora)
        : ({ ok: false, error: "formato no admitido" } as const);
  if (!r.ok) return error(r.error, 400);

  await guardarEstado(ctx.workspaceId, slug, ctx.userId, r.valor);
  const correcciones = await correccionesDe(ctx.workspaceId, slug, ctx.userId);
  return NextResponse.json(vistaDelAlumno(r.valor, correcciones), { headers: PRIVADO });
}
