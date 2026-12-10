import { describe, expect, it } from "vitest";
import {
  GALERIAS_POR_PAGINA,
  publicoDelVoluntario,
  puertaDeLaDescarga,
  vistaDelListadoDelPortal,
  type EntregaDelPortal,
} from "./galeria-portal-vista";

function entrega(campos: Partial<EntregaDelPortal> = {}): EntregaDelPortal {
  return {
    deliverableId: "ent-1",
    coverageId: "cob-1",
    titulo: "Maratón solidaria",
    estado: "ENTREGADO",
    cuando: new Date("2026-11-20T13:00:00Z"),
    ciudad: "Rafaela",
    emparejada: true,
    ...campos,
  };
}

describe("publicoDelVoluntario", () => {
  it("quien tiene la asignación aceptada de esa cobertura es el voluntario asignado", () => {
    expect(publicoDelVoluntario({ asignado: true })).toBe("VOLUNTARIO_ASIGNADO");
  });

  it("cualquier otro del padrón es voluntario y nada más", () => {
    expect(publicoDelVoluntario({ asignado: false })).toBe("VOLUNTARIO");
  });
});

describe("vistaDelListadoDelPortal", () => {
  it("decora los dos grupos que le dan, sin volver a partir nada", () => {
    const vista = vistaDelListadoDelPortal({
      mias: [entrega({ deliverableId: "ent-mia", coverageId: "cob-mia" })],
      delResto: [entrega({ deliverableId: "ent-otra", coverageId: "cob-otra" })],
    });

    expect(vista.mias.map((r) => r.deliverableId)).toEqual(["ent-mia"]);
    expect(vista.delResto.map((r) => r.deliverableId)).toEqual(["ent-otra"]);
  });

  it("marca cada renglón con si es suyo, para que la pantalla no lo adivine", () => {
    const vista = vistaDelListadoDelPortal({
      mias: [entrega({ coverageId: "cob-mia" })],
      delResto: [entrega({ coverageId: "cob-otra" })],
    });

    expect(vista.mias[0]?.mia).toBe(true);
    expect(vista.delResto[0]?.mia).toBe(false);
  });

  it("respeta el orden en que llegaron: las más nuevas primero las elige la consulta", () => {
    const vista = vistaDelListadoDelPortal({
      mias: [],
      delResto: [
        entrega({ deliverableId: "ent-nueva", coverageId: "a" }),
        entrega({ deliverableId: "ent-vieja", coverageId: "b" }),
      ],
    });

    expect(vista.delResto.map((r) => r.deliverableId)).toEqual(["ent-nueva", "ent-vieja"]);
  });

  it("dice el estado en palabras, no en mayúsculas de máquina", () => {
    const vista = vistaDelListadoDelPortal({
      mias: [],
      delResto: [
        entrega({ deliverableId: "a", coverageId: "a", estado: "EN_PREPARACION" }),
        entrega({ deliverableId: "b", coverageId: "b", estado: "OBSERVADO" }),
      ],
    });

    expect(vista.delResto.map((r) => r.etiquetaDeEstado)).toEqual([
      "En preparación",
      "Con observaciones",
    ]);
  });

  it("el enlace de cada renglón va al visor del portal, no a la ficha del panel", () => {
    const vista = vistaDelListadoDelPortal({
      mias: [],
      delResto: [entrega({ deliverableId: "ent-7" })],
    });

    expect(vista.delResto[0]?.href).toBe("/portal/coberturas/galerias/ent-7");
  });

  it("una entrega sin emparejar igual aparece: el visor es el que explica", () => {
    const vista = vistaDelListadoDelPortal({
      mias: [],
      delResto: [entrega({ deliverableId: "ent-sin-album", emparejada: false })],
    });

    expect(vista.delResto.map((r) => r.deliverableId)).toEqual(["ent-sin-album"]);
    expect(vista.delResto[0]?.emparejada).toBe(false);
  });

  it("sin ninguna galería en la institución, explica qué va a aparecer acá", () => {
    const vista = vistaDelListadoDelPortal({ mias: [], delResto: [] });

    expect(vista.vacio).toMatch(/todavía no hay ninguna galería/i);
    expect(vista.sinPropias).toBeNull();
  });

  it("sin galerías propias pero con las del resto, invita a mirar las de los demás", () => {
    const vista = vistaDelListadoDelPortal({ mias: [], delResto: [entrega()] });

    expect(vista.vacio).toBeNull();
    expect(vista.sinPropias).toMatch(/todavía no cubriste/i);
  });

  it("con galerías propias no hay ningún texto de vacío, ni aunque el resto esté vacío", () => {
    // Pasa de verdad: el voluntario cubrió la única cobertura con galería de la institución.
    const vista = vistaDelListadoDelPortal({ mias: [entrega()], delResto: [] });

    expect(vista.vacio).toBeNull();
    expect(vista.sinPropias).toBeNull();
  });

  it("el paginado del listado es de 20: una sola consulta por página y sin miniaturas", () => {
    expect(GALERIAS_POR_PAGINA).toBe(20);
  });
});

