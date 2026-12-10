/**
 * Lista compartida de precios de un laboratorio.
 *   GET  → lista publicada (404 si no hay ninguna)
 *   POST → publica una lista nueva cargada por la plataforma (sólo si el laboratorio no es dueño)
 * Protegida con `Authorization: Bearer <LABS_SYNC_SECRET>`.
 */
import { after, NextResponse } from "next/server";
import { obtenerListaPublicada, publicarLista } from "@/lib/labs/lista-compartida/repositorio";
import { autorizadoSync, validarRenglonesEntrantes } from "@/lib/labs/lista-compartida/reglas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SIN_CACHE = { "Cache-Control": "no-store" };

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: SIN_CACHE });
}

function parseLabId(raw: string): number | null {
  return /^\d+$/.test(raw) && Number(raw) > 0 && Number.isSafeInteger(Number(raw)) ? Number(raw) : null;
}

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: Request, ctx: Ctx) {
  if (!autorizadoSync(req.headers.get("authorization"), process.env.LABS_SYNC_SECRET))
    return json({ error: "No autorizado" }, 401);
  const labId = parseLabId((await ctx.params).id);
  if (labId === null) return json({ error: "labId inválido" }, 400);
  const lista = await obtenerListaPublicada(labId);
  if (!lista) return json({ error: "Sin lista publicada" }, 404);
  return json(lista);
}

async function avisarAFotoffice(labId: number, version: number) {
  const secreto = process.env.LABS_SYNC_SECRET;
  const base = process.env.FOTOFFICE_BASE_URL ?? "https://fotoffice.com";
  try {
    const res = await fetch(`${base}/api/internal/labs/novedad`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${secreto ?? ""}` },
      body: JSON.stringify({ labId, version }),
      signal: AbortSignal.timeout(10_000),
      // Una redirección perdería el secreto: mejor que falle a la vista.
      redirect: "error",
    });
    if (!res.ok) console.error(`[lista-compartida] aviso a FOTOFFICE respondió ${res.status} (lab ${labId} v${version})`);
  } catch (e) {
    console.error(`[lista-compartida] no se pudo avisar a FOTOFFICE (lab ${labId} v${version})`, e);
  }
}

export async function POST(req: Request, ctx: Ctx) {
  if (!autorizadoSync(req.headers.get("authorization"), process.env.LABS_SYNC_SECRET))
    return json({ error: "No autorizado" }, 401);
  const labId = parseLabId((await ctx.params).id);
  if (labId === null) return json({ error: "labId inválido" }, 400);

  let body: Record<string, unknown>;
  try {
    const b = await req.json();
    if (!b || typeof b !== "object" || Array.isArray(b)) throw new Error("cuerpo");
    body = b as Record<string, unknown>;
  } catch {
    return json({ error: "Cuerpo inválido" }, 400);
  }

  if (typeof body.vigencia !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(body.vigencia))
    return json({ error: "vigencia debe ser AAAA-MM" }, 400);
  if (body.nombreArchivo != null && typeof body.nombreArchivo !== "string")
    return json({ error: "nombreArchivo inválido" }, 400);
  const v = validarRenglonesEntrantes(body.renglones);
  if (!v.ok) return json({ error: v.error }, 400);

  let uniones: Record<string, string> = {};
  if (body.uniones != null) {
    const u = body.uniones;
    if (typeof u !== "object" || Array.isArray(u) || Object.values(u as object).some((x) => typeof x !== "string"))
      return json({ error: "uniones inválidas" }, 400);
    uniones = u as Record<string, string>;
  }
  const cargadaPorUserId =
    typeof body.cargadaPorUserId === "number" && Number.isInteger(body.cargadaPorUserId) ? body.cargadaPorUserId : null;

  const r = await publicarLista(labId, {
    vigencia: body.vigencia,
    nombreArchivo: (body.nombreArchivo as string | null | undefined) ?? null,
    renglones: v.renglones,
    uniones,
    confirmarCaida: body.confirmarCaida === true,
    cargadaPorUserId,
  });

  if (r.ok) {
    try {
      after(() => avisarAFotoffice(labId, r.version));
    } catch (e) {
      console.error(`[lista-compartida] no se pudo programar el aviso a FOTOFFICE (lab ${labId} v${r.version})`, e);
    }
    return json({ version: r.version });
  }
  if (r.status === 404) return json({ error: "Laboratorio inexistente" }, 404);
  const { status, ...resto } = r;
  return json({ ...resto, ok: undefined }, status);
}
