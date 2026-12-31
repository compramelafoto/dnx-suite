import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { VistaGaleria } from "@/lib/galerias/publico-tipos";

// Las acciones de servidor no se ejecutan al armar el HTML; se reemplazan para no arrastrar el servidor.
vi.mock("@/app/galeria-cliente/[workspaceSlug]/[token]/acciones", () => ({
  comentarAction: vi.fn(),
  descargarAction: vi.fn(),
  descargarOriginalAction: vi.fn(),
  elegirFotoAction: vi.fn(),
  enviarSeleccionAction: vi.fn(),
  pagarFotosExtraAction: vi.fn(),
  reproducirVideoAction: vi.fn(),
  vistasAction: vi.fn(),
}));

const { GaleriaCliente } = await import("./galeria-cliente");
const { GaleriaEntrega } = await import("./galeria-entrega");
const { ALTO_BARRA_INICIAL, VAR_ALTO_BARRA } = await import("./barra-fija");

/*
 * Las dos pantallas armadas sin navegador: lo que tiene que estar en el primer HTML que ve el cliente.
 * Tres secciones, pero sólo dos con fotos: la portada cuenta las que se ven como pestaña.
 */
const vista = (tipo: "SELECCION" | "ENTREGA"): VistaGaleria => ({
  organizacion: { nombre: "DNX Estudio", logoUrl: null },
  galeria: {
    tipo,
    nombre: "Casamiento de Sofía y Martín",
    mensaje: null,
    permiteComentarios: false,
    permiteDescarga: false,
    permiteOriginales: false,
    modo: "LIBRE",
    minimo: null,
    maximo: null,
  },
  cliente: { nombre: "Sofía", estado: "EN_PROGRESO", enviadaEn: null, mensajeEnviado: null },
  venta: null,
  originales: [],
  portadaUrl: "https://r2.test/portada.jpg?firma",
  presentacion: {
    portada: "TAPA",
    grilla: "JUSTIFICADA",
    tema: "claro",
    foco: "50% 50%",
    musicaUrl: null,
    fecha: "14 de marzo de 2026",
    cantidadFotos: 3,
    secciones: [
      { id: "s1", nombre: "Ceremonia", texto: null },
      { id: "s2", nombre: "Fiesta", texto: null },
      { id: "s3", nombre: "Vacía", texto: null },
    ],
  },
  fotos: [
    { id: "f1", thumbUrl: "https://r2.test/1.jpg", width: 3000, height: 2000, tipo: "FOTO", seccionId: "s1" },
    { id: "f2", thumbUrl: "https://r2.test/2.jpg", width: 3000, height: 2000, tipo: "FOTO", seccionId: "s2" },
    { id: "f3", thumbUrl: "https://r2.test/3.jpg", width: 3000, height: 2000, tipo: "FOTO", seccionId: null },
  ],
  seleccionadas: [],
  comentarios: [],
});

describe("galería de selección", () => {
  it("la pantalla define el alto de la barra fija y la TAPA lo suma abajo para que «Ver galería» no quede tapado", () => {
    const h = renderToStaticMarkup(<GaleriaCliente slug="dnx" token="t" vista={vista("SELECCION")} />);
    expect(h).toContain(`style="${VAR_ALTO_BARRA}:${ALTO_BARRA_INICIAL}"`);
    expect(h).toContain("fo-gal-barra fixed");
    expect(h).toContain("pb-[calc(3.5rem_+_var(--gal-barra-alto,0px))]");
    expect(h).toContain("Ver galería");
  });

  it("NOCHE también deja lugar para la barra", () => {
    const v = vista("SELECCION");
    v.presentacion = { ...v.presentacion, portada: "NOCHE", tema: "oscuro" };
    const h = renderToStaticMarkup(<GaleriaCliente slug="dnx" token="t" vista={v} />);
    expect(h).toContain("pb-[calc(1.5rem_+_var(--gal-barra-alto,0px))]");
    expect(h).toContain("sm:pb-[calc(2.5rem_+_var(--gal-barra-alto,0px))]");
  });

  it("la portada cuenta sólo las secciones con fotos", () => {
    const h = renderToStaticMarkup(<GaleriaCliente slug="dnx" token="t" vista={{ ...vista("SELECCION"), portadaUrl: null }} />);
    expect(h).toContain("3 fotos · 2 secciones");
  });

  it("al volver de Mercado Pago el aviso va fijo arriba, anunciado y con «Cerrar», antes que la portada", () => {
    const h = renderToStaticMarkup(
      <GaleriaCliente slug="dnx" token="t" vista={vista("SELECCION")} avisoPago={{ tono: "ok", texto: "¡Listo! Recibimos tu pago." }} />,
    );
    const aviso = h.match(/<div class="fixed inset-x-3 top-3 z-\[60\][^"]*">([\s\S]*?)<\/div><\/div>/)?.[1] ?? "";
    expect(aviso).toContain('role="status"');
    expect(aviso).toContain('aria-live="polite"');
    expect(aviso).toContain("fo-gal-aviso-hecho");
    expect(aviso).toContain("¡Listo! Recibimos tu pago.");
    expect(aviso).toContain(">Cerrar</button>");
    // Ya no queda escondido en el encabezado, debajo de la portada.
    expect(h.match(/¡Listo! Recibimos tu pago\./g)).toHaveLength(1);
    expect(h.slice(h.indexOf("<main"), h.indexOf("</main>"))).not.toContain("Recibimos tu pago");
  });

  it("sin aviso de pago no hay caja fija arriba", () => {
    const h = renderToStaticMarkup(<GaleriaCliente slug="dnx" token="t" vista={vista("SELECCION")} />);
    expect(h).not.toContain("fixed inset-x-3 top-3");
  });
});

describe("galería de entrega", () => {
  it("sin barra fija: la portada no suma nada (la variable no está definida) y cuenta sólo las secciones con fotos", () => {
    const h = renderToStaticMarkup(<GaleriaEntrega slug="dnx" token="t" vista={vista("ENTREGA")} />);
    expect(h).not.toContain(`${VAR_ALTO_BARRA}:`);
    expect(h).not.toContain("fo-gal-barra fixed");
    const t = renderToStaticMarkup(<GaleriaEntrega slug="dnx" token="t" vista={{ ...vista("ENTREGA"), portadaUrl: null }} />);
    expect(t).toContain("3 fotos · 2 secciones");
  });
});
