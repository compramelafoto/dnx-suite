import { describe, expect, test } from "vitest";

import {
  ESTADOS_APROBADOS,
  permisosDeGaleria,
  type EstadoEntrega,
  type PublicoDeGaleria,
} from "./galeria-permisos";

const TODOS_LOS_ESTADOS: EstadoEntrega[] = [
  "PENDIENTE",
  "EN_PREPARACION",
  "ENTREGADO",
  "OBSERVADO",
  "APROBADO",
  "CERRADO",
];

const TODOS_LOS_PUBLICOS: PublicoDeGaleria[] = [
  "GESTOR",
  "VOLUNTARIO_ASIGNADO",
  "VOLUNTARIO",
  "ONG",
];

describe("permisosDeGaleria", () => {
  test("el gestor administra y elige el tamaño en cualquier estado", () => {
    for (const estado of TODOS_LOS_ESTADOS) {
      const p = permisosDeGaleria({ publico: "GESTOR", estado, albumPermiteDescargas: true });
      expect(p.administrar).toBe(true);
      expect(p.elegirTamano).toBe(true);
    }
  });

  test("el gestor sólo puede dar acceso a la ONG con la entrega aprobada", () => {
    expect(
      permisosDeGaleria({ publico: "GESTOR", estado: "EN_PREPARACION", albumPermiteDescargas: true })
        .darAccesoAOng,
    ).toBe(false);
    expect(
      permisosDeGaleria({ publico: "GESTOR", estado: "OBSERVADO", albumPermiteDescargas: true })
        .darAccesoAOng,
    ).toBe(false);
    expect(
      permisosDeGaleria({ publico: "GESTOR", estado: "ENTREGADO", albumPermiteDescargas: true })
        .darAccesoAOng,
    ).toBe(true);
    expect(
      permisosDeGaleria({ publico: "GESTOR", estado: "APROBADO", albumPermiteDescargas: true })
        .darAccesoAOng,
    ).toBe(true);
  });

  test("el gestor sigue manejando el acceso cuando la entrega ya se cerró", () => {
    // La entrega pasa a CERRADO justo AL mandarle el enlace a la ONG (tarea 7). Si ahí se le
    // cayera el permiso, el gestor no podría reenviar, regenerar ni anular lo que acaba de dar.
    expect(
      permisosDeGaleria({ publico: "GESTOR", estado: "CERRADO", albumPermiteDescargas: true })
        .darAccesoAOng,
    ).toBe(true);
  });

  test("el voluntario asignado sube; el que no, no", () => {
    expect(
      permisosDeGaleria({
        publico: "VOLUNTARIO_ASIGNADO",
        estado: "EN_PREPARACION",
        albumPermiteDescargas: true,
      }).subir,
    ).toBe(true);
    expect(
      permisosDeGaleria({
        publico: "VOLUNTARIO",
        estado: "EN_PREPARACION",
        albumPermiteDescargas: true,
      }).subir,
    ).toBe(false);
  });

  test("el voluntario ve las galerías de los demás en cualquier estado, sin administrarlas", () => {
    for (const estado of TODOS_LOS_ESTADOS) {
      const p = permisosDeGaleria({ publico: "VOLUNTARIO", estado, albumPermiteDescargas: true });
      expect(p.ver).toBe(true);
      expect(p.administrar).toBe(false);
    }
  });

  test("la ONG sólo ve y descarga con la entrega aprobada", () => {
    expect(
      permisosDeGaleria({ publico: "ONG", estado: "OBSERVADO", albumPermiteDescargas: true }).ver,
    ).toBe(false);
    expect(
      permisosDeGaleria({ publico: "ONG", estado: "APROBADO", albumPermiteDescargas: true }).ver,
    ).toBe(true);
  });

  test("la ONG que no puede ver tampoco puede descargar nada", () => {
    for (const estado of TODOS_LOS_ESTADOS.filter((e) => !ESTADOS_APROBADOS.includes(e))) {
      const p = permisosDeGaleria({ publico: "ONG", estado, albumPermiteDescargas: true });
      expect(p.ver).toBe(false);
      expect(p.descargarFoto).toBe(false);
      expect(p.descargarTodo).toBe(false);
    }
  });

  test("si el álbum no permite descargas, nadie ve el botón de descargar todo", () => {
    for (const publico of TODOS_LOS_PUBLICOS) {
      const p = permisosDeGaleria({ publico, estado: "APROBADO", albumPermiteDescargas: false });
      expect(p.descargarTodo).toBe(false);
    }
  });

  test("el álbum sin descargas no tapa la foto suelta, que sale por FOTOFFICE", () => {
    const p = permisosDeGaleria({
      publico: "ONG",
      estado: "APROBADO",
      albumPermiteDescargas: false,
    });
    expect(p.descargarFoto).toBe(true);
  });

  test("la ONG nunca administra ni elige el tamaño", () => {
    const p = permisosDeGaleria({ publico: "ONG", estado: "APROBADO", albumPermiteDescargas: true });
    expect(p.administrar).toBe(false);
    expect(p.elegirTamano).toBe(false);
    expect(p.darAccesoAOng).toBe(false);
  });

  test("la ONG no sube nunca", () => {
    for (const estado of TODOS_LOS_ESTADOS) {
      expect(
        permisosDeGaleria({ publico: "ONG", estado, albumPermiteDescargas: true }).subir,
      ).toBe(false);
    }
  });

  test("ESTADOS_APROBADOS son los tres de después de la entrega", () => {
    expect([...ESTADOS_APROBADOS]).toEqual(["ENTREGADO", "APROBADO", "CERRADO"]);
  });
});
