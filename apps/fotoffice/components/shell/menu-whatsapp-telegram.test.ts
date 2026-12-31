import { describe, expect, it } from "vitest";
import { itemsInstitucion } from "@/lib/shell/items-institucion";

/** El menú lleva a las configuraciones de WhatsApp y Telegram: antes sólo se llegaba escribiendo la dirección. */
describe("menú: WhatsApp y Telegram", () => {
  it("Configuración (dueño o admin) tiene WhatsApp y Telegram", () => {
    // La sección Institución del menú sale de `itemsInstitucion` (lib/shell/items-institucion.ts).
    const hrefs = itemsInstitucion({ puedeConfigurar: true, levels: {} }).map((i) => i.href);
    expect(hrefs).toContain("/workspace/configuracion/whatsapp");
    expect(hrefs).toContain("/workspace/configuracion/telegram");
  });
});