/**
 * Quién, con sesión, puede pedirle una foto suelta a FOTOFFICE, y de qué institución.
 *
 * La institución la devuelve la función junto con el público, y eso es el punto: las dos puertas
 * la resuelven con cookies distintas —la del panel con la del selector de institución, la del
 * portal con la de la ficha de socio— así que decidir el público sin decir de qué institución
 * dejaba la descarga pidiendo la entrega en la institución equivocada.
 */
describe("puertaDeLaDescarga", () => {
  const equipo = (campos: Partial<{ puedeVer: boolean; puedeCoordinar: boolean; entregaEsDeSuInstitucion: boolean }> = {}) => ({
    workspaceId: "ws-equipo",
    puedeVer: true,
    puedeCoordinar: false,
    entregaEsDeSuInstitucion: true,
    ...campos,
  });
  const socio = (campos: Partial<{ habilitado: boolean; asignado: boolean }> = {}) => ({
    workspaceId: "ws-socio",
    habilitado: true,
    asignado: false,
    ...campos,
  });

  it("quien coordina el módulo es el gestor, en su institución", () => {
    expect(puertaDeLaDescarga({ equipo: equipo({ puedeCoordinar: true }), voluntario: null })).toEqual({
      workspaceId: "ws-equipo",
      publico: "GESTOR",
    });
  });

  it("quien ve el módulo sin coordinarlo es voluntario", () => {
    expect(puertaDeLaDescarga({ equipo: equipo(), voluntario: null })?.publico).toBe("VOLUNTARIO");
  });

  it("el voluntario del portal que cubrió esa cobertura es el voluntario asignado", () => {
    expect(
      puertaDeLaDescarga({ equipo: null, voluntario: socio({ asignado: true }) }),
    ).toEqual({ workspaceId: "ws-socio", publico: "VOLUNTARIO_ASIGNADO" });
  });

  it("el voluntario del portal que no la cubrió igual puede bajar la foto", () => {
    expect(puertaDeLaDescarga({ equipo: null, voluntario: socio() })?.publico).toBe("VOLUNTARIO");
  });

  it("el socio sin perfil de colaborador habilitado no es nadie acá", () => {
    expect(
      puertaDeLaDescarga({ equipo: null, voluntario: socio({ habilitado: false, asignado: true }) }),
    ).toBeNull();
  });

  it("sin equipo y sin ficha de socio, no es nadie", () => {
    expect(puertaDeLaDescarga({ equipo: null, voluntario: null })).toBeNull();
  });

  it("el equipo gana sobre el portal cuando la entrega es de la institución del equipo", () => {
    expect(
      puertaDeLaDescarga({
        equipo: equipo({ puedeCoordinar: true }),
        voluntario: socio(),
      }),
    ).toEqual({ workspaceId: "ws-equipo", publico: "GESTOR" });
  });

  it("si la entrega NO es de la institución del equipo, cae al portal en vez de cortar en 404", () => {
    // El caso que rompía de verdad: alguien que es equipo de una institución y socio de otra. La
    // pantalla del portal le dibujaba la grilla (usa la ficha de socio) y cada descarga moría en
    // 404, porque la puerta del equipo devolvía la institución del panel —que sin cookie prefiere
    // DNX Estudio— y la entrega no estaba ahí.
    expect(
      puertaDeLaDescarga({
        equipo: equipo({ puedeCoordinar: true, entregaEsDeSuInstitucion: false }),
        voluntario: socio({ asignado: true }),
      }),
    ).toEqual({ workspaceId: "ws-socio", publico: "VOLUNTARIO_ASIGNADO" });
  });

  it("entrega ajena al equipo y sin ficha de socio: nadie, y la ruta devuelve 404", () => {
    expect(
      puertaDeLaDescarga({
        equipo: equipo({ entregaEsDeSuInstitucion: false }),
        voluntario: null,
      }),
    ).toBeNull();
  });

  it("quien no llega ni a ver el módulo cae al camino del portal, no al del equipo", () => {
    expect(
      puertaDeLaDescarga({
        equipo: equipo({ puedeVer: false, puedeCoordinar: false }),
        voluntario: socio({ asignado: true }),
      }),
    ).toEqual({ workspaceId: "ws-socio", publico: "VOLUNTARIO_ASIGNADO" });
  });
});
