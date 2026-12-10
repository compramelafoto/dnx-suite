import { describe, expect, it } from "vitest";
import { buildCallWhatsappText } from "./compartir";
import type { ConvocatoriaParaVoluntario } from "./convocatoria-en-palabras";

/**
 * El mensaje que la coordinación copia para pegar en el grupo de WhatsApp.
 *
 * Lo que se verifica acá es lo que hace que el mensaje sirva: que lleve los datos con los que
 * alguien decide si va, que lo que falta no deje renglones a medias, y que la hora sea la de
 * Argentina. Un mensaje con «*HORA:* » vacío o con la hora corrida tres horas es peor que no
 * tener el botón: se manda a ochenta personas y nadie lo revisa antes.
 */

const BASE: ConvocatoriaParaVoluntario = {
  // Los horarios cargados en un formulario se guardan como la hora de reloj argentina, sin
  // zona, y se leen tal cual (ver `hora-local.ts`): estos dos son las 08:30 y las 09:30 del
  // 11/12/2026 en Rosario.
  startsAt: new Date("2026-12-11T08:30:00Z"),
  endsAt: new Date("2026-12-11T09:30:00Z"),
  addressLine: "A. J. Paz 1065",
  city: "Rosario",
  publicSummary: "El Banco de Alimentos convoca a más de 800 voluntarios.",
  eventDescription: "Lo que escribió la organización.",
  keyMoments: "La apertura",
  applicationsCloseAt: new Date("2026-12-10T20:00:00Z"),
  roles: [
    {
      name: "Fotógrafos",
      lugaresLibres: 2,
      horario: null,
      equipmentRequired: "flash",
      requirements: null,
      minExperience: null,
    },
  ],
};

const armar = (extra: Partial<ConvocatoriaParaVoluntario> = {}) =>
  buildCallWhatsappText({
    callTitle: "Apertura Gondolazo",
    callUrl: "https://fotoffice.com/portal/coberturas/abc123",
    ...BASE,
    ...extra,
  });

describe("el mensaje para el grupo", () => {
  it("lleva con qué decidir: cuándo, dónde, de qué se trata y qué roles hacen falta", () => {
    const texto = armar();
    expect(texto).toContain("*Apertura Gondolazo*");
    expect(texto).toContain("El Banco de Alimentos convoca a más de 800 voluntarios.");
    expect(texto).toContain("*DÓNDE:* A. J. Paz 1065, Rosario");
    expect(texto).toContain("*HORARIO PRINCIPAL:* La apertura");
    expect(texto).toContain("Fotógrafos — 2 lugares libres");
    expect(texto).toContain("Hace falta llevar: flash");
  });

  it("dice la hora que se cargó, sin correrla", () => {
    // El error clásico de este módulo: tratar un horario cargado como si fuera un instante en
    // UTC y mostrarlo tres horas antes. Una convocatoria de las 08:30 que sale como 05:30 manda
    // gente a la hora equivocada a algo que no se repite.
    expect(armar()).toContain("*CUÁNDO:* 11.12.2026, 08:30 hasta las 09:30 hs");
    expect(armar()).toContain("Te podés anotar hasta el 10.12.2026, 20:00 hs.");
  });

  it("termina con el enlace, en su propio renglón", () => {
    const renglones = armar().trim().split("\n");
    expect(renglones.at(-1)).toBe(
      "Anotate acá: https://fotoffice.com/portal/coberturas/abc123",
    );
  });

  it("lo que falta no deja renglón", () => {
    const texto = armar({
      publicSummary: null,
      eventDescription: null,
      keyMoments: null,
      applicationsCloseAt: null,
      addressLine: null,
      city: null,
    });
    expect(texto).not.toContain("*DÓNDE:*");
    expect(texto).not.toContain("*HORARIO PRINCIPAL:*");
    expect(texto).not.toContain("Te podés anotar hasta");
    // Y lo que sí hay sigue entero: un mensaje corto, no uno roto.
    expect(texto).toContain("*CUÁNDO:*");
    expect(texto).toContain("Anotate acá:");
  });

  it("el resumen de quien coordina le gana a la descripción de la organización", () => {
    expect(armar()).not.toContain("Lo que escribió la organización.");
    expect(armar({ publicSummary: null })).toContain("Lo que escribió la organización.");
  });

  it("un rol completo se sigue mostrando, con la invitación a ser suplente", () => {
    const texto = armar({
      roles: [
        {
          name: "Fotógrafos",
          lugaresLibres: 0,
          horario: null,
          equipmentRequired: null,
          requirements: null,
          minExperience: null,
        },
      ],
    });
    expect(texto).toContain("completo, pero podés anotarte como suplente");
  });

  it("sin roles cargados no deja el título de la lista colgado", () => {
    const texto = armar({ roles: [] });
    expect(texto).not.toContain("*Lo que hace falta:*");
    expect(texto).toContain("*CUÁNDO:*");
  });
});
