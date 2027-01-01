import { describe, expect, it } from "vitest";
import { configurarComandos } from "./api";

const TOKEN = "123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw";

describe("configurarComandos", () => {
  it("llama a setMyCommands con /falta", async () => {
    const llamadas: { url: string; cuerpo: unknown }[] = [];
    const f = (async (url: string, init?: RequestInit) => {
      llamadas.push({ url: String(url), cuerpo: JSON.parse(String(init?.body)) });
      return new Response(JSON.stringify({ ok: true, result: true }), { status: 200 });
    }) as typeof fetch;
    expect(await configurarComandos(TOKEN, { fetch: f })).toEqual({ ok: true, resultado: true });
    expect(llamadas).toEqual([
      { url: `https://api.telegram.org/bot${TOKEN}/setMyCommands`, cuerpo: { commands: [{ command: "falta", description: "Anotar algo que falta" }] } },
    ]);
  });

  it("si Telegram no acepta, devuelve el código y no lanza", async () => {
    const f = (async () => new Response(JSON.stringify({ ok: false, error_code: 400 }), { status: 400 })) as unknown as typeof fetch;
    expect(await configurarComandos(TOKEN, { fetch: f })).toEqual({ ok: false, codigo: "400" });
    expect(await configurarComandos("malo", { fetch: f })).toEqual({ ok: false, codigo: "TOKEN_INVALIDO" });
  });
});
