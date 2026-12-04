import { NextResponse } from "next/server";
import { firmaValida, mismoTextoSeguro } from "@/lib/bandeja/webhook";
import { leerAvisosDeFormulario } from "@/lib/meta-formularios/formulario";
import { configuracionDeFormularios, registrarFormulario } from "@/lib/meta-formularios/servidor";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * Webhook de los formularios instantáneos de los anuncios de Meta («Clientes potenciales»).
 *
 * Se configura en la misma app de Meta que WhatsApp → Webhooks → objeto «Page», campo `leadgen`,
 * apuntando a `https://fotoffice.com/api/webhooks/meta-formularios`, y la página que corre los
 * anuncios se suscribe a la app (`POST /{page-id}/subscribed_apps?subscribed_fields=leadgen`).
 * - `GET`: verificación; compara `hub.verify_token` con `META_FORMULARIOS_VERIFY_TOKEN` (o, si no
 *   está, con `WHATSAPP_WEBHOOK_VERIFY_TOKEN`, la misma app).
 * - `POST`: firmado con `x-hub-signature-256` (HMAC-SHA256 con `WHATSAPP_APP_SECRET`). Cada aviso
 *   trae sólo el id: las respuestas se piden a Meta con `META_FORMULARIOS_TOKEN` y la consulta entra
 *   en `META_FORMULARIOS_WORKSPACE_ID`. Sin esas variables la ruta no existe (404).
 */
export async function GET(request: Request) {
  // Un token propio para esta suscripción (lo crea scripts/conectar-formularios-meta.sh); si no
  // está, el de WhatsApp (la misma app).
  const token = (process.env.META_FORMULARIOS_VERIFY_TOKEN || process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN)?.trim();
  if (!token) return NextResponse.json({ error: "no disponible" }, { status: 404 });

  const q = new URL(request.url).searchParams;
  if (q.get("hub.mode") === "subscribe" && mismoTextoSeguro(q.get("hub.verify_token") ?? "", token)) {
    return new Response(q.get("hub.challenge") ?? "", {
      status: 200,
      headers: { "content-type": "text/plain", "x-content-type-options": "nosniff" },
    });
  }
  return NextResponse.json({ error: "prohibido" }, { status: 403 });
}

export async function POST(request: Request) {
  const secreto = process.env.WHATSAPP_APP_SECRET?.trim();
  const config = configuracionDeFormularios();
  if (!secreto || !config) return NextResponse.json({ error: "no disponible" }, { status: 404 });

  const bytes = Buffer.from(await request.arrayBuffer());
  if (!firmaValida(bytes, request.headers.get("x-hub-signature-256"), secreto)) {
    return NextResponse.json({ error: "firma inválida" }, { status: 401 });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(bytes.toString("utf8"));
  } catch {
    return NextResponse.json({ error: "cuerpo inválido" }, { status: 400 });
  }

  const avisos = leerAvisosDeFormulario(payload);
  if (avisos.length === 0) return NextResponse.json({ ok: true, ignored: true });

  const resultados: string[] = [];
  for (const aviso of avisos) {
    try {
      resultados.push(await registrarFormulario(config.workspaceId, config.token, aviso));
    } catch (error) {
      const e = error as { name?: string; code?: string } | null;
      console.error("[meta-formularios] no se pudo registrar un formulario", { error: e?.name ?? "desconocido", codigo: e?.code ?? null });
      resultados.push("ERROR");
    }
  }
  // Si alguno no entró, 500: Meta reintenta y lo que ya entró se reconoce como repetido.
  const fallo = resultados.some((r) => r === "META_FALLO" || r === "ALTA_FALLO" || r === "ERROR");
  if (fallo) return NextResponse.json({ error: "no se pudo registrar", resultados }, { status: 500 });
  return NextResponse.json({ ok: true, resultados });
}
