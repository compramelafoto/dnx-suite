import { describe, expect, it } from "vitest";
import {
  HORAS_DE_MARGEN,
  anticipacionEnPalabras,
  estadoDeLaBaja,
  horasHastaElEvento,
  textosDeLaBaja,
} from "./baja-voluntario";
import { leerHoraLocal } from "./hora-local";

/** Una hora de reloj argentina, como la guarda el módulo. */
function reloj(texto: string): Date {
  const d = leerHoraLocal(texto);
  if (!d) throw new Error(`fecha de prueba mal escrita: ${texto}`);
  return d;
}

/** Un instante real, escrito en UTC. */
function instante(texto: string): Date {
  return new Date(texto);
}

describe("horasHastaElEvento", () => {
  it("cuenta las horas que faltan tratando la columna como hora de reloj argentina", () => {
    // 15:00 de reloj argentino son las 18:00 UTC. Mirado a las 15:00 UTC —las 12 en la
    // Argentina— faltan tres horas.
    expect(horasHastaElEvento(reloj("2026-12-20T15:00"), instante("2026-12-20T15:00:00Z"))).toBe(3);
  });

  it("da negativo cuando el evento ya empezó", () => {
    expect(
      horasHastaElEvento(reloj("2026-12-20T15:00"), instante("2026-12-20T20:00:00Z")),
    ).toBeLessThan(0);
  });

  it("no depende de la zona de la máquina: el mismo cálculo en un servidor en UTC", () => {
    // El error que esto evita es comparar `startsAt` crudo contra `new Date()`: daría tres
    // horas de diferencia según dónde corra, y justo en el borde de las 72 cambiaría el aviso.
    const faltan = horasHastaElEvento(reloj("2026-12-20T09:00"), instante("2026-12-17T12:00:00Z"));
    expect(faltan).toBe(72);
  });
});

describe("estadoDeLaBaja", () => {
  const base = {
    coverageStatus: "EQUIPO_CONFIRMADO",
    empieza: reloj("2026-12-20T15:00"),
    ahora: instante("2026-12-10T12:00:00Z"),
  };

  it("quien confirmó y tiene tiempo de sobra puede avisar, sin apuro", () => {
    const estado = estadoDeLaBaja({ ...base, assignmentStatus: "CONFIRMADA" });
    expect(estado.puede).toBe(true);
    if (estado.puede) expect(estado.sobreLaHora).toBe(false);
  });

  it("quien aceptó también puede: dijo que sí igual", () => {
    const estado = estadoDeLaBaja({ ...base, assignmentStatus: "ACEPTADA" });
    expect(estado.puede).toBe(true);
  });

  it("sobre la hora sigue pudiendo, y eso es a propósito", () => {
    // Si el botón desapareciera faltando un día, la persona no avisa y el día del evento no
    // aparece: cambiaríamos una baja avisada por un ausente sorpresa.
    const estado = estadoDeLaBaja({
      ...base,
      assignmentStatus: "CONFIRMADA",
      ahora: instante("2026-12-19T22:00:00Z"),
    });
    expect(estado.puede).toBe(true);
    if (estado.puede) expect(estado.sobreLaHora).toBe(true);
  });

  it("a las 72 horas justas todavía no es sobre la hora", () => {
    const estado = estadoDeLaBaja({
      ...base,
      assignmentStatus: "CONFIRMADA",
      ahora: instante("2026-12-17T18:00:00Z"),
    });
    expect(estado.puede).toBe(true);
    if (estado.puede) {
      expect(estado.horasQueFaltan).toBe(HORAS_DE_MARGEN);
      expect(estado.sobreLaHora).toBe(false);
    }
  });

  it("a quien todavía no respondió la invitación no se le ofrece: para eso están sus botones", () => {
    expect(estadoDeLaBaja({ ...base, assignmentStatus: "INVITADA" }).puede).toBe(false);
  });

  it("quien ya se dio de baja no se da de baja de nuevo", () => {
    expect(estadoDeLaBaja({ ...base, assignmentStatus: "BAJA" }).puede).toBe(false);
  });

  it("a quien la coordinación ya sacó del equipo tampoco", () => {
    expect(estadoDeLaBaja({ ...base, assignmentStatus: "CANCELADA" }).puede).toBe(false);
  });

  it("no se puede dar de baja de una cobertura que ya no está en pie", () => {
    const estado = estadoDeLaBaja({
      ...base,
      assignmentStatus: "CONFIRMADA",
      coverageStatus: "CANCELADA",
    });
    expect(estado.puede).toBe(false);
  });

  it("una vez que la actividad empezó ya no se avisa por acá", () => {
    const estado = estadoDeLaBaja({
      ...base,
      assignmentStatus: "CONFIRMADA",
      ahora: instante("2026-12-20T19:00:00Z"),
    });
    expect(estado.puede).toBe(false);
    if (!estado.puede) expect(estado.motivo).toContain("empezó");
  });
});

