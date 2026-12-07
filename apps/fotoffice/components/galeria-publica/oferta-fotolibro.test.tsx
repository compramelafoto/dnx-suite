import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { montosDeOferta, ofertaDelWorkspace, textosParaFiesta, WORKSPACE_DNX_ESTUDIO } from "@/lib/fotolibro-oferta/oferta";
import type { VistaPedidoOferta } from "@/lib/fotolibro-oferta/servidor";
import { OfertaFotolibro } from "./oferta-fotolibro";

const oferta = ofertaDelWorkspace(WORKSPACE_DNX_ESTUDIO)!;
const base = {
  saludo: "Hola, Ana",
  estudio: "DNX Estudio",
  textos: textosParaFiesta(oferta.textos, "CASAMIENTO"),
  montos: montosDeOferta(oferta),
  venceTexto: oferta.venceTexto,
  galeriaHref: "/w/dnxestudio/galeria/tok",
  whatsappUrl: "https://wa.me/5493410000000",
  email: null,
  confirmar: vi.fn(),
};
// Sin espacios duros: el formato de moneda de es-AR separa "$" del número con uno.
const texto = (html: string) => html.replace(/ /g, " ");

describe("pantalla de la oferta del fotolibro", () => {
  it("con logo, arriba y centrado, sin mandar la dirección de la página", () => {
    const html = renderToStaticMarkup(<OfertaFotolibro {...base} logoUrl="https://logo.test/dnx.png" inicial={null} />);
    expect(html).toMatch(/<div class="mb-6 flex justify-center"><img src="https:\/\/logo.test\/dnx.png" alt="DNX Estudio" class="h-\[88px\][^"]*" referrerPolicy="no-referrer"/);
  });

  it("antes de confirmar: saludo, lo que incluye, las dos formas con sus montos y el vencimiento", () => {
    const html = texto(renderToStaticMarkup(<OfertaFotolibro {...base} inicial={null} />));
    expect(html).toContain("Hola, Ana");
    expect(html).toContain("Tu casamiento, en un fotolibro para siempre");
    expect(html).not.toContain("<img");
    expect(html).toContain("Impresión química");
    expect(html).toContain("caja de madera");
    expect(html).toContain("$ 536.000");
    expect(html).toContain("$ 670.000");
    expect(html).toContain("3 × $ 223.333,33");
    expect(html).toContain("los otros dos, uno por mes");
    expect(html).toContain("hasta el 31 de diciembre");
    expect(html).toContain("Quiero mi fotolibro");
    expect(html).not.toMatch(/plata/i);
  });

  it("después de confirmar: el monto exacto, los datos para copiar y el botón para elegir las fotos", () => {
    const vista: VistaPedidoOferta = {
      estado: {
        numero: "P-120", forma: "CUOTAS", total: 670_000, cancelado: false,
        cuotas: [
          { posicion: 1, vence: "2026-12-07", importe: 223_333.33, pagada: false },
          { posicion: 2, vence: "2027-01-07", importe: 223_333.33, pagada: false },
          { posicion: 3, vence: "2027-02-07", importe: 223_333.34, pagada: false },
        ],
        proxima: { posicion: 1, vence: "2026-12-07", saldo: 223_333.33, aTransferir: 223_334.33 },
      },
      transferencia: { alias: "dnx.estudio", cbuCvu: "0000003100000000000001", titular: "DNX Estudio", cuit: null, banco: "Mercado Pago" },
      enlacePedido: "https://dnxfotografia.com.ar/pedido/tok",
    };
    const html = texto(renderToStaticMarkup(<OfertaFotolibro {...base} inicial={vista} />));
    expect(html).toContain("¡Listo!");
    expect(html).toContain("$ 223.334,33");
    expect(html).toContain("dnx.estudio");
    expect(html).toContain("Copiar Alias");
    expect(html).toContain("Copiar CBU / CVU");
    expect(html).toContain("WhatsApp");
    expect(html).toContain("respondiendo el correo");
    expect(html).toContain('href="/w/dnxestudio/galeria/tok"');
    expect(html).toContain("Elegir mis fotos");
    expect(html).toContain("Ver mi pedido");
    expect(html).not.toContain("Quiero mi fotolibro");
  });
});
