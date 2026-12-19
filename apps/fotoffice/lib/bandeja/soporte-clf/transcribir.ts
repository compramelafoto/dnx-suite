import "server-only";

/**
 * Pasa a texto un audio de WhatsApp para el bot de fotógrafos. Usa Groq (`GROQ_API_KEY`, el más
 * barato y con cupo gratis), ElevenLabs (`ELEVENLABS_API_KEY`) u OpenAI (`OPENAI_API_KEY`), en ese
 * orden; `BOT_FOTOGRAFOS_TRANSCRIPCION` (`groq` | `elevenlabs` | `openai`) fuerza uno. Sin ninguno,
 * devuelve null y el bot pide que lo escriba. Nunca lanza.
 */

const TIEMPO_MS = 30_000;
/** Un audio de WhatsApp de varios minutos pesa poco; más que esto no se manda. */
export const MAX_BYTES_AUDIO = 20 * 1024 * 1024;

export type Proveedor = { nombre: "groq" | "elevenlabs" | "openai"; clave: string };

export function proveedorDeTranscripcion(env: Record<string, string | undefined> = process.env): Proveedor | null {
  const groq = env.GROQ_API_KEY?.trim();
  const eleven = env.ELEVENLABS_API_KEY?.trim();
  const openai = env.OPENAI_API_KEY?.trim();
  const preferido = env.BOT_FOTOGRAFOS_TRANSCRIPCION?.trim().toLowerCase();
  if (preferido === "groq" && groq) return { nombre: "groq", clave: groq };
  if (preferido === "openai" && openai) return { nombre: "openai", clave: openai };
  if (preferido === "elevenlabs" && eleven) return { nombre: "elevenlabs", clave: eleven };
  if (groq) return { nombre: "groq", clave: groq };
  if (eleven) return { nombre: "elevenlabs", clave: eleven };
  if (openai) return { nombre: "openai", clave: openai };
  return null;
}

export async function transcribirAudio(
  audio: Buffer,
  mime: string,
  deps: { proveedor?: Proveedor | null; fetch?: typeof fetch } = {},
): Promise<string | null> {
  const p = deps.proveedor === undefined ? proveedorDeTranscripcion() : deps.proveedor;
  if (!p || audio.length === 0 || audio.length > MAX_BYTES_AUDIO) return null;
  const tipo = mime.split(";")[0]!.trim() || "audio/ogg";
  const archivo = new Blob([new Uint8Array(audio)], { type: tipo });
  const form = new FormData();
  let url: string;
  let headers: Record<string, string>;
  if (p.nombre === "elevenlabs") {
    url = "https://api.elevenlabs.io/v1/speech-to-text";
    headers = { "xi-api-key": p.clave };
    form.append("model_id", "scribe_v1");
    form.append("language_code", "spa");
    form.append("file", archivo, "audio.ogg");
  } else if (p.nombre === "groq") {
    url = "https://api.groq.com/openai/v1/audio/transcriptions";
    headers = { authorization: `Bearer ${p.clave}` };
    form.append("model", "whisper-large-v3-turbo");
    form.append("language", "es");
    form.append("file", archivo, "audio.ogg");
  } else {
    url = "https://api.openai.com/v1/audio/transcriptions";
    headers = { authorization: `Bearer ${p.clave}` };
    form.append("model", "gpt-4o-mini-transcribe");
    form.append("language", "es");
    form.append("file", archivo, "audio.ogg");
  }
  try {
    const r = await (deps.fetch ?? fetch)(url, { method: "POST", headers, body: form, signal: AbortSignal.timeout(TIEMPO_MS) });
    if (!r.ok) {
      console.error("[fotoffice][bot-fotografos] la transcripción falló", { proveedor: p.nombre, status: r.status });
      return null;
    }
    const json = (await r.json().catch(() => null)) as { text?: unknown } | null;
    const texto = typeof json?.text === "string" ? json.text.trim() : "";
    return texto || null;
  } catch (e) {
    console.error("[fotoffice][bot-fotografos] la transcripción falló", { proveedor: p.nombre, error: e instanceof Error ? e.name : "desconocido" });
    return null;
  }
}
