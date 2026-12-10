import { describe, expect, it } from "vitest";
import {
  GALERIAS_POR_PAGINA,
  publicoDelVoluntario,
  publicoInternoDeGaleria,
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
  it("separa las coberturas que cubrió de las del resto de la institución", () => {
    const vista = vistaDelListadoDelPortal({
      entregas: [
        entrega({ deliverableId: "ent-mia", coverageId: "cob-mia" }),
        entrega({ deliverableId: "ent-otra", coverageId: "cob-otra" }),
      ],
      misCoberturas: ["cob-mia"],
    });

    expect(vista.mias.map((r) => r.deliverableId)).toEqual(["ent-mia"]);
    expect(vista.delResto.map((r) => r.deliverableId)).toEqual(["ent-otra"]);
  });

  it("marca cada renglón con si es suyo, para que la pantalla no lo adivine", () => {
    const vista = vistaDelListadoDelPortal({
      entregas: [entrega({ coverageId: "cob-mia" }), entrega({ coverageId: "cob-otra" })],
      misCoberturas: ["cob-mia"],
    });

    expect(vista.mias[0]?.mia).toBe(true);
    expect(vista.delResto[0]?.mia).toBe(false);
  });

  it("una cobertura suya con dos entregas pone las dos en el grupo de las suyas", () => {
    const vista = vistaDelListadoDelPortal({
      entregas: [
        entrega({ deliverableId: "ent-a", coverageId: "cob-mia" }),
        entrega({ deliverableId: "ent-b", coverageId: "cob-mia" }),
      ],
      misCoberturas: ["cob-mia"],
    });

    expect(vista.mias.map((r) => r.deliverableId)).toEqual(["ent-a", "ent-b"]);
    expect(vista.delResto).toEqual([]);
  });

  it("respeta el orden en que llegaron: las más nuevas primero las elige la consulta", () => {
    const vista = vistaDelListadoDelPortal({
      entregas: [
        entrega({ deliverableId: "ent-nueva", coverageId: "a" }),
        entrega({ deliverableId: "ent-vieja", coverageId: "b" }),
      ],
      misCoberturas: [],
    });

    expect(vista.delResto.map((r) => r.deliverableId)).toEqual(["ent-nueva", "ent-vieja"]);
  });

  it("dice el estado en palabras, no en mayúsculas de máquina", () => {
    const vista = vistaDelListadoDelPortal({
      entregas: [
        entrega({ deliverableId: "a", coverageId: "a", estado: "EN_PREPARACION" }),
        entrega({ deliverableId: "b", coverageId: "b", estado: "OBSERVADO" }),
      ],
      misCoberturas: [],
    });

    expect(vista.delResto.map((r) => r.etiquetaDeEstado)).toEqual([
      "En preparación",
      "Con observaciones",
    ]);
  });

  it("el enlace de cada renglón va al visor del portal, no a la ficha del panel", () => {
    const vista = vistaDelListadoDelPortal({
      entregas: [entrega({ deliverableId: "ent-7" })],
      misCoberturas: [],
    });

    expect(vista.delResto[0]?.href).toBe("/portal/coberturas/galerias/ent-7");
  });

  it("una entrega sin emparejar igual aparece: el visor es el que explica", () => {
    const vista = vistaDelListadoDelPortal({
      entregas: [entrega({ deliverableId: "ent-sin-album", emparejada: false })],
      misCoberturas: [],
    });

    expect(vista.delResto.map((r) => r.deliverableId)).toEqual(["ent-sin-album"]);
    expect(vista.delResto[0]?.emparejada).toBe(false);
  });

  it("sin ninguna galería en la institución, explica qué va a aparecer acá", () => {
    const vista = vistaDelListadoDelPortal({ entregas: [], misCoberturas: [] });

    expect(vista.mias).toEqual([]);
    expect(vista.delResto).toEqual([]);
    expect(vista.vacio).toMatch(/todavía no hay ninguna galería/i);
    // El otro texto no corresponde: no es que le falten las suyas, es que no hay ninguna.
    expect(vista.sinPropias).toBeNull();
  });

  it("sin galerías propias pero con las del resto, invita a mirar las de los demás", () => {
    const vista = vistaDelListadoDelPortal({
      entregas: [entrega({ coverageId: "cob-otra" })],
      misCoberturas: [],
    });

    expect(vista.vacio).toBeNull();
    expect(vista.sinPropias).toMatch(/todavía no cubriste/i);
  });

  it("con galerías propias no hay ningún texto de vacío", () => {
    const vista = vistaDelListadoDelPortal({
      entregas: [entrega({ coverageId: "cob-mia" })],
      misCoberturas: ["cob-mia"],
    });

    expect(vista.vacio).toBeNull();
    expect(vista.sinPropias).toBeNull();
  });

  it("el paginado del listado es de 20: una sola consulta por página y sin miniaturas", () => {
    expect(GALERIAS_POR_PAGINA).toBe(20);
  });
});

