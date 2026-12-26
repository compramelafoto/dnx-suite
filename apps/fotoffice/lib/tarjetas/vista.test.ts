import { describe, expect, it } from "vitest";
import { vistaDeTarjetas, type EstadoTarjetas } from "./vista";

const v = (estado: EstadoTarjetas, c: Partial<Parameters<typeof vistaDeTarjetas>[0]> = {}) =>
  vistaDeTarjetas({ estado, puedeEditar: true, puedeAprobar: true, faltanFotos: false, seleccionCambio: false, ...c });

describe("vistaDeTarjetas", () => {
  it("cada estado ofrece sólo lo que corresponde", () => {
    expect(v("SIN_ARMAR")).toMatchObject({ armar: true, editar: false, aprobar: false, enviar: false });
    expect(v("PARA_APROBAR")).toMatchObject({ armar: false, editar: true, aprobar: true, enviar: false });
    expect(v("APROBADO")).toMatchObject({ editar: true, aprobar: false, enviar: true });
    for (const e of ["ENVIANDO", "ENVIADO"] as const) expect(v(e, { seleccionCambio: true })).toMatchObject({ editar: false, aprobar: false, enviar: false, avisoCambio: false });
  });
  it("quien no aprueba ve que falta la aprobación, y quien sólo mira no toca nada", () => {
    expect(v("PARA_APROBAR", { puedeAprobar: false })).toMatchObject({ editar: true, aprobar: false, esperaAprobacion: true });
    expect(v("PARA_APROBAR", { puedeEditar: false })).toMatchObject({ editar: false, aprobar: false, esperaAprobacion: true });
    expect(v("SIN_ARMAR", { puedeEditar: false }).armar).toBe(false);
  });
  it("con una foto que ya no está no se aprueba ni se manda", () => {
    expect(v("PARA_APROBAR", { faltanFotos: true }).aprobar).toBe(false);
    expect(v("APROBADO", { faltanFotos: true }).enviar).toBe(false);
  });
});
