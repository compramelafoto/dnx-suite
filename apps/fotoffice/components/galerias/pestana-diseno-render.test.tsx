import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/app/actions/galerias", () => ({}));
vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));

const { PestanaDiseno } = await import("./pestana-diseno");
const { PestanaFotos } = await import("./pestana-fotos");

describe("pestaña Diseño (dibujo)", () => {
  it("dibuja las cinco partes con la portada, el foco y las secciones", () => {
    const html = renderToStaticMarkup(
      <PestanaDiseno
        galeriaId="g1"
        titulo="Boda de Ana"
        inicial={{ coverStyle: "NOCHE", gridStyle: "RELATO", foco: { x: 0.25, y: 0.75 }, portadaUrl: "https://x/p.jpg", musicaNombre: "Música cargada (MP3)", portadaSubida: true }}
        fotos={[{ id: "f1", thumbUrl: "https://x/f1.jpg" }]}
        secciones={[{ id: "s1", nombre: "Ceremonia", texto: "Iglesia", orden: 0 }]}
        puedeGestionar
      />,
    );
    for (const t of ["Portada", "Grilla", "Foto de portada", "Secciones", "Música", "Noche", "Relato", "Ceremonia", "GUARDAR", "SUBIR OTRA", "ELEGIR DE LA GALERÍA", "Quitar la portada subida", "Computadora", "Celular"]) {
      expect(html).toContain(t);
    }
    expect(html).toContain("object-position:25% 75%");
    expect(html).toMatch(/aria-checked="true"[^>]*>[\s\S]*?Noche/);
  });

  it("sin permiso no deja editar", () => {
    const html = renderToStaticMarkup(
      <PestanaDiseno galeriaId="g1" inicial={{ coverStyle: "TAPA", gridStyle: "JUSTIFICADA", foco: null, portadaUrl: null, musicaNombre: null }} fotos={[]} secciones={[]} puedeGestionar={false} />,
    );
    expect(html).toContain("sólo quien gestiona galerías");
    expect(html).not.toContain(">GUARDAR<");
    expect(html).toContain("Sin foto de portada");
  });

  it("la pestaña Fotos muestra la casilla y la sección de cada foto cuando hay secciones", () => {
    const foto = { id: "f1", fileName: "a.jpg", status: "LISTA" as const, errorReason: null, width: 10, height: 10, sizeBytes: 100, order: 0, mediaType: "FOTO" as const, contentType: "image/jpeg", thumbUrl: "https://x/a.jpg", viewUrl: null, seccionId: "s1" };
    const html = renderToStaticMarkup(
      <PestanaFotos galeriaId="g1" fotosIniciales={[foto]} orderMode="NOMBRE" coverFotoId={null} archivada={false} puedeGestionar secciones={[{ id: "s1", nombre: "Fiesta", texto: null, orden: 0 }]} />,
    );
    expect(html).toContain("Sección: Fiesta");
    expect(html).toContain("Marcar a.jpg");
    const sin = renderToStaticMarkup(<PestanaFotos galeriaId="g1" fotosIniciales={[foto]} orderMode="NOMBRE" coverFotoId={null} archivada={false} puedeGestionar />);
    expect(sin).not.toContain("Marcar a.jpg");
    expect(sin).toContain("tab=diseno");
  });
});
