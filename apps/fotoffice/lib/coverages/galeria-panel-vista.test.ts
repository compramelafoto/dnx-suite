import { describe, expect, test } from "vitest";

import { rutasARevalidar, textoWhatsappDeEntrega, vistaDelPanel } from "./galeria-panel-vista";

const CON_VISITAS = {
  id: "acc-1",
  nombre: "Banco de Alimentos",
  email: "contacto@banco.org",
  phone: "+54 9 341 555 1234",
  anuladoEn: null,
  primeraVez: new Date("2026-12-09T13:00:00Z"),
  ultimaVez: new Date("2026-12-09T15:00:00Z"),
  descargas: 7,
};

describe("vistaDelPanel", () => {
  test("el botón de dar acceso no aparece si la entrega no está aprobada", () => {
    const v = vistaDelPanel({ estado: "EN_PREPARACION", publico: "GESTOR", accesos: [] });
    expect(v.puedeDarAcceso).toBe(false);
    expect(v.porQueNo).toContain("aprobada");
  });

  test("con la entrega aprobada, el gestor puede dar acceso y no hay nada que explicar", () => {
    const v = vistaDelPanel({ estado: "APROBADO", publico: "GESTOR", accesos: [] });
    expect(v.puedeDarAcceso).toBe(true);
    expect(v.porQueNo).toBeNull();
  });

  test("con la entrega cerrada todavía se puede dar otro acceso", () => {
    const v = vistaDelPanel({ estado: "CERRADO", publico: "GESTOR", accesos: [] });
    expect(v.puedeDarAcceso).toBe(true);
  });

  test("el panel muestra cuándo entró la organización por primera y última vez", () => {
    const v = vistaDelPanel({ estado: "APROBADO", publico: "GESTOR", accesos: [CON_VISITAS] });
    expect(v.accesos[0]?.primeraVez).not.toBeNull();
    expect(v.accesos[0]?.ultimaVez).not.toBeNull();
    expect(v.accesos[0]?.descargas).toBe(7);
  });

  test("un voluntario no ve la lista de accesos de la organización", () => {
    const v = vistaDelPanel({ estado: "APROBADO", publico: "VOLUNTARIO", accesos: [CON_VISITAS] });
    expect(v.accesos).toHaveLength(0);
    expect(v.puedeDarAcceso).toBe(false);
  });

  test("al voluntario no se le explica por qué no puede: no es asunto suyo", () => {
    const v = vistaDelPanel({ estado: "EN_PREPARACION", publico: "VOLUNTARIO", accesos: [] });
    expect(v.porQueNo).toBeNull();
  });

  test("si la entrega no está emparejada, el gestor ve por qué conviene esperar", () => {
    const v = vistaDelPanel({
      estado: "APROBADO",
      publico: "GESTOR",
      accesos: [],
      emparejada: false,
    });
    expect(v.aviso).toContain("emparejada");
  });

  test("si el álbum no permite descargas, el gestor ve el motivo exacto", () => {
    const v = vistaDelPanel({
      estado: "APROBADO",
      publico: "GESTOR",
      accesos: [],
      albumPermiteDescargas: false,
    });
    expect(v.aviso).toContain("descargas");
    expect(v.aviso).toContain("SmugMug");
  });

  test("al voluntario no se le muestra ningún aviso de configuración", () => {
    const v = vistaDelPanel({
      estado: "APROBADO",
      publico: "VOLUNTARIO",
      accesos: [],
      albumPermiteDescargas: false,
      emparejada: false,
    });
    expect(v.aviso).toBeNull();
  });
});

describe("rutasARevalidar", () => {
  test("incluye la ficha de la cobertura, que es donde vive el panel", () => {
    expect(rutasARevalidar("cob-1")).toContain("/coberturas/c/cob-1");
  });

  test("la bandeja también, porque ahí se ve el estado de la entrega", () => {
    expect(rutasARevalidar("cob-1")).toContain("/coberturas");
  });

  test("sin la cobertura refresca al menos la bandeja, en vez de no refrescar nada", () => {
    expect(rutasARevalidar(null)).toEqual(["/coberturas"]);
  });
});

describe("textoWhatsappDeEntrega", () => {
  test("saluda por el primer nombre y lleva el enlace", () => {
    const t = textoWhatsappDeEntrega({
      nombre: "Ana Pérez",
      evento: "Maratón solidaria",
      institucion: "Foto Positiva",
      url: "https://fotoffice.com/entrega/foto-positiva/abc",
    });
    expect(t).toContain("Hola Ana");
    expect(t).toContain("Maratón solidaria");
    expect(t).toContain("Foto Positiva");
    expect(t).toContain("https://fotoffice.com/entrega/foto-positiva/abc");
  });

  test("sin institución no queda un hueco raro en el texto", () => {
    const t = textoWhatsappDeEntrega({
      nombre: "Banco de Alimentos",
      evento: "Maratón",
      institucion: null,
      url: "https://x/y",
    });
    expect(t).not.toContain("  ");
    expect(t).not.toContain("de .");
  });
});