describe("textosDeLaBaja", () => {
  const conTiempo = textosDeLaBaja(false);
  const sobreLaHora = textosDeLaBaja(true);

  it("los dos juegos dicen cosas distintas", () => {
    expect(sobreLaHora.explicacion).not.toBe(conTiempo.explicacion);
  });

  it("el de sobre la hora pide el favor del grupo, no una explicación", () => {
    expect(sobreLaHora.explicacion).toContain("grupo");
  });

  it("el campo es opcional en los dos casos", () => {
    for (const textos of [conTiempo, sobreLaHora]) {
      expect(textos.ayudaDelCampo).toContain("opcional");
    }
  });

  /**
   * Esta prueba es la regla de tono del módulo, escrita.
   *
   * Es trabajo voluntario: nadie se comprometió a nada, nadie incumple, nadie tiene que dar
   * explicaciones. La primera versión de estos textos decía «alguien del otro lado cuenta con
   * vos» y «el evento se queda sin nadie», y es exactamente lo que no va. Si alguien agrega
   * una frase así más adelante, esta prueba se pone roja antes de llegar a producción.
   */
  it("ningún texto culpa, obliga ni reclama", () => {
    const prohibidas = [
      "tenés que",
      "debés",
      "obligatori",
      "comprometi",
      "incumpl",
      "cuentan con vos",
      "sin nadie",
      "responsabilidad",
      // «faltaste» y «falta de compromiso», no «no hace falta que des explicaciones», que es
      // exactamente el tono que se busca.
      "faltaste",
      "falta de",
    ];
    for (const textos of [conTiempo, sobreLaHora]) {
      for (const texto of Object.values(textos)) {
        for (const palabra of prohibidas) {
          expect(texto.toLowerCase()).not.toContain(palabra);
        }
      }
    }
  });

  it("agradece en la confirmación, que es lo último que lee quien avisó", () => {
    for (const textos of [conTiempo, sobreLaHora]) {
      expect(textos.confirmacion.toLowerCase()).toContain("gracias");
    }
  });
});

describe("anticipacionEnPalabras", () => {
  it("redondea los días para abajo: nunca promete más margen del que hay", () => {
    // 95 horas son casi cuatro días, pero quien lee esto va a salir a buscar reemplazo. Decirle
    // «4 días» cuando le quedan 3 días y 23 horas lo hace planificar con un día que no tiene.
    expect(anticipacionEnPalabras(95)).toBe("3 días");
    expect(anticipacionEnPalabras(96)).toBe("4 días");
    expect(anticipacionEnPalabras(36)).toBe("1 día");
  });

  it("debajo de un día habla en horas", () => {
    expect(anticipacionEnPalabras(14)).toBe("14 horas");
    expect(anticipacionEnPalabras(1.4)).toBe("1 hora");
  });

  it("sobre la hora misma no inventa un número", () => {
    expect(anticipacionEnPalabras(0.5)).toBe("menos de una hora");
  });
});
