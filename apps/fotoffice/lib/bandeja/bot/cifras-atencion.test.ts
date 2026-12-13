import { describe, expect, it } from "vitest";
import { cifrasNoRespaldadas } from "@/lib/dnx-bot/cifras";
import { cifrasRespaldadasEnAtencion } from "./cifras-atencion";

const herramienta = (texto: string) => ({ role: "user", content: [{ type: "tool_result", tool_use_id: "t", content: texto }] });

describe("cifras respaldadas en la atención por WhatsApp", () => {
  it("cantidad que dijo el cliente × precio del catálogo vale", () => {
    const ok = cifrasRespaldadasEnAtencion(
      [],
      [{ role: "user", content: "tengo 2 videos para pasar a pendrive" }, herramienta("- Digitalización de VHS: $ 12.000")],
    );
    expect(cifrasNoRespaldadas("Son 2, así que $24.000 en total.", ok)).toEqual([]);
  });

  it("un precio que el bot ya dijo antes en el chat vale aunque no vuelva a buscarlo", () => {
    const ok = cifrasRespaldadasEnAtencion(
      [{ role: "user", content: "cuánto sale un VHS?" }, { role: "assistant", content: "Sale $12.000 cada uno." }],
      [{ role: "user", content: "y los martes atienden?" }],
    );
    expect(cifrasNoRespaldadas("Sí, y recordá que el VHS sale $12.000.", ok)).toEqual([]);
  });

  it("una cantidad que propone el bot × precio del catálogo vale", () => {
    const respuesta = "Si hacés 11 copias para la próxima semana, salen $2.000 cada una: $22.000 en total.";
    const ok = cifrasRespaldadasEnAtencion(
      [],
      [{ role: "user", content: "quiero 10 copias en 10x15, no tengo apuro" }, herramienta("- Copia próxima semana 10x15 · más de 10: $ 2.000")],
      respuesta,
    );
    expect(cifrasNoRespaldadas(respuesta, ok)).toEqual([]);
  });

  it("los montos de la respuesta no cuentan como cantidades", () => {
    const respuesta = "Te queda en $24.000.";
    const ok = cifrasRespaldadasEnAtencion([], [{ role: "user", content: "hola" }, herramienta("- Copia: $ 1.000")], respuesta);
    expect(cifrasNoRespaldadas(respuesta, ok)).toEqual(["$24000"]);
  });

  it("la suma de cantidades del cliente × precio vale (2 casetes y 1 CD a $12.000 = $36.000)", () => {
    const ok = cifrasRespaldadasEnAtencion(
      [{ role: "user", content: "Quiero más información" }, { role: "assistant", content: "Cada casete sale $12.000." }],
      [{ role: "user", content: "Hola creo que tengo  2 casettes y 1 CD." }],
    );
    expect(cifrasNoRespaldadas("Serían 3 en total: $36.000.", ok)).toEqual([]);
    expect(cifrasNoRespaldadas("Serían $48.000.", ok)).toEqual(["$48000"]);
  });

  it("el total de dos renglones vale (2 casetes $24.000 + pendrive $35.000 = $59.000)", () => {
    const ok = cifrasRespaldadasEnAtencion(
      [
        { role: "user", content: "2" },
        { role: "assistant", content: "Son 2 casetes VHS a $12.000 cada uno, $24.000 en total." },
        { role: "user", content: "Pen" },
        { role: "assistant", content: "Tenemos dos pendrives: el de 64 GB a $35.000 y el de 128 GB a $45.000." },
      ],
      [{ role: "user", content: "64" }],
    );
    expect(cifrasNoRespaldadas("Listo: 2 casetes $24.000 + pendrive $35.000, total $59.000.", ok)).toEqual([]);
    expect(cifrasNoRespaldadas("Total $61.000.", ok)).toEqual(["$61000"]);
  });

  it("un precio inventado sigue sin pasar", () => {
    const ok = cifrasRespaldadasEnAtencion([], [{ role: "user", content: "tengo 3 videos" }, herramienta("- Digitalización de VHS: $ 12.000")]);
    expect(cifrasNoRespaldadas("Te queda en $30.000.", ok)).toEqual(["$30000"]);
  });

  it("los porcentajes que fija la guía del bot (la seña del 50 %) valen aunque ninguna herramienta los haya dicho", async () => {
    const { cifrasNoRespaldadas } = await import("@/lib/dnx-bot/cifras");
    const ok = cifrasRespaldadasEnAtencion([{ role: "user", content: "tengo 12 VHS" }], [], "Para dejarlo señado pagás el 50 %.");
    expect(cifrasNoRespaldadas("Para dejarlo señado pagás el 50 %.", ok)).toEqual([]);
    expect(cifrasNoRespaldadas("Te hago un 37 % de descuento.", ok)).toEqual(["37%"]);
  });

  it("los montos aproximados del retiro de VHS que fija la guía valen; otro monto inventado no", () => {
    const ok = cifrasRespaldadasEnAtencion([{ role: "user", content: "soy de Rosario, tengo 4 VHS" }], []);
    expect(cifrasNoRespaldadas("El retiro sale aproximadamente entre $5.000 y $15.000 según la zona.", ok)).toEqual([]);
    expect(cifrasNoRespaldadas("El retiro sale $8.000.", ok)).toEqual(["$8000"]);
  });
  it("descuento de VHS por cantidad: el 10 % de la guía y 12 casetes × el precio del catálogo valen", () => {
    const ok = cifrasRespaldadasEnAtencion(
      [{ role: "user", content: "tengo 12 VHS, me hacés precio?" }],
      [herramienta("- Digitalización de VHS (desde 11 casetes): $ 10.800")],
    );
    expect(cifrasNoRespaldadas("Te hacemos un 10 % de descuento: $10.800 cada uno, $129.600 los 12.", ok)).toEqual([]);
  });
});