/**
 * Quién, con sesión, puede pedirle una foto suelta a FOTOFFICE.
 *
 * Es la tabla que arreglaba el hueco: la ruta de la foto pedía nivel del módulo de coberturas, y
 * el voluntario del portal no lo tiene. Sin este camino, su pantalla mostraba fotos que al
 * tocarlas lo mandaban al tablero.
 */
describe("publicoInternoDeGaleria", () => {
  it("quien coordina el módulo es el gestor", () => {
    expect(
      publicoInternoDeGaleria({
        equipo: { puedeVer: true, puedeCoordinar: true },
        voluntario: null,
      }),
    ).toBe("GESTOR");
  });

  it("quien ve el módulo sin coordinarlo es voluntario", () => {
    expect(
      publicoInternoDeGaleria({
        equipo: { puedeVer: true, puedeCoordinar: false },
        voluntario: null,
      }),
    ).toBe("VOLUNTARIO");
  });

  it("el voluntario del portal que cubrió esa cobertura es el voluntario asignado", () => {
    expect(
      publicoInternoDeGaleria({
        equipo: null,
        voluntario: { habilitado: true, asignado: true },
      }),
    ).toBe("VOLUNTARIO_ASIGNADO");
  });

  it("el voluntario del portal que no la cubrió igual puede bajar la foto", () => {
    expect(
      publicoInternoDeGaleria({
        equipo: null,
        voluntario: { habilitado: true, asignado: false },
      }),
    ).toBe("VOLUNTARIO");
  });

  it("el socio sin perfil de colaborador habilitado no es nadie acá", () => {
    expect(
      publicoInternoDeGaleria({
        equipo: null,
        voluntario: { habilitado: false, asignado: true },
      }),
    ).toBeNull();
  });

  it("sin equipo y sin ficha de socio, no es nadie", () => {
    expect(publicoInternoDeGaleria({ equipo: null, voluntario: null })).toBeNull();
  });

  it("el equipo gana sobre el portal: quien es las dos cosas entra por la puerta que da más", () => {
    // Una misma persona puede ser socia Y parte del equipo. Si el portal ganara, un gestor que
    // además es socio perdería permisos al bajar una foto.
    expect(
      publicoInternoDeGaleria({
        equipo: { puedeVer: true, puedeCoordinar: true },
        voluntario: { habilitado: true, asignado: false },
      }),
    ).toBe("GESTOR");
  });

  it("quien no llega ni a ver el módulo cae al camino del portal, no al del equipo", () => {
    // Pertenecer al workspace sin nivel del módulo no alcanza: ahí decide la ficha de socio.
    expect(
      publicoInternoDeGaleria({
        equipo: { puedeVer: false, puedeCoordinar: false },
        voluntario: { habilitado: true, asignado: true },
      }),
    ).toBe("VOLUNTARIO_ASIGNADO");
  });
});
