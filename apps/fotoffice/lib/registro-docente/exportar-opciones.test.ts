import { describe, expect, it } from "vitest";
import {
  ESTILOS_EXPORTAR,
  INFO_SECCION,
  SECCIONES_EXPORTAR,
  firmaOpciones,
  hayContenidoDeClase,
  opcionesAParametros,
  opcionesDesdeParametros,
  opcionesGuardadas,
  opcionesPorDefecto,
  seccionesCompletas,
  seccionesSoloTitulos,
} from "./exportar-opciones";

describe("opciones de exportación", () => {
  it("hay cuatro estilos distintos", () => {
    expect(ESTILOS_EXPORTAR).toEqual(["calido", "clasico", "minimalista", "compacto"]);
  });

  it("cada sección sale de un campo real del modelo de planificación", () => {
    // Si cambia el modelo, este mapa obliga a revisar las casillas.
    const campo: Record<(typeof SECCIONES_EXPORTAR)[number], string> = {
      portada: "DocentePlanificacion.titulo/materia/anio",
      indice: "unidades y clases",
      descripcionPlan: "DocentePlanificacion.descripcion",
      descripcionUnidad: "DocentePlanUnidad.descripcion",
      temas: "DocentePlanClase.temas",
      tarea: "DocentePlanClase.tarea",
      paraTraer: "DocentePlanClase.paraTraer",
      tpModelo: "DocentePlanClase.tpModelo",
      materiales: "DocentePlanMaterial",
      archivos: "DocentePlanMaterial (ARCHIVO)",
      notasPrivadas: "DocentePlanClase.notasPrivadas",
    };
    expect(Object.keys(campo).sort()).toEqual([...SECCIONES_EXPORTAR].sort());
    expect(Object.keys(INFO_SECCION).sort()).toEqual([...SECCIONES_EXPORTAR].sort());
  });

  it("por defecto sale lo mismo que el cuadernillo de siempre y nunca las notas privadas ni el TP", () => {
    const o = opcionesPorDefecto();
    expect(o.estilo).toBe("calido");
    expect(SECCIONES_EXPORTAR.filter((s) => o.secciones[s])).toEqual(["portada", "indice", "temas", "tarea", "paraTraer", "materiales", "archivos"]);
    expect(seccionesCompletas().notasPrivadas).toBe(false);
  });

  it("ida y vuelta por la URL, incluido «sólo títulos»", () => {
    for (const estilo of ESTILOS_EXPORTAR) {
      for (const secciones of [opcionesPorDefecto().secciones, seccionesSoloTitulos(), seccionesCompletas()]) {
        const o = { estilo, secciones };
        expect(opcionesDesdeParametros(opcionesAParametros(o))).toEqual(o);
      }
    }
    expect(opcionesAParametros({ estilo: "compacto", secciones: seccionesSoloTitulos() }).toString()).toBe("estilo=compacto&incluir=");
  });

  it("sin estilo en la URL no hay opciones (descarga de siempre); estilo raro cae al cálido; claves raras se ignoran", () => {
    expect(opcionesDesdeParametros(new URLSearchParams("clase=c1"))).toBeNull();
    const o = opcionesDesdeParametros(new URLSearchParams("estilo=neon&incluir=temas,hackeo"));
    expect(o?.estilo).toBe("calido");
    expect(SECCIONES_EXPORTAR.filter((s) => o?.secciones[s])).toEqual(["temas"]);
  });

  it("la firma cambia con el estilo y con cada casilla", () => {
    const base = opcionesPorDefecto();
    const firmas = new Set([firmaOpciones(base)]);
    for (const e of ESTILOS_EXPORTAR) firmas.add(firmaOpciones({ ...base, estilo: e }));
    for (const s of SECCIONES_EXPORTAR) firmas.add(firmaOpciones({ ...base, secciones: { ...base.secciones, [s]: !base.secciones[s] } }));
    expect(firmas.size).toBe(1 + (ESTILOS_EXPORTAR.length - 1) + SECCIONES_EXPORTAR.length);
  });

  it("recordar la última elección tolera datos rotos o de otra versión", () => {
    expect(opcionesGuardadas(null)).toEqual(opcionesPorDefecto());
    expect(opcionesGuardadas("{roto")).toEqual(opcionesPorDefecto());
    const o = opcionesGuardadas(JSON.stringify({ estilo: "minimalista", secciones: { temas: false, notasPrivadas: true, otra: true, tarea: "sí" } }));
    expect(o.estilo).toBe("minimalista");
    expect(o.secciones.temas).toBe(false);
    expect(o.secciones.notasPrivadas).toBe(true);
    expect(o.secciones.tarea).toBe(true);
    expect(o.secciones).not.toHaveProperty("otra");
    expect(opcionesGuardadas(JSON.stringify({ estilo: "x" })).estilo).toBe("calido");
  });

  it("sólo títulos no tiene contenido de clase; con una casilla de clase, sí", () => {
    expect(hayContenidoDeClase(seccionesSoloTitulos())).toBe(false);
    expect(hayContenidoDeClase({ ...seccionesSoloTitulos(), portada: true, indice: true })).toBe(false);
    expect(hayContenidoDeClase({ ...seccionesSoloTitulos(), paraTraer: true })).toBe(true);
  });
});
