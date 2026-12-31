import { describe, expect, it } from "vitest";
import { faseDeEtapa } from "./en-curso-puro";
import { faseConFechaDeEvento, faseDeVista, grupoDe, grupoDeNombreDeFlujo, infoDeFase } from "./grupos-puro";

const etapa = (name: string, order = 1, extra: { color?: string; fase?: string | null } = {}) => ({ name, order, color: extra.color ?? "gris", fase: extra.fase ?? null });

describe("faseDeVista", () => {
  it("en Mostrador es idéntica a faseDeEtapa y no hace caso a la fase guardada", () => {
    const etapas = ["Pedido recepcionado", "Enviado al laboratorio", "Retirado del laboratorio", "Listo para retirar", "Entregado"];
    etapas.forEach((name, i) => {
      const esUltima = i === etapas.length - 1;
      const e = etapa(name, i, { fase: "CAPTURA" });
      expect(faseDeVista("MOSTRADOR", e, esUltima)).toBe(faseDeEtapa({ ...e, esUltima }));
    });
  });

  it("ubica las etapas de una cobertura de fotos", () => {
    const casos: [string, string][] = [
      ["Tomar fotografías", "CAPTURA"],
      ["Descarga / Backup de archivos", "EDICION"],
      ["Edición", "EDICION"],
      ["Publicación de galería Proof + Drive", "ELECCION"],
      ["Seleccionar y copiar en Drive 10 o 20 fotos para post de RRSS", "ELECCION"],
      ["Compartir con cliente", "ENTREGA"],
    ];
    for (const [name, fase] of casos) expect(faseDeVista("EVENTOS", etapa(name), false), name).toBe(fase);
    expect(faseDeVista("EVENTOS", etapa("Finalizado", 6), true)).toBe("TERMINADO");
  });

  it("ubica las etapas de un fotolibro", () => {
    expect(faseDeVista("EVENTOS", etapa("Esperar selección del cliente", 0), false)).toBe("ELECCION");
    expect(faseDeVista("EVENTOS", etapa("Diseño de fotolibro"), false)).toBe("PRODUCCION");
    expect(faseDeVista("EVENTOS", etapa("Esperar aprobación"), false)).toBe("ELECCION");
    expect(faseDeVista("EVENTOS", etapa("Impresión de fotolibro"), false)).toBe("PRODUCCION");
    expect(faseDeVista("EVENTOS", etapa("Entregar al cliente"), false)).toBe("ENTREGA");
  });

  it("la fase guardada manda si es del grupo, y se ignora si no", () => {
    expect(faseDeVista("EVENTOS", etapa("Algo raro", 2, { fase: "PRODUCCION" }), false)).toBe("PRODUCCION");
    expect(faseDeVista("EVENTOS", etapa("Edición", 2, { fase: "EN_PROVEEDOR" }), false)).toBe("EDICION");
  });

  it("ubica las etapas de diseño y redes", () => {
    expect(faseDeVista("DISENO", etapa("Subir material e indicaciones al Google Drive", 0), false)).toBe("MATERIAL");
    expect(faseDeVista("DISENO", etapa("Edición de placa gráfica"), false)).toBe("EDICION");
    expect(faseDeVista("DISENO", etapa("Esperar correcciones"), false)).toBe("CORRECCIONES");
    expect(faseDeVista("DISENO", etapa("Realizar correcciones"), false)).toBe("EDICION");
    expect(faseDeVista("DISENO", etapa("Finalizado", 5), true)).toBe("ENTREGADO");
  });
});

describe("grupos", () => {
  it("un valor desconocido cuenta como Mostrador", () => {
    expect(grupoDe(null)).toBe("MOSTRADOR");
    expect(grupoDe("EVENTOS")).toBe("EVENTOS");
  });

  it("sugiere el grupo de los flujos de DNX", () => {
    expect(grupoDeNombreDeFlujo("Cobertura y edición de fotografía de evento")).toBe("EVENTOS");
    expect(grupoDeNombreDeFlujo("Fotolibro")).toBe("EVENTOS");
    expect(grupoDeNombreDeFlujo("Sesión Fotográfica")).toBe("EVENTOS");
    expect(grupoDeNombreDeFlujo("Edición de placa gráfica o diseño")).toBe("DISENO");
    expect(grupoDeNombreDeFlujo("Impresión de Fotografías para Números de MESA")).toBe("EVENTOS");
    expect(grupoDeNombreDeFlujo("Edición de Videos para RRSS")).toBe("DISENO");
    expect(grupoDeNombreDeFlujo("Impresión en laboratorio")).toBe("MOSTRADOR");
    expect(grupoDeNombreDeFlujo("Digitalización (VHS, CD, DVD, casetes)")).toBe("MOSTRADOR");
    expect(grupoDeNombreDeFlujo("Pendrive")).toBe("MOSTRADOR");
  });

  it("tiene título para cada columna", () => {
    expect(infoDeFase("EVENTOS", "ELECCION").titulo).toBe("Galería y elección");
    expect(infoDeFase("MOSTRADOR", "LISTO").titulo).toBe("Listo para retirar");
  });
});

describe("faseConFechaDeEvento", () => {
  it("un evento futuro en captura está por hacer; el del día o pasado, en captura", () => {
    expect(faseConFechaDeEvento("EVENTOS", "CAPTURA", "2027-01-09", "2026-12-03")).toBe("POR_HACER");
    expect(faseConFechaDeEvento("EVENTOS", "CAPTURA", "2026-12-03", "2026-12-03")).toBe("CAPTURA");
    expect(faseConFechaDeEvento("EVENTOS", "CAPTURA", null, "2026-12-03")).toBe("CAPTURA");
    expect(faseConFechaDeEvento("EVENTOS", "EDICION", "2027-01-09", "2026-12-03")).toBe("EDICION");
  });
});
