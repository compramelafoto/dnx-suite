import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { INSTRUCTIVOS, buscarInstructivo } from "./catalogo";
import { agruparPorSeccion, instructivosVisibles } from "./visibles";

describe("catálogo de instructivos", () => {
  it("cada slug es único y coincide con la búsqueda", () => {
    const slugs = INSTRUCTIVOS.map((g) => g.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const g of INSTRUCTIVOS) expect(buscarInstructivo(g.slug)).toBe(g);
    expect(buscarInstructivo("no-existe")).toBeNull();
  });

  it("toda captura existe en public/ y tiene texto alternativo", () => {
    for (const g of INSTRUCTIVOS) {
      for (const p of g.pasos) {
        if (!p.imagen) continue;
        expect(p.imagen.startsWith(`/instructivos/${g.slug}/`), p.imagen).toBe(true);
        expect(existsSync(join(process.cwd(), "public", p.imagen)), p.imagen).toBe(true);
        expect(p.imagenAlt?.trim(), p.imagen).toBeTruthy();
      }
    }
  });

  it("muestra sólo las guías de los módulos que la persona ve", () => {
    const visibles = instructivosVisibles(INSTRUCTIVOS, { communications: "MANAGE", members: "VIEW" });
    expect(visibles.some((g) => g.slug === "carnets-pdf-imprimir")).toBe(true);
    expect(visibles.some((g) => g.slug === "primeros-pasos")).toBe(true);
    expect(visibles.some((g) => g.moduleKey === "cash")).toBe(false);
    expect(visibles.some((g) => g.soloAdministracion)).toBe(false);
    expect(agruparPorSeccion(visibles)[0]?.seccion).toBe("Primeros pasos");
    expect(instructivosVisibles(INSTRUCTIVOS, {}, true).some((g) => g.soloAdministracion)).toBe(true);
  });

  it("al mostrador de un estudio le muestra sus guías y no las de la institución", () => {
    const visibles = instructivosVisibles(INSTRUCTIVOS, {
      sales: "MANAGE",
      cash: "MANAGE",
      projects: "MANAGE",
      clients: "MANAGE",
      orders: "MANAGE",
      gallery: "MANAGE",
    });
    const temas = agruparPorSeccion(visibles).map((g) => g.seccion);
    expect(temas).toEqual(["Primeros pasos", "Caja", "Mostrador", "Trabajos y entregas", "Stock", "Clientes y pedidos", "Galerías"]);
    expect(visibles.some((g) => g.slug === "primeros-pasos-mostrador")).toBe(true);
    expect(visibles.some((g) => g.slug === "primeros-pasos")).toBe(false);
  });

  it("la sección Stock tiene las guías de insumos, con módulo de ventas", () => {
    const stock = INSTRUCTIVOS.filter((g) => g.seccion === "Stock").map((g) => g.slug);
    expect(stock).toEqual(["stock-cargar-paso-a-paso", "stock-insumos-alta", "stock-receta-consumo", "stock-embalaje", "stock-contar-y-ajustar", "stock-recibir-pedido", "stock-importar-factura", "stock-importar-con-chatgpt", "stock-avisos-y-compras", "stock-falta-algo-y-conteo"]);
    for (const g of INSTRUCTIVOS.filter((x) => x.seccion === "Stock")) expect(g.moduleKey).toBe("sales");
  });

  it("las guías de Digitalización se ven sólo con el módulo digitalizacion", () => {
    const slugs = INSTRUCTIVOS.filter((g) => g.seccion === "Digitalización").map((g) => g.slug);
    expect(slugs).toEqual(["digitalizacion-lavalle-paso-a-paso", "digitalizacion-grabar-cassette", "digitalizacion-entregar-videos", "digitalizacion-configuracion-y-problemas"]);
    for (const g of INSTRUCTIVOS.filter((x) => x.seccion === "Digitalización")) expect(g.moduleKey).toBe("digitalizacion");
    const sin = instructivosVisibles(INSTRUCTIVOS, { sales: "MANAGE", projects: "MANAGE" });
    expect(sin.some((g) => g.seccion === "Digitalización")).toBe(false);
    const con = instructivosVisibles(INSTRUCTIVOS, { sales: "MANAGE", projects: "MANAGE", digitalizacion: "VIEW" });
    const temas = agruparPorSeccion(con).map((g) => g.seccion);
    expect(temas.indexOf("Digitalización")).toBe(temas.indexOf("Trabajos y entregas") + 1);
  });

  it("la guía de Lavalle sólo se ve en DNX Estudio, ni siquiera un administrador de otro estudio", () => {
    const slug = "digitalizacion-lavalle-paso-a-paso";
    const ve = (administra: boolean, ws?: string) =>
      instructivosVisibles(INSTRUCTIVOS, { digitalizacion: "MANAGE" }, administra, [], ws).some((g) => g.slug === slug);
    expect(ve(false, "cmv5z6qxwwmmhf0q5gp8qja1j")).toBe(true);
    expect(ve(true, "otro-estudio")).toBe(false);
    expect(ve(true)).toBe(false);
  });

  it("la vendedora con Portfolios ve la guía de portfolios, en Ventas", () => {
    const visibles = instructivosVisibles(INSTRUCTIVOS, { portfolio: "VIEW" });
    expect(visibles.find((g) => g.slug === "ventas-portfolios-del-estudio")?.seccion).toBe("Ventas");
    expect(instructivosVisibles(INSTRUCTIVOS, { sales: "MANAGE" }).some((g) => g.slug === "ventas-portfolios-del-estudio")).toBe(false);
  });

  it("la guía de listas de laboratorio sólo la ve quien puede cambiar precios", () => {
    const mostrador = { sales: "MANAGE" } as const;
    const slug = "ventas-lista-precios-laboratorio";
    expect(instructivosVisibles(INSTRUCTIVOS, mostrador).some((g) => g.slug === slug)).toBe(false);
    expect(instructivosVisibles(INSTRUCTIVOS, mostrador, false, ["sales.catalog"]).find((g) => g.slug === slug)?.seccion).toBe("Ventas");
    expect(instructivosVisibles(INSTRUCTIVOS, mostrador, true).some((g) => g.slug === slug)).toBe(true);
  });

  it("la guía de «Falta algo» y el conteo la ve quien tiene la acción de catálogo", () => {
    const mostrador = { sales: "MANAGE" } as const;
    const slug = "stock-falta-algo-y-conteo";
    expect(instructivosVisibles(INSTRUCTIVOS, mostrador).some((g) => g.slug === slug)).toBe(false);
    expect(instructivosVisibles(INSTRUCTIVOS, mostrador, false, ["sales.catalog"]).find((g) => g.slug === slug)?.seccion).toBe("Stock");
    expect(JSON.stringify(buscarInstructivo(slug))).not.toMatch(/\bplata\b/i);
  });

  it("ningún paso tiene un recuadro del sistema vacío", () => {
    for (const g of INSTRUCTIVOS) {
      for (const p of g.pasos) {
        if (p.sistema) expect(p.sistema.length, `${g.slug}: ${p.titulo}`).toBeGreaterThan(0);
      }
    }
  });
});
