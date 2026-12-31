import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { Role } from "@/lib/prisma";
import { leerPedidosDeRetiro } from "@/lib/schools/aviso-de-retiro";
import {
  AvisoInvalido,
  avisarRetiro,
  cargarMensajeDeRetiro,
  contarDestinatariosDeRetiro,
} from "@/lib/schools/aviso-de-retiro-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function fotografo() {
  const { error, user } = await requireAuth([Role.PHOTOGRAPHER, Role.LAB_PHOTOGRAPHER]);
  return error || !user ? null : user;
}

/** GET — el último mensaje de retiro del fotógrafo (o el de ejemplo). */
export async function GET() {
  const user = await fotografo();
  if (!user) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  return NextResponse.json(await cargarMensajeDeRetiro(user.id));
}

/**
 * POST { pedidos: [{ kind, id }], asunto, mensaje, soloContar? } — manda el aviso «Listo para
 * retirar» a las familias de esos pedidos y los pasa a ese paso. Con `soloContar`, sólo dice a
 * cuántas les llegaría.
 */
export async function POST(req: Request) {
  const user = await fotografo();
  if (!user) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const pedidos = leerPedidosDeRetiro(body.pedidos);
    if (pedidos.length === 0) return NextResponse.json({ error: "Elegí al menos un pedido." }, { status: 400 });
    if (body.soloContar === true) return NextResponse.json(await contarDestinatariosDeRetiro(user.id, pedidos));
    const resultado = await avisarRetiro({
      photographerId: user.id,
      pedidos,
      asunto: typeof body.asunto === "string" ? body.asunto : "",
      mensaje: typeof body.mensaje === "string" ? body.mensaje : "",
    });
    return NextResponse.json(resultado);
  } catch (err) {
    if (err instanceof AvisoInvalido) return NextResponse.json({ error: err.message }, { status: 400 });
    console.error("POST /api/fotografo/escolar/aviso-retiro:", err);
    return NextResponse.json({ error: "No pudimos mandar el aviso. Probá de nuevo." }, { status: 500 });
  }
}
