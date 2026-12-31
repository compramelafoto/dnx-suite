import { ALCANCE } from "./config";
import { vuelveAClaude } from "./oauth";

export type Decision =
  | { tipo: "invalida"; mensaje: string }
  | { tipo: "login" }
  | { tipo: "sin_permiso" }
  | { tipo: "consentir"; clientId: string; redirectUri: string; state: string; codeChallenge: string };

/** Qué mostrar en la pantalla de autorización. No toca la base ni redirige. */
export function decidir(params: URLSearchParams, sesion: { habilitada: boolean } | null, cliente: { id: string; redirectUris: string[] } | null): Decision {
  const no = (mensaje: string): Decision => ({ tipo: "invalida", mensaje });
  if (!cliente) return no("El programa que pidió la conexión no está registrado.");
  const redirectUri = params.get("redirect_uri")?.trim() ?? "";
  if (!redirectUri || !cliente.redirectUris.includes(redirectUri)) return no("La dirección de regreso no coincide con la registrada.");
  if (!vuelveAClaude(redirectUri)) return no("Este conector sólo se puede usar desde Claude.");
  if (params.get("response_type") !== "code") return no("Tipo de respuesta no soportado.");
  const codeChallenge = params.get("code_challenge")?.trim() ?? "";
  if (params.get("code_challenge_method") !== "S256" || !codeChallenge) return no("Falta la protección PKCE (S256).");
  if (!(params.get("scope") ?? "").split(/\s+/).filter(Boolean).every((s) => s === ALCANCE)) return no("Permiso no soportado.");
  if (!sesion) return { tipo: "login" };
  if (!sesion.habilitada) return { tipo: "sin_permiso" };
  return { tipo: "consentir", clientId: cliente.id, redirectUri, state: params.get("state") ?? "", codeChallenge };
}

/** La vuelta a Claude, con `code` o `error` y el `state` que mandó. */
export function regreso(redirectUri: string, r: { code: string } | { error: string }, state: string): string {
  const url = new URL(redirectUri);
  if ("code" in r) url.searchParams.set("code", r.code);
  else url.searchParams.set("error", r.error);
  if (state) url.searchParams.set("state", state);
  return url.toString();
}
