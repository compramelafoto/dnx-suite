/**
 * QR único de entrega.
 * - GET: la vista del código según quién escanea (sin sesión sólo el estado). Si abre un organizador
 *   de la escuela con sesión, queda registrado «en poder de la escuela».
 * - POST { accion: "LISTO" | "ENTREGADO" | "RECIBIDO" }: mueve el pedido si el actor puede.
 * Nada se marca al abrir sin sesión: WhatsApp y los lectores de QR abren los enlaces solos.
 */
import { NextResponse, type NextRequest } from "next/server";
import { checkRateLimit } from "@/lib/rate-limit";
import { CODIGO_INVALIDO, codigoDeLaRuta } from "@/lib/print-batches/entrega-del-pedido";
import { accionesPermitidas, type Accion } from "@/lib/entrega-qr/reglas";
import { ejecutarAccion } from "@/lib/entrega-qr/servicio";
import { contextoDelSobre, userIdParaElHistorial, vistaDelSobre } from "@/lib/entrega-qr/vista";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ codigo: string }> };

const CABECERAS = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex, nofollow" };
const ERROR_GENERICO = "No se pudo actualizar el pedido. Probá de nuevo.";
const NO_PODES = "No podés hacer eso con este pedido.";

function responder(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, { status, headers: CABECERAS });
}

/** «RECIBIDO_POR_CLIENTE» es el nombre que usaba la página vieja del sobre. */
function aAccion(v: unknown): Accion | null {
  if (v === "LISTO" || v === "ENTREGADO" || v === "RECIBIDO") return v;
  return v === "RECIBIDO_POR_CLIENTE" ? "RECIBIDO" : null;
}

export async function GET(_req: NextRequest, ctx: Ctx) {
  try {
    const codigo = codigoDeLaRuta((await ctx.params).codigo);
    if (!codigo) return responder({ ok: false, error: CODIGO_INVALIDO }, 404);
    const vista = await vistaDelSobre(codigo, { abrir: true });
    if (vista === "INVALIDO") return responder({ ok: false, error: CODIGO_INVALIDO }, 404);
    if (vista === "SIN_SECRETO") {
      console.error("QR ENTREGA >>> falta SCHOOL_DELIVERY_QR_SECRET / CRON_SECRET");
      return responder({ ok: false, error: ERROR_GENERICO }, 500);
    }
    return responder({ ok: true, vista });
  } catch (err) {
    console.error("QR ENTREGA GET ERROR >>>", err);
    return responder({ ok: false, error: ERROR_GENERICO }, 500);
  }
}

export async function POST(req: NextRequest, ctx: Ctx) {
  try {
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "sin-ip";
    const limite = checkRateLimit({ key: `entrega-qr:${ip}`, limit: 30, windowMs: 60_000 });
    if (!limite.allowed) return responder({ ok: false, error: "Demasiados intentos. Probá en un minuto." }, 429);

    const codigo = codigoDeLaRuta((await ctx.params).codigo);
    const body = (await req.json().catch(() => null)) as { accion?: unknown } | null;
    const accion = aAccion(body?.accion);
    if (!accion) return responder({ ok: false, error: "Acción desconocida." }, 400);
    if (!codigo) return responder({ ok: false, error: CODIGO_INVALIDO }, 404);

    const c = await contextoDelSobre(codigo);
    if (c === "INVALIDO") return responder({ ok: false, error: CODIGO_INVALIDO }, 404);
    if (c === "SIN_SECRETO") {
      console.error("QR ENTREGA >>> falta SCHOOL_DELIVERY_QR_SECRET / CRON_SECRET");
      return responder({ ok: false, error: ERROR_GENERICO }, 500);
    }
    if (!accionesPermitidas(c.actor, c.p.reglas).includes(accion)) {
      return responder({ ok: false, error: NO_PODES }, 403);
    }
    const hecho = await ejecutarAccion(c.p, c.actor, accion, userIdParaElHistorial(c.actor, c.p, c.sesion), c.dispositivo);
    if (!hecho.ok) return responder({ ok: false, error: hecho.error }, 409);

    // Se vuelve a leer: devuelve el estado de ahora.
    const vista = await vistaDelSobre(codigo, { abrir: false });
    if (typeof vista === "string") return responder({ ok: true, vista: null });
    return responder({ ok: true, vista });
  } catch (err) {
    console.error("QR ENTREGA POST ERROR >>>", err);
    return responder({ ok: false, error: ERROR_GENERICO }, 500);
  }
}
