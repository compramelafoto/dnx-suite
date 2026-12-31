import { describe, expect, it } from "vitest";
import {
  cuerpoDeCobertura,
  decideCobertura,
  descripcionDeCobertura,
  idEventoDeCobertura,
  tituloDeCobertura,
  type CoberturaParaCalendario,
} from "./calendario-en-palabras";
import { leerHoraLocal } from "./hora-local";

const hora = (texto: string): Date => {
  const d = leerHoraLocal(texto);
  if (!d) throw new Error(`fecha de prueba inválida: ${texto}`);
  return d;
};

function cobertura(parches: Partial<CoberturaParaCalendario> = {}): CoberturaParaCalendario {
  return {
    id: "cmxf2oile000dlb08c7zx1cwt",
    titulo: "Apertura Gondolazo",
    estado: "BUSCANDO_EQUIPO",
    inicio: hora("2026-12-11T08:30"),
    fin: hora("2026-12-11T09:30"),
    direccion: "A. J. Paz 1065",
    ciudad: "Rosario",
    organizacion: "Banco de Alimentos Rosario",
    gestor: "Andrés Preumayr",
    url: "https://fotoffice.com/coberturas/c/cmxf2oile000dlb08c7zx1cwt",
    roles: [
      {
        nombre: "Fotógrafos",
        vacantes: 3,
        horario: null,
        personas: [
          { nombre: "Ana Pérez", estado: "CONFIRMADA" },
          { nombre: "Juan Gómez", estado: "INVITADA" },
        ],
      },
    ],
    ...parches,
  };
}

describe("idEventoDeCobertura", () => {
  it("usa sólo letras de la a a la v y dígitos, que es lo que admite Google", () => {
    // Un cuid trae w, x, y o z, que Google rechaza en un id de evento.
    const id = idEventoDeCobertura("cmxf2oile000dlb08c7zx1cwt");
    expect(id).toMatch(/^[a-v0-9]+$/);
    expect(id.length).toBeGreaterThanOrEqual(5);
  });

  it("es siempre el mismo para la misma cobertura y distinto para otra", () => {
    expect(idEventoDeCobertura("abc")).toBe(idEventoDeCobertura("abc"));
    expect(idEventoDeCobertura("abc")).not.toBe(idEventoDeCobertura("abd"));
  });
});

describe("tituloDeCobertura", () => {
  it("avisa que falta equipo, para que se vea en la vista de mes sin abrir el evento", () => {
    expect(tituloDeCobertura(cobertura())).toBe("Falta equipo · Apertura Gondolazo");
  });

  it("deja el título limpio cuando todos los roles tienen a su gente y esa gente aceptó", () => {
    const c = cobertura({
      roles: [
        {
          nombre: "Fotógrafos",
          vacantes: 2,
          horario: null,
          personas: [
            { nombre: "Ana Pérez", estado: "CONFIRMADA" },
            { nombre: "Juan Gómez", estado: "ACEPTADA" },
          ],
        },
      ],
    });
    expect(tituloDeCobertura(c)).toBe("Apertura Gondolazo");
  });

  it("no avisa que falta equipo en una cobertura que ya pasó", () => {
    expect(tituloDeCobertura(cobertura({ estado: "REALIZADA" }))).toBe("Apertura Gondolazo");
    expect(tituloDeCobertura(cobertura({ estado: "ENTREGADA" }))).toBe("Apertura Gondolazo");
    expect(tituloDeCobertura(cobertura({ estado: "CERRADA" }))).toBe("Apertura Gondolazo");
  });
});

