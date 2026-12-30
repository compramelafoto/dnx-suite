import { conectorEncendido, json, noExiste, preflight } from "@/lib/conector/config";
import { canjearCodigo, esErrorOAuth, renovar } from "@/lib/conector/oauth";

export const dynamic = "force-dynamic";

const falta = (que: string) => json({ error: "invalid_request", error_description: `Faltan datos: ${que}.` }, 400);

/** Canje del código y renovación (cliente público: sin secreto, con PKCE). */
export async function POST(request: Request) {
  if (!conectorEncendido()) return noExiste();
  const params = new URLSearchParams(await request.text().catch(() => ""));
  const de = (k: string) => params.get(k)?.trim() ?? "";
  const clientId = de("client_id");
  let r;
  if (de("grant_type") === "authorization_code") {
    const p = { code: de("code"), clientId, redirectUri: de("redirect_uri"), codeVerifier: de("code_verifier") };
    if (Object.values(p).some((v) => !v)) return falta("code, client_id, redirect_uri o code_verifier");
    r = await canjearCodigo(p, new Date());
  } else if (de("grant_type") === "refresh_token") {
    const refreshToken = de("refresh_token");
    if (!refreshToken || !clientId) return falta("refresh_token o client_id");
    r = await renovar({ refreshToken, clientId }, new Date());
  } else {
    return json({ error: "unsupported_grant_type", error_description: "Usá authorization_code o refresh_token." }, 400);
  }
  return json(r, esErrorOAuth(r) ? 400 : 200);
}

export function OPTIONS() {
  return preflight();
}
