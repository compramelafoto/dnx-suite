import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({
  default: ({ children, href, ...resto }: { children: React.ReactNode; href: string }) => (
    <a href={href} {...resto}>
      {children}
    </a>
  ),
}));

const { AccionesRapidas } = await import("./acciones-rapidas");
const { accionesRapidas } = await import("@/lib/coverages/acciones-rapidas");

/** Un pedido con las cuatro acciones disponibles. */
const COMPLETO = {
  onSitePhone: "341 555-0001",
  contactPhone: null,
  clientPhone: null,
  latitude: -32.95,
  longitude: -60.64,
  coverages: [{ id: "cob1", deliverables: [{ kind: "GALERIA", externalAlbumKey: "AbCdEf" }] }],
};

describe("los atajos de una fila de la bandeja", () => {
  it("dibuja los cuatro botones con su destino", () => {
    const html = renderToStaticMarkup(<AccionesRapidas acciones={accionesRapidas(COMPLETO)} />);
    expect(html).toContain('href="/coberturas/c/cob1#galeria"');
    expect(html).toContain('href="tel:3415550001"');
    expect(html).toContain("https://wa.me/");
    expect(html).toContain("https://www.google.com/maps?q=-32.95,-60.64");
    expect(html).toContain('href="/coberturas/c/cob1"');
  });

  it("cada botón dice qué hace, para quien no ve el ícono", () => {
    const html = renderToStaticMarkup(<AccionesRapidas acciones={accionesRapidas(COMPLETO)} />);
    for (const etiqueta of [
      "Ver la galería",
      "Llamar al 341 555-0001",
      "Enviar WhatsApp al 341 555-0001",
      "Cómo llegar",
      "Ir a la cobertura",
    ]) {
      expect(html).toContain(`aria-label="${etiqueta}"`);
    }
    expect(html).toContain('aria-label="Acciones rápidas"');
  });

  it("queda por encima del enlace que cubre la tarjeta", () => {
    // Sin esto, el enlace estirado del título se come los botones y tocar «Ver la galería»
    // abriría el pedido. Es el precio de poder clickear toda la fila.
    const html = renderToStaticMarkup(<AccionesRapidas acciones={accionesRapidas(COMPLETO)} />);
    expect(html).toMatch(/class="[^"]*relative[^"]*z-10[^"]*"/);
  });

  it("lo de afuera se abre en otra pestaña; lo de adentro del panel, no", () => {
    const html = renderToStaticMarkup(<AccionesRapidas acciones={accionesRapidas(COMPLETO)} />);
    // El mapa y WhatsApp salen de la aplicación.
    expect(html).toMatch(/href="https:\/\/wa\.me\/[^"]*"[^>]*target="_blank"/);
    expect(html).toMatch(/href="https:\/\/www\.google\.com\/maps[^"]*"[^>]*target="_blank"/);
    // La galería es una pantalla del panel: se navega adentro.
    expect(html).not.toMatch(/href="\/coberturas\/c\/cob1#galeria"[^>]*target="_blank"/);
  });

  it("un pedido sin nada que ofrecer no deja un hueco con botones muertos", () => {
    const html = renderToStaticMarkup(
      <AccionesRapidas
        acciones={accionesRapidas({
          onSitePhone: null,
          contactPhone: null,
          clientPhone: null,
          latitude: null,
          longitude: null,
          coverages: [],
        })}
      />,
    );
    expect(html).toBe("");
  });

  it("una entrega sin emparejar no dibuja el botón de galería, pero sí el de la cobertura", () => {
    const html = renderToStaticMarkup(
      <AccionesRapidas
        acciones={accionesRapidas({
          onSitePhone: null,
          contactPhone: null,
          clientPhone: null,
          latitude: null,
          longitude: null,
          coverages: [{ id: "cob9", deliverables: [{ kind: "GALERIA", externalAlbumKey: null }] }],
        })}
      />,
    );
    expect(html).not.toContain("#galeria");
    expect(html).toContain('href="/coberturas/c/cob9"');
  });
});
