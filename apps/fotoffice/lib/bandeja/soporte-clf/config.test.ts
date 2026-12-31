import { describe, expect, it } from "vitest";
import { fotografoDelChat, leerConfigSoporte, leerLista } from "./config";

describe("config del bot de fotógrafos", () => {
  it("lee la lista con teléfonos escritos de cualquier forma", () => {
    const l = leerLista("0341 15 555-0101=12, +54 9 11 5555-1234 = 34; basura, 341=x");
    expect([...l.entries()]).toEqual([["5493415550101", 12], ["5491155551234", 34]]);
  });
  it("sin espacio o sin clave, está apagado", () => {
    expect(leerConfigSoporte({ BOT_FOTOGRAFOS_WORKSPACE_ID: "w" })).toBeNull();
    expect(leerConfigSoporte({ CLF_BOT_WHATSAPP_SECRET: "s" })).toBeNull();
    expect(leerConfigSoporte({ BOT_FOTOGRAFOS_WORKSPACE_ID: "w", CLF_BOT_WHATSAPP_SECRET: "s", CLF_BASE_URL: "https://www.x.com/" })?.url).toBe("https://www.x.com");
  });
  it("reconoce al fotógrafo por el número del chat", () => {
    const cfg = { fotografos: leerLista("3415550101=12") };
    expect(fotografoDelChat(cfg, "5493415550101")).toBe(12);
    expect(fotografoDelChat(cfg, "5491155551234")).toBeNull();
    expect(fotografoDelChat(cfg, null)).toBeNull();
  });
});
