import { NextResponse } from "next/server";
import { designErrorResponse } from "@/lib/design-v2/http";
import { caraDeDiseno } from "@/lib/design-v2/miniaturas-de-diseno";
import { codigoDeLaRuta } from "@/lib/print-batches/entrega-del-pedido";
import { puedeVerDiseno } from "@/lib/entrega-qr/reglas";
import { contextoDelSobre } from "@/lib/entrega-qr/vista";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

type Ctx = { params: Promise<{ codigo: string; id: string }> };

const NO_ENCONTRADO = () =>
  NextResponse.json({ ok: false, error: "Diseño no encontrado" }, { status: 404, headers: { "cache-control": "private, no-store" } });

/**
 * GET /api/e/[codigo]/diseno/[id]/miniatura?cara=N&v=sello — una cara del librito. Mismas reglas
 * que la lista de miniaturas: sólo quien ve diseños y sólo diseños de ese pedido (si no, 404).
 */
export async function GET(req: Request, context: Ctx) {
  const { codigo: crudo, id: idCrudo } = await context.params;
  const id = Number(idCrudo);
  const codigo = codigoDeLaRuta(crudo);
  if (!codigo || !Number.isInteger(id) || id <= 0) return NO_ENCONTRADO();
  const c = await contextoDelSobre(codigo);
  if (typeof c === "string" || !puedeVerDiseno(c.actor, c.p.disenos, id)) return NO_ENCONTRADO();
  const cara = Number(new URL(req.url).searchParams.get("cara") ?? "1");
  try {
    const out = await caraDeDiseno(id, { id: c.p.duenoId, role: "PHOTOGRAPHER" }, cara);
    if (!out) return NextResponse.json({ ok: false, error: "Esa cara no existe." }, { status: 404 });
    return new Response(new Uint8Array(out.jpg), {
      headers: { "content-type": "image/jpeg", "cache-control": "private, max-age=86400" },
    });
  } catch (err) {
    return designErrorResponse(err, "miniatura de diseño (QR)");
  }
}