describe("descripcionDeCobertura", () => {
  it("abre con el estado y cuántos lugares están cubiertos", () => {
    expect(descripcionDeCobertura(cobertura()).split("\n")[0]).toBe(
      "Buscando equipo · 1 de 3 lugares cubiertos",
    );
  });

  it("dice quién va y en qué anda cada uno, sin suponer el género de nadie", () => {
    const texto = descripcionDeCobertura(cobertura());
    expect(texto).toContain("• Fotógrafos (1 de 3) — Ana Pérez: confirmó · Juan Gómez: sin responder");
  });

  it("marca el rol que no tiene a nadie", () => {
    const c = cobertura({
      roles: [{ nombre: "Video", vacantes: 1, horario: null, personas: [] }],
    });
    expect(descripcionDeCobertura(c)).toContain("• Video (0 de 1) — falta cubrir");
  });

  it("suma el horario propio del rol cuando no es el del evento", () => {
    const c = cobertura({
      roles: [
        { nombre: "Video", vacantes: 1, horario: "de 09:00 a 09:30 hs", personas: [] },
      ],
    });
    expect(descripcionDeCobertura(c)).toContain("• Video (0 de 1, de 09:00 a 09:30 hs) — falta cubrir");
  });

  it("no cuenta a quien rechazó, canceló o fue reemplazado", () => {
    const c = cobertura({
      roles: [
        {
          nombre: "Fotógrafos",
          vacantes: 2,
          horario: null,
          personas: [
            { nombre: "Ana Pérez", estado: "CONFIRMADA" },
            { nombre: "Quien dijo que no", estado: "RECHAZADA" },
            { nombre: "Quien se bajó", estado: "CANCELADA" },
          ],
        },
      ],
    });
    const texto = descripcionDeCobertura(c);
    expect(texto).toContain("• Fotógrafos (1 de 2) — Ana Pérez: confirmó");
    expect(texto).not.toContain("Quien dijo que no");
    expect(texto).not.toContain("Quien se bajó");
  });

  it("nombra a quien gestiona el evento y a quién lo pidió", () => {
    const texto = descripcionDeCobertura(cobertura());
    expect(texto).toContain("Gestiona el evento: Andrés Preumayr");
    expect(texto).toContain("Pidió: Banco de Alimentos Rosario");
  });

  it("cierra con el enlace a la cobertura", () => {
    const texto = descripcionDeCobertura(cobertura());
    expect(texto.trimEnd().endsWith("https://fotoffice.com/coberturas/c/cmxf2oile000dlb08c7zx1cwt")).toBe(true);
  });

  it("se arregla sin enlace, sin organización y sin gestor", () => {
    const texto = descripcionDeCobertura(cobertura({ url: null, organizacion: null, gestor: null }));
    expect(texto).not.toContain("Ver en FOTOFFICE");
    expect(texto).not.toContain("Gestiona el evento:");
    expect(texto).not.toContain("Pidió:");
    expect(texto).toContain("• Fotógrafos (1 de 3)");
  });

  it("lo dice cuando todavía no hay roles, en vez de mostrar un hueco", () => {
    expect(descripcionDeCobertura(cobertura({ roles: [] }))).toContain(
      "Todavía no se armaron los roles de esta cobertura.",
    );
  });

  it("nunca lleva el briefing privado: no se le pasa ni como dato", () => {
    // El briefing es para quien va, no para un calendario que se puede compartir.
    const claves = Object.keys(cobertura());
    expect(claves).not.toContain("briefing");
    expect(claves).not.toContain("privateBriefing");
  });
});

describe("cuerpoDeCobertura", () => {
  it("manda la hora de reloj con el huso puesto, y NO la convierte a UTC", () => {
    // Las coberturas guardan hora de reloj argentina sin zona. Con `toISOString()` las 08:30
    // caerían en el calendario a las 05:30.
    const cuerpo = cuerpoDeCobertura(cobertura());
    expect(cuerpo.start).toEqual({
      dateTime: "2026-12-11T08:30:00",
      timeZone: "America/Argentina/Buenos_Aires",
    });
    expect(cuerpo.end).toEqual({
      dateTime: "2026-12-11T09:30:00",
      timeZone: "America/Argentina/Buenos_Aires",
    });
  });

  it("pone la dirección como lugar y deja la marca que permite reconocer sus eventos", () => {
    const cuerpo = cuerpoDeCobertura(cobertura());
    expect(cuerpo.location).toBe("A. J. Paz 1065, Rosario");
    expect(cuerpo.extendedProperties.private.foKind).toBe("cobertura");
    expect(cuerpo.extendedProperties.private.foCoberturaId).toBe("cmxf2oile000dlb08c7zx1cwt");
  });

  it("vacía el lugar en vez de omitirlo, para que un patch borre la dirección que ya no está", () => {
    const cuerpo = cuerpoDeCobertura(cobertura({ direccion: null, ciudad: null }));
    expect(cuerpo.location).toBe("");
  });

  it("siempre pide el evento confirmado, así un patch revive uno que alguien borró en Google", () => {
    expect(cuerpoDeCobertura(cobertura()).status).toBe("confirmed");
  });
});

describe("decideCobertura", () => {
  it("escribe el evento de una cobertura viva", () => {
    const d = decideCobertura(cobertura());
    expect(d.accion).toBe("upsert");
    expect(d.eventId).toBe(idEventoDeCobertura("cmxf2oile000dlb08c7zx1cwt"));
  });

  it("borra el evento de una cobertura cancelada", () => {
    const d = decideCobertura(cobertura({ estado: "CANCELADA" }));
    expect(d.accion).toBe("delete");
    expect(d.eventId).toBe(idEventoDeCobertura("cmxf2oile000dlb08c7zx1cwt"));
  });

  it("borra el evento de una cobertura cuyo horario dejó de tener sentido", () => {
    const c = cobertura({ inicio: hora("2026-12-11T10:00"), fin: hora("2026-12-11T08:00") });
    expect(decideCobertura(c).accion).toBe("delete");
  });

  it("deja en el calendario las que ya pasaron: son el registro de lo que se hizo", () => {
    expect(decideCobertura(cobertura({ estado: "ENTREGADA" })).accion).toBe("upsert");
  });
});
