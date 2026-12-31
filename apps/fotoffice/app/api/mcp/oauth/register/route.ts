import { conectorEncendido, json, noExiste, preflight } from "@/lib/conector/config";
import { esErrorOAuth, registrarCliente } from "@/lib/conector/oauth";

export const dynamic = "force-dynamic";

/** Registro del programa que se conecta (RFC 7591). Sólo acepta direcciones de regreso de Claude. */
export async function POST(request: Request) {
  if (!conectorEncendido()) return noExiste();
  const cuerpo = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!cuerpo || typeof cuerpo !== "object") return json({ error: "invalid_request", error_description: "El cuerpo debe ser JSON." }, 400);
  const r = await registrarCliente({ nombre: cuerpo.client_name, redirectUris: cuerpo.redirect_uris });
  if (esErrorOAuth(r)) return json(r, 400);
  return json({ ...r, token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] }, 201);
}

export function OPTIONS() {
  return preflight();
}
