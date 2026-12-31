import "server-only";
import type { ConfigSoporteClf } from "./config";

/**
 * Le pide a CLF la respuesta para el fotógrafo (`POST /api/internal/bot-whatsapp`). Misma forma que
 * los otros pedidos internos a CLF: `www`, `redirect: "error"` (una redirección perdería la clave).
 * Nunca lanza.
 */

/** El webhook tiene 120 s y antes esperó y bajó archivos: CLF corta a los 80 s. */
const TIEMPO_MS = 95_000;

export type CuerpoTurno = {
  userId: number;
  history: { role: "user" | "assistant"; content: string }[];
  userText: string;
  imagenes?: { mime: string; base64: string }[];
};

export type RespuestaClf =
  | { ok: true; texto: string; avisarADaniel: string | null }
  | { ok: false; motivo: string; detalle?: string };

export async function pedirRespuestaAClf(
  cfg: Pick<ConfigSoporteClf, "url" | "secreto">,
  cuerpo: CuerpoTurno,
  deps: { fetch?: typeof fetch } = {},
): Promise<RespuestaClf> {
  try {
    const r = await (deps.fetch ?? fetch)(`${cfg.url}/api/internal/bot-whatsapp`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${cfg.secreto}` },
      body: JSON.stringify(cuerpo),
      signal: AbortSignal.timeout(TIEMPO_MS),
      redirect: "error",
    });
    const json = (await r.json().catch(() => null)) as Record<string, unknown> | null;
    if (!r.ok || !json) return { ok: false, motivo: `http_${r.status}`, detalle: typeof json?.error === "string" ? json.error : undefined };
    if (json.ok === true && typeof json.texto === "string" && json.texto.trim()) {
      return { ok: true, texto: json.texto.trim(), avisarADaniel: typeof json.avisarADaniel === "string" ? json.avisarADaniel : null };
    }
    return { ok: false, motivo: typeof json.motivo === "string" ? json.motivo : "respuesta_inesperada", detalle: typeof json.detalle === "string" ? json.detalle : undefined };
  } catch (e) {
    const nombre = e instanceof Error ? e.name : "";
    return { ok: false, motivo: nombre === "TimeoutError" || nombre === "AbortError" ? "clf_tardo" : "clf_inalcanzable" };
  }
}
