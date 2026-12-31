import { NextResponse } from "next/server";
import { designErrorResponse } from "@/lib/design-v2/http";
import { miniaturasDeDiseno } from "@/lib/design-v2/miniaturas-de-diseno";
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
 * GET /api/e/[codigo]/diseno/[id]/miniaturas — las caras del librito de un pedido, para quien
 * escanea el QR del sobre (fotógrafo, administrador o celular del equipo). Igual que las fotos:
 * sin derecho, o con un diseño que no es de ese pedido, responde 404 como si no existiera.
 */
export async function GET(_req: Request, context: Ctx) {
  const { codigo: crudo, id: idCrudo } = await context.params;
  const id = Number(idCrudo);
  const codigo = codigoDeLaRuta(crudo);
  if (!codigo || !Number.isInteger(id) || id <= 0) return NO_ENCONTRADO();
  const c = await contextoDelSobre(codigo);
  if (typeof c === "string" || !puedeVerDiseno(c.actor, c.p.disenos, id)) return NO_ENCONTRADO();
  try {
    // Ya se comprobó que el diseño va en este pedido: se lo pide en nombre del dueño del pedido.
    const { sello, caras } = await miniaturasDeDiseno(id, { id: c.p.duenoId, role: "PHOTOGRAPHER" });
    return NextResponse.json(
      {
        ok: true,
        caras: Array.from(
          { length: caras },
          (_, i) => `/api/e/${encodeURIComponent(codigo)}/diseno/${id}/miniatura?cara=${i + 1}&v=${sello}`,
        ),
      },
      { headers: { "cache-control": "private, no-store" } },
    );
  } catch (err) {
    return designErrorResponse(err, "miniaturas de diseño (QR)");
  }
}
