import { describe, expect, it } from "vitest";
import { lineasDelModelo, mensajeModelo } from "./mensajes";

describe("lineasDelModelo y mensajeModelo", () => {
  const modelo = { landing: "/land/fotoclubes", indicaciones: "Nombrar <su> ciudad." };

  it("el mensaje de Telegram lleva las mismas líneas que la tarjeta de «Mi día», escapadas", () => {
    const html = mensajeModelo({ grupo: "Fotoclubes", contacto: { nombre: "Foto Club", ciudad: null }, asunto: "Hola", cuerpo: "Texto", ...modelo });
    expect(lineasDelModelo(modelo)).toEqual([
      "Lleva a: /land/fotoclubes",
      "Cómo lo adapto a cada persona: Nombrar <su> ciudad.",
      "Si lo aprobás, los correos de este grupo salen solos, adaptados a cada persona.",
    ]);
    expect(html).toContain("Lleva a: /land/fotoclubes");
    expect(html).toContain("Cómo lo adapto a cada persona: Nombrar &lt;su&gt; ciudad.");
    expect(html).toContain("Si lo aprobás, los correos de este grupo salen solos, adaptados a cada persona.");
    expect(html.trim().endsWith("Para corregir, respondé a este mensaje con lo que querés cambiar.")).toBe(true);
  });

  it("sin indicaciones no hay línea de adaptación", () => {
    expect(lineasDelModelo({ landing: "/x", indicaciones: "   " })).toHaveLength(2);
  });
});
