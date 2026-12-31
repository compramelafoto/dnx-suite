import { describe, expect, it } from "vitest";
import { HORAS_DE_MARGEN } from "./baja-voluntario";
import { leerHoraLocal } from "./hora-local";
import { HORAS_DE_AVISO, necesitaRecordatorio } from "./recordatorios";

/** Una hora de reloj del módulo, como la devuelve la base (sin zona). */
function reloj(texto: string): Date {
  const d = leerHoraLocal(texto);
  if (!d) throw new Error(`fecha de prueba mal escrita: ${texto}`);
  return d;
}
/** Un instante de verdad, en hora argentina. */
const instante = (texto: string) => new Date(`${texto.replace(" ", "T")}-03:00`);

const base = {
  assignmentStatus: "CONFIRMADA",
  coverageStatus: "EQUIPO_CONFIRMADO",
  yaSeEnvio: false,
};

describe("necesitaRecordatorio", () => {
  it("llega con el margen de 72 horas todavía entero, no justo cuando se agota", () => {
    // La pasada es diaria. Si la ventana fuera de 72 horas clavadas, a un evento del sábado a
    // las 15:00 la pasada del miércoles a las 10:00 (77 horas) lo dejaría afuera y lo tomaría
    // recién la del jueves, con 53 horas: el recordatorio llegaría SIEMPRE con menos margen del
    // que se le pide a la gente que avise. Por eso la ventana mira un día más.
    expect(
      necesitaRecordatorio({
        ...base,
        empieza: reloj("2026-12-20 15:00:00"),
        ahora: instante("2026-12-17 10:00"),
      }),
    ).toBe(true);
  });

  it("no sale antes de tiempo: todavía falta más que la ventana", () => {
    expect(
      necesitaRecordatorio({
        ...base,
        empieza: reloj("2026-12-20 15:00:00"),
        ahora: instante("2026-12-15 10:00"),
      }),
    ).toBe(false);
  });

  it("sale igual si confirmó tarde y ya está dentro de la ventana", () => {
    // El recordatorio no es un aviso «a las 72 horas exactas»: es el primero que se puede
    // mandar. Quien confirma faltando 20 horas lo recibe en la pasada siguiente, no nunca.
    expect(
      necesitaRecordatorio({
        ...base,
        empieza: reloj("2026-12-20 15:00:00"),
        ahora: instante("2026-12-19 19:00"),
      }),
    ).toBe(true);
  });

  it("no sale una segunda vez", () => {
    expect(
      necesitaRecordatorio({
        ...base,
        yaSeEnvio: true,
        empieza: reloj("2026-12-20 15:00:00"),
        ahora: instante("2026-12-18 10:00"),
      }),
    ).toBe(false);
  });

  it("no sale cuando la actividad ya empezó", () => {
    expect(
      necesitaRecordatorio({
        ...base,
        empieza: reloj("2026-12-20 15:00:00"),
        ahora: instante("2026-12-20 15:30"),
      }),
    ).toBe(false);
  });

  it("sólo a quien dijo que sí", () => {
    for (const estado of ["ACEPTADA", "CONFIRMADA"]) {
      expect(
        necesitaRecordatorio({
          ...base,
          assignmentStatus: estado,
          empieza: reloj("2026-12-20 15:00:00"),
          ahora: instante("2026-12-18 10:00"),
        }),
      ).toBe(true);
    }
    // A quien todavía no contestó se le recuerda la invitación, no el evento: ése es otro aviso.
    for (const estado of ["INVITADA", "PROPUESTA", "RECHAZADA", "BAJA", "CANCELADA"]) {
      expect(
        necesitaRecordatorio({
          ...base,
          assignmentStatus: estado,
          empieza: reloj("2026-12-20 15:00:00"),
          ahora: instante("2026-12-18 10:00"),
        }),
      ).toBe(false);
    }
  });

  it("no sale si la cobertura se cayó o ya se dio por hecha", () => {
    for (const estado of ["CANCELADA", "REALIZADA", "ENTREGADA", "CERRADA"]) {
      expect(
        necesitaRecordatorio({
          ...base,
          coverageStatus: estado,
          empieza: reloj("2026-12-20 15:00:00"),
          ahora: instante("2026-12-18 10:00"),
        }),
      ).toBe(false);
    }
  });

  it("la ventana sigue al margen, más la pasada diaria", () => {
    // Si algún día se cambia el margen, la ventana tiene que moverse sola: el recordatorio
    // existe justamente para que ese margen sea posible de cumplir.
    expect(HORAS_DE_AVISO).toBe(HORAS_DE_MARGEN + 24);
  });
});
