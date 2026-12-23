import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const { proveedorDeTranscripcion, transcribirAudio } = await import("./transcribir");

describe("transcribir", () => {
  it("elige el proveedor configurado", () => {
    expect(proveedorDeTranscripcion({})).toBeNull();
    expect(proveedorDeTranscripcion({ OPENAI_API_KEY: "o" })?.nombre).toBe("openai");
    expect(proveedorDeTranscripcion({ OPENAI_API_KEY: "o", ELEVENLABS_API_KEY: "e" })?.nombre).toBe("elevenlabs");
    expect(proveedorDeTranscripcion({ OPENAI_API_KEY: "o", ELEVENLABS_API_KEY: "e", BOT_FOTOGRAFOS_TRANSCRIPCION: "openai" })?.nombre).toBe("openai");
    expect(proveedorDeTranscripcion({ GROQ_API_KEY: "g", ELEVENLABS_API_KEY: "e" })?.nombre).toBe("groq");
  });
  it("devuelve el texto, o null si falla o no hay proveedor", async () => {
    const ok = vi.fn(async () => new Response(JSON.stringify({ text: " hola " }), { status: 200 }));
    expect(await transcribirAudio(Buffer.from("a"), "audio/ogg; codecs=opus", { proveedor: { nombre: "elevenlabs", clave: "k" }, fetch: ok as never })).toBe("hola");
    expect((ok.mock.calls[0] as unknown[])[0]).toBe("https://api.elevenlabs.io/v1/speech-to-text");
    const groq = vi.fn(async () => new Response(JSON.stringify({ text: "chau" }), { status: 200 }));
    expect(await transcribirAudio(Buffer.from("a"), "audio/ogg", { proveedor: { nombre: "groq", clave: "k" }, fetch: groq as never })).toBe("chau");
    expect((groq.mock.calls[0] as unknown[])[0]).toBe("https://api.groq.com/openai/v1/audio/transcriptions");
    const mal = vi.fn(async () => new Response("x", { status: 500 }));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await transcribirAudio(Buffer.from("a"), "audio/ogg", { proveedor: { nombre: "openai", clave: "k" }, fetch: mal as never })).toBeNull();
    expect(await transcribirAudio(Buffer.from("a"), "audio/ogg", { proveedor: null })).toBeNull();
  });
});
