import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  buildAlbumNotDeletedEmail,
  buildAssignmentConfirmedEmail,
  buildAssignmentInvitedEmail,
  buildAssignmentReminderEmail,
  buildAssignmentWithdrawnEmail,
  buildCallPublishedEmail,
  buildInfoRequestedEmail,
  buildRequestApprovedEmail,
  buildRequestReceivedEmail,
  buildRequestRejectedEmail,
  buildTeamCompleteEmail,
  contactGreetingName,
  destinatariosDeColaboradores,
  destinatariosDeCoordinacion,
  type RolDeConvocatoria,
} from "./emails";
import { fechaHoraArgentina, horaArgentina } from "./format";

const contexto = { organizationName: "FOTOPOSITIVA", signature: null };
const base = {
  context: contexto,
  publicCode: "SC-2026-0042",
  eventTitle: "Jornada solidaria para familias",
  contactName: "María",
  trackingUrl: "https://fotoffice.com/sc/UN-TOKEN-LARGO",
};

/**
 * Los correos del circuito.
 *
 * Armado puro: devuelve asunto, HTML y texto, y no envía nada. Así se puede probar lo que
 * importa —que el enlace esté, que el motivo del rechazo se comunique, que no se filtre nada
 * interno— sin un proveedor de correo de por medio.
 */
describe("buildRequestReceivedEmail", () => {
  it("lleva el código en el asunto: es lo que la persona va a buscar después", () => {
    const m = buildRequestReceivedEmail(base);
    expect(m.subject).toContain("SC-2026-0042");
  });

  it("incluye el enlace de seguimiento", () => {
    const m = buildRequestReceivedEmail(base);
    expect(m.html).toContain(base.trackingUrl);
    expect(m.text).toContain(base.trackingUrl);
  });

  it("no promete que la cobertura se va a hacer", () => {
    // Una solicitud es un pedido, no un alta. Prometer acá deja a la coordinación pagando un
    // compromiso que nunca tomó.
    const m = buildRequestReceivedEmail(base);
    expect(m.text.toLowerCase()).not.toContain("confirmada");
    expect(m.text.toLowerCase()).toContain("vamos a revisar");
  });

  it("sin URL de seguimiento, no muestra un botón que no lleva a ningún lado", () => {
    // Pasa cuando no se pudo rotar el enlace por falta de `appUrl` (ver `debeRotarEnlace`).
    // Un botón sin destino, y la línea de "copiá y pegá esta dirección" sin dirección debajo,
    // son peor que no mostrar nada.
    const m = buildRequestReceivedEmail({ ...base, trackingUrl: "" });
    expect(m.html).not.toContain("Ver cómo va tu pedido");
    expect(m.html).not.toContain("copiá y pegá");
    expect(m.text).not.toContain("Ver cómo va tu pedido");
  });

  it("una URL con sólo espacios se trata igual que vacía", () => {
    const m = buildRequestReceivedEmail({ ...base, trackingUrl: "   " });
    expect(m.html).not.toContain("Ver cómo va tu pedido");
    expect(m.html).not.toContain("copiá y pegá");
    expect(m.text).not.toContain("Ver cómo va tu pedido");
  });

  it("con una URL real, el botón y la frase de copiar sí aparecen", () => {
    const m = buildRequestReceivedEmail(base);
    expect(m.html).toContain("Ver cómo va tu pedido");
    expect(m.html).toContain("copiá y pegá");
    expect(m.text).toContain("Ver cómo va tu pedido");
    expect(m.text).toContain(base.trackingUrl);
  });

  it("el saludo nunca repite la palabra «Hola»", () => {
    // `compose` siempre antepone "Hola" al nombre que le llega (ver más arriba, `saludo`). Si
    // `contactGreetingName` volviera a usar "Hola" como valor por omisión en vez de "Equipo"
    // (por ejemplo, para una solicitud sin nombre de contacto ni razón social), el correo
    // saldría literalmente "Hola Hola,". Se prueba con el resultado real de esa función, no con
    // un literal escrito a mano, para que este caso se rompa si alguien vuelve a tocarla.
    const nombre = contactGreetingName({ firstName: null, lastName: null, businessName: null });
    const m = buildRequestReceivedEmail({ ...base, contactName: nombre });
    expect(m.text).not.toContain("Hola Hola");
    expect(m.html).not.toContain("Hola Hola");
    expect(m.text).toContain("Hola Equipo,");
  });
});

describe("contactGreetingName", () => {
  it("con nombre y apellido, saluda a la persona", () => {
    expect(
      contactGreetingName({ firstName: "María", lastName: "Pérez", businessName: "FOTOPOSITIVA" }),
    ).toBe("María Pérez");
  });

  it("sin nombre pero con razón social, cae a la razón social", () => {
    expect(
      contactGreetingName({ firstName: null, lastName: null, businessName: "FOTOPOSITIVA" }),
    ).toBe("FOTOPOSITIVA");
  });

  it("sin nombre ni razón social, cae a «Equipo» y nunca a «Hola»", () => {
    const nombre = contactGreetingName({ firstName: null, lastName: null, businessName: null });
    expect(nombre).toBe("Equipo");
    expect(nombre).not.toBe("Hola");
  });
});

describe("buildInfoRequestedEmail", () => {
  it("dice qué falta, con las palabras de quien lo pidió", () => {
    const m = buildInfoRequestedEmail({
      ...base,
      infoRequested: "¿Cuántas personas esperan y hay luz artificial en el salón?",
    });
    expect(m.text).toContain("¿Cuántas personas esperan");
    expect(m.html).toContain(base.trackingUrl);
  });
});

describe("buildRequestApprovedEmail", () => {
  it("avisa que se aprobó y que todavía falta armar el equipo", () => {
    const m = buildRequestApprovedEmail(base);
    expect(m.subject).toContain("SC-2026-0042");
    expect(m.text.toLowerCase()).toContain("equipo");
  });

  it("no promete un equipo asegurado: quien fotografía es gente voluntaria", () => {
    // El texto anterior decía "ahora empezamos a armar el equipo" y la organización lo leía como
    // "el fotógrafo está". Si no se anota nadie, la institución queda pagando una promesa que
    // nunca pudo hacer.
    const t = buildRequestApprovedEmail(base).text.toLowerCase();
    expect(t).toContain("todavía no te lo podemos asegurar");
    expect(t).toContain("voluntarios");
    expect(t).not.toMatch(/ya tenemos el equipo/);
    expect(t).not.toMatch(/garantiz/);
    expect(t).not.toMatch(/est[áa] confirmad/);
  });

  it("dice que el paso que sigue es convocar, no que el equipo ya se esté armando", () => {
    const m = buildRequestApprovedEmail(base);
    expect(m.text).toMatch(/convocar a nuestros fotógrafos/);
  });

  it("no promete avisar quiénes van: los nombres del equipo no viajan por correo", () => {
    // `buildTeamCompleteEmail` no manda los nombres a propósito. Anunciarlos acá era prometer un
    // correo que el circuito no manda.
    const m = buildRequestApprovedEmail(base);
    expect(m.text).not.toMatch(/quién va a estar/);
  });

  it("se compromete con el esfuerzo: no suena a que no les importa", () => {
    // Honesto no es desganado. Una organización que pidió ayuda tiene que leer que vamos a
    // intentarlo, no un descargo.
    const t = buildRequestApprovedEmail(base).text.toLowerCase();
    expect(t).toContain("buenas noticias");
    expect(t).toContain("vamos a poner todo");
  });
});

describe("buildRequestRejectedEmail", () => {
  it("comunica el motivo tal como se escribió", () => {
    const m = buildRequestRejectedEmail({
      ...base,
      reason: "La fecha ya pasó cuando recibimos el pedido.",
    });
    expect(m.text).toContain("La fecha ya pasó cuando recibimos el pedido.");
  });

  it("no manda el enlace de seguimiento en un rechazo", () => {
    // El circuito terminó. Un enlace que lleva a una pantalla sin nada que hacer solo invita a
    // volver a mirar un "no".
    const m = buildRequestRejectedEmail({ ...base, reason: "No corresponde." });
    expect(m.html).not.toContain(base.trackingUrl);
  });
});

/* ------------------------------------------------------------------------------------------
 * Los cuatro correos de armar el equipo (etapa 1b).
 * ---------------------------------------------------------------------------------------- */

const baseEquipo = {
  context: contexto,
  coverageTitle: "Jornada solidaria para familias",
  fechaLabel: "26.09.2026, 09:30",
  city: "Rosario",
};

describe("destinatariosDeColaboradores", () => {
  it("devuelve una dirección por persona, nunca una sola cadena con todas", () => {
    // El aviso sale a cada uno por separado. Una cadena con comas terminaría metiendo a todo el
    // mundo en el mismo correo, que es justo lo que no queremos.
    const r = destinatariosDeColaboradores([{ email: "ana@x.com" }, { email: "juan@y.com" }]);
    expect(r).toEqual(["ana@x.com", "juan@y.com"]);
    for (const email of r) expect(email).not.toMatch(/[,;]/);
  });

  it("descarta a quien no tiene correo cargado", () => {
    expect(destinatariosDeColaboradores([{ email: null }, { email: "  " }, { email: "ana@x.com" }])).toEqual(
      ["ana@x.com"],
    );
  });

  it("una fila con dos direcciones escritas a mano se descarta entera", () => {
    // `Member.email` es texto libre: si alguien escribió "ana@x.com, juan@y.com" en el campo,
    // mandarle a esa cadena le mostraría a cada uno la dirección del otro.
    expect(
      destinatariosDeColaboradores([{ email: "ana@x.com, juan@y.com" }, { email: "ana@x.com" }]),
    ).toEqual(["ana@x.com"]);
  });

  it("no le manda dos veces a la misma persona aunque cambie la mayúscula", () => {
    expect(
      destinatariosDeColaboradores([{ email: "Ana@X.com" }, { email: "ana@x.com" }]),
    ).toEqual(["Ana@X.com"]);
  });

  it("sin colaboradores, no hay a quién avisarle", () => {
    expect(destinatariosDeColaboradores([])).toEqual([]);
  });
});

describe("destinatariosDeCoordinacion", () => {
  it("usa los correos configurados del módulo", () => {
    expect(
      destinatariosDeCoordinacion({
        notifyEmails: ["coordina@x.com", "secretaria@x.com"],
        contactEmail: "info@x.com",
      }),
    ).toEqual(["coordina@x.com", "secretaria@x.com"]);
  });

  it("sin ninguno configurado, cae al correo de contacto de la institución", () => {
    expect(destinatariosDeCoordinacion({ notifyEmails: [], contactEmail: "info@x.com" })).toEqual([
      "info@x.com",
    ]);
  });

  it("sin nada configurado, devuelve vacío en vez de inventar un destinatario", () => {
    // Quien llama registra ese caso: un aviso que nadie mira es peor que uno que falló, porque
    // nadie lo va a reclamar.
    expect(destinatariosDeCoordinacion({ notifyEmails: [], contactEmail: null })).toEqual([]);
  });

  it("una línea con basura no se manda", () => {
    expect(
      destinatariosDeCoordinacion({ notifyEmails: ["sin arroba"], contactEmail: "info@x.com" }),
    ).toEqual(["info@x.com"]);
  });
});

/**
 * El correo de la convocatoria.
 *
 * Es el que decide si una cobertura tiene fotógrafos o no: la persona lo abre en el teléfono y en
 * segundos resuelve si puede ir. Por eso lleva la hora de fin, la dirección completa, el horario
 * principal, de qué se trata y qué roles hacen falta con sus requisitos.
 *
 * **Las horas y las fechas se comparan con los mismos helpers que las escriben**
 * (`fechaHoraArgentina`, `horaArgentina`) y no contra cadenas copiadas a mano: así estos casos
 * siguen valiendo cuando se corrija el formateo de la zona horaria, que es de `format.ts` y no de
 * este armado.
 */
describe("buildCallPublishedEmail", () => {
  /*
    Las fechas se escriben con `Z` y no con `-03:00` porque así es como llegan desde la base:
    `Coverage.startsAt` es `timestamp without time zone` y lleva la hora de reloj argentina en
    los campos UTC del `Date` (ver `./hora-local.ts`). Con `-03:00` estos literales decían una
    hora y representaban otra: `14:30:00-03:00` es el instante de las 17:30 Z, o sea una
    convocatoria de las 17:30. Para los casos que comparan con los helpers da lo mismo, pero
    para el que cruza de día —acá abajo— no: define si el correo repite la fecha de fin.
  */
  const inicio = new Date("2026-09-26T14:30:00Z");
  const fin = new Date("2026-09-26T18:30:00Z");
  const cierre = new Date("2026-09-20T20:00:00Z");

  const base = {
    context: contexto,
    greetingName: "Ana" as string | null,
    callTitle: "Fotógrafos para la jornada",
    coverageTitle: "Jornada solidaria para familias",
    callUrl: "https://fotoffice.com/portal/coberturas/call-1",
    startsAt: inicio,
    endsAt: fin,
    addressLine: "Ricchieri 426" as string | null,
    city: "Rosario" as string | null,
    publicSummary: "Van a ser unas cuatro horas, a la tarde." as string | null,
    eventDescription: "Entregamos viandas a cien familias del barrio." as string | null,
    keyMoments: "Lo más importante es de 18 a 20" as string | null,
    applicationsCloseAt: cierre as Date | null,
    roles: [
      {
        name: "Fotógrafo principal",
        lugaresLibres: 1,
        horario: null,
        equipmentRequired: "Flash o un objetivo luminoso",
        requirements: null,
        minExperience: null,
      },
      {
        name: "Segundo fotógrafo",
        lugaresLibres: 2,
        horario: null,
        equipmentRequired: null,
        requirements: "Traer tarjetas de sobra",
        minExperience: "Intermedia",
      },
    ] as RolDeConvocatoria[],
  };

  /** Una convocatoria con todos los campos opcionales vacíos: el caso más común, no el raro. */
  const pelada = {
    ...base,
    addressLine: null,
    city: null,
    publicSummary: null,
    eventDescription: null,
    keyMoments: null,
    applicationsCloseAt: null,
    roles: [],
  };

  it("dice de qué actividad se trata y cuándo es", () => {
    const m = buildCallPublishedEmail(base);
    expect(m.text).toContain("Jornada solidaria para familias");
    expect(m.text).toContain(fechaHoraArgentina(inicio));
  });

  it("dice hasta qué hora hay que estar, no sólo a qué hora empieza", () => {
    // Sin la hora de fin nadie puede saber si le da el día.
    const m = buildCallPublishedEmail(base);
    expect(m.text).toContain(`${fechaHoraArgentina(inicio)} hasta las ${horaArgentina(fin)} hs`);
  });

  it("si la actividad termina otro día, repite la fecha de fin", () => {
    // "de 22:00 hasta las 02:00" parece un viaje al pasado.
    const finAlOtroDia = new Date("2026-09-27T02:00:00Z");
    const m = buildCallPublishedEmail({
      ...base,
      startsAt: new Date("2026-09-26T22:00:00Z"),
      endsAt: finAlOtroDia,
    });
    expect(m.text).toContain(`hasta el ${fechaHoraArgentina(finAlOtroDia)}`);
  });

  it("lleva la dirección completa, no sólo la ciudad", () => {
    // Quien lee está decidiendo si le queda cerca: "Rosario" no contesta esa pregunta.
    const m = buildCallPublishedEmail(base);
    expect(m.text).toContain("Dónde: Ricchieri 426, Rosario");
  });

  it("sin dirección cargada, muestra la ciudad sola", () => {
    const m = buildCallPublishedEmail({ ...base, addressLine: null });
    expect(m.text).toContain("Dónde: Rosario");
  });

  it("lleva el horario principal cuando la organización lo escribió", () => {
    const m = buildCallPublishedEmail(base);
    expect(m.text).toContain("Horario principal: Lo más importante es de 18 a 20");
  });

  it("cuenta de qué se trata la actividad", () => {
    const m = buildCallPublishedEmail(base);
    expect(m.text).toContain("De qué se trata: Van a ser unas cuatro horas, a la tarde.");
  });

  it("el resumen de quien coordina le gana a la descripción de la organización", () => {
    // Decisión editorial pendiente de confirmar: con resumen escrito viaja el resumen, y
    // dejándolo vacío viaja lo que escribió la organización. Quien coordina elige.
    const m = buildCallPublishedEmail(base);
    expect(m.text).not.toContain("Entregamos viandas");
  });

  it("sin resumen, viaja la descripción que escribió la organización", () => {
    const m = buildCallPublishedEmail({ ...base, publicSummary: null });
    expect(m.text).toContain("De qué se trata: Entregamos viandas a cien familias del barrio.");
  });

  it("lista los roles con los lugares libres de cada uno", () => {
    // Antes decía "anotate al rol que te venga bien" sin nombrar un solo rol.
    const m = buildCallPublishedEmail(base);
    expect(m.text).toContain("Fotógrafo principal — 1 lugar libre");
    expect(m.text).toContain("Segundo fotógrafo — 2 lugares libres");
  });

  it("dice qué hace falta llevar, y los demás requisitos del rol", () => {
    const m = buildCallPublishedEmail(base);
    expect(m.text).toContain("Hace falta llevar: Flash o un objetivo luminoso");
    expect(m.text).toContain("Experiencia: Intermedia");
    expect(m.text).toContain("Además: Traer tarjetas de sobra");
  });

  it("un rol completo se muestra igual, ofreciendo el lugar de suplente", () => {
    // Esconderlo haría que una convocatoria con todo ocupado llegue sin un solo rol, como si no
    // hiciera falta nadie. Es lo mismo que ofrece la pantalla.
    const m = buildCallPublishedEmail({
      ...base,
      roles: [{ ...base.roles[0]!, lugaresLibres: 0 }],
    });
    expect(m.text).toContain("Fotógrafo principal — completo, pero podés anotarte como suplente");
  });

  it("aclara que los lugares son los de este momento", () => {
    // Entre que sale el correo y que la persona lo abre, ese número puede haber cambiado. Sin la
    // aclaración, el primero que entra y encuentra el rol ocupado deja de creerle al aviso.
    const m = buildCallPublishedEmail(base);
    expect(m.text).toContain("Los lugares libres son los de este momento");
  });

  it("dice hasta cuándo se puede anotar", () => {
    const m = buildCallPublishedEmail(base);
    expect(m.text).toContain(`Te podés anotar hasta el ${fechaHoraArgentina(cierre)}`);
  });

  it("lleva el enlace para anotarse", () => {
    const m = buildCallPublishedEmail(base);
    expect(m.html).toContain(base.callUrl);
    expect(m.text).toContain(base.callUrl);
  });

  it("invita, no reclama: no anotarse no tiene que sentirse como faltar a algo", () => {
    const m = buildCallPublishedEmail(base);
    expect(m.text.toLowerCase()).toContain("si esta vez no llegás, no pasa nada");
  });

  it("lo firma la organización, y el asunto dice cuál es", () => {
    const m = buildCallPublishedEmail(base);
    expect(m.subject).toContain("FOTOPOSITIVA");
    expect(m.text).toContain("colaborador activo de FOTOPOSITIVA");
  });

  it("el asunto no depende de los datos del día", () => {
    // El reenvío a quien no lo recibió busca en `SentEmailLog` por asunto: si cambiara con los
    // lugares libres, una segunda corrida no reconocería los envíos de la primera y les volvería
    // a escribir a todos.
    expect(buildCallPublishedEmail(base).subject).toBe(buildCallPublishedEmail(pelada).subject);
  });

  describe("los campos vacíos no dejan renglones huérfanos", () => {
    it("una convocatoria sin ninguno de los datos opcionales sale corta y entera", () => {
      const m = buildCallPublishedEmail(pelada);
      expect(m.text).toContain(`Cuándo: ${fechaHoraArgentina(inicio)}`);
      expect(m.text).toContain("Si podés dar una mano");
      expect(m.text).toContain(pelada.callUrl);
    });

    it("no aparece ninguna sección sin contenido", () => {
      const m = buildCallPublishedEmail(pelada);
      for (const seccion of [
        "Dónde:",
        "Horario principal:",
        "De qué se trata:",
        "Lo que hace falta:",
        "Te podés anotar hasta",
      ]) {
        expect(m.text).not.toContain(seccion);
        expect(m.html).not.toContain(seccion);
      }
    });

    it("no se rellena con guiones ni con renglones en blanco", () => {
      const m = buildCallPublishedEmail(pelada);
      expect(m.text).not.toContain("—");
      expect(m.text).not.toContain("null");
      expect(m.html).not.toContain("<p></p>");
    });

    it("sin roles cargados, tampoco queda la aclaración de los lugares colgada", () => {
      const m = buildCallPublishedEmail(pelada);
      expect(m.text).not.toContain("Los lugares libres");
    });

    it("un requisito en blanco no escribe su etiqueta", () => {
      // Los campos de texto libre llegan con espacios cuando alguien los "vació" sin borrarlos.
      const m = buildCallPublishedEmail({
        ...base,
        keyMoments: "   ",
        roles: [
          {
            name: "Fotógrafo principal",
            lugaresLibres: 1,
            horario: null,
            equipmentRequired: "  ",
            requirements: null,
            minExperience: "",
          },
        ],
      });
      expect(m.text).toContain("Fotógrafo principal — 1 lugar libre");
      expect(m.text).not.toContain("Hace falta llevar:");
      expect(m.text).not.toContain("Experiencia:");
      expect(m.text).not.toContain("Horario principal:");
    });

    it("un rol sin nombre no se lista", () => {
      const m = buildCallPublishedEmail({
        ...base,
        roles: [
          {
            name: "  ",
            lugaresLibres: 2,
            horario: null,
            equipmentRequired: null,
            requirements: null,
            minExperience: null,
          },
        ],
      });
      expect(m.text).not.toContain("Lo que hace falta:");
      expect(m.text).not.toContain("2 lugares libres");
    });
  });

  it("nunca manda el briefing privado, ni si quien llama se lo pasa de más", () => {
    // El tipo no tiene ese campo —por eso TypeScript no deja pasarlo—, y encima el armado lo
    // ignora: este caso cubre el día que alguien lo fuerce con un cast desde una Server Action.
    const m = buildCallPublishedEmail({
      ...base,
      privateBriefing: "Emergencias: 341-555-0000. Preguntar por Marta en la puerta.",
    } as Parameters<typeof buildCallPublishedEmail>[0]);
    expect(m.text).not.toContain("341-555-0000");
    expect(m.text).not.toContain("Preguntar por Marta");
    expect(m.html).not.toContain("341-555-0000");
  });
});

describe("buildAssignmentInvitedEmail", () => {
  const base = {
    ...baseEquipo,
    greetingName: "Ana",
    roleName: "Fotógrafa principal",
    assignmentUrl: "https://fotoffice.com/portal/coberturas/asignacion/asg-1",
    respondByLabel: null as string | null,
  };

  it("el enlace lleva directo a la pantalla donde se contesta", () => {
    // Esta persona abre el correo en el teléfono: tiene que poder responder en dos toques.
    const m = buildAssignmentInvitedEmail(base);
    expect(m.html).toContain("/portal/coberturas/asignacion/asg-1");
    expect(m.text).toContain("/portal/coberturas/asignacion/asg-1");
  });

  it("dice a qué rol la invitamos y cuándo es", () => {
    const m = buildAssignmentInvitedEmail(base);
    expect(m.text).toContain("Fotógrafa principal");
    expect(m.text).toContain("26.09.2026, 09:30");
  });

  it("habla de invitar a participar, no de asignar a alguien", () => {
    const m = buildAssignmentInvitedEmail(base);
    expect(m.subject.toLowerCase()).toContain("te invitamos a participar");
  });

  it("pide que avise también cuando no puede", () => {
    const m = buildAssignmentInvitedEmail(base);
    expect(m.text.toLowerCase()).toContain("si no podés, avisanos igual");
  });

  it("los datos del día se ven en la pantalla, no en el correo", () => {
    const m = buildAssignmentInvitedEmail(base);
    expect(m.text.toLowerCase()).toContain("detalles del día");
  });

  it("no promete datos de contacto que pueden no estar cargados", () => {
    // Esa pantalla los muestra si la coordinación cargó el briefing de la convocatoria, y en la
    // mayoría de las coberturas está vacío.
    const m = buildAssignmentInvitedEmail(base);
    expect(m.text.toLowerCase()).not.toContain("datos de contacto");
  });

  it("con plazo de respuesta, lo dice al pie", () => {
    const m = buildAssignmentInvitedEmail({ ...base, respondByLabel: "20.09.2026" });
    expect(m.text).toContain("antes del 20.09.2026");
  });
});

describe("buildAssignmentConfirmedEmail", () => {
  const base = {
    coverageTitle: "Jornada solidaria para familias",
    personName: "Ana Pérez",
    roleName: "Fotógrafa principal",
    fechaLabel: "26.09.2026, 09:30",
    equipoCompleto: false,
    panelUrl: "https://fotoffice.com/coberturas/c/cov-1",
  };

  it("le dice a la coordinación quién confirmó y para qué rol", () => {
    const m = buildAssignmentConfirmedEmail(base);
    expect(m.text).toContain("Ana Pérez");
    expect(m.text).toContain("Fotógrafa principal");
  });

  it("el nombre de quien confirmó no va en el asunto", () => {
    // `SentEmailLog` guarda el asunto y el destinatario de cada envío. Ese registro sirve para
    // saber si un aviso salió, no para dejar anotado quién participa de cada actividad.
    const m = buildAssignmentConfirmedEmail(base);
    expect(m.subject).not.toContain("Ana Pérez");
  });

  it("avisa si con esa confirmación se completó el equipo", () => {
    const m = buildAssignmentConfirmedEmail({ ...base, equipoCompleto: true });
    expect(m.text).toContain("el equipo quedó completo");
  });

  it("si todavía falta gente, lo dice", () => {
    const m = buildAssignmentConfirmedEmail(base);
    expect(m.text).toContain("faltan lugares por cubrir");
  });

  it("es un aviso interno: sin firma institucional", () => {
    const m = buildAssignmentConfirmedEmail(base);
    expect(m.html).not.toContain("fo-signature");
  });
});

describe("buildTeamCompleteEmail", () => {
  const base = {
    context: contexto,
    publicCode: "SC-2026-0042",
    eventTitle: "Jornada solidaria para familias",
    contactName: "María",
    fechaLabel: "26.09.2026, 09:30",
    city: "Rosario" as string | null,
    trackingUrl: "https://fotoffice.com/sc/UN-TOKEN-NUEVO",
  };

  it("lleva el código en el asunto: es lo que la organización va a buscar después", () => {
    const m = buildTeamCompleteEmail(base);
    expect(m.subject).toContain("SC-2026-0042");
  });

  it("dice que el equipo ya está, con las palabras de siempre", () => {
    const m = buildTeamCompleteEmail(base);
    expect(m.text.toLowerCase()).toContain("ya tenemos el equipo");
  });

  it("lleva el enlace de seguimiento rotado", () => {
    const m = buildTeamCompleteEmail(base);
    expect(m.html).toContain(base.trackingUrl);
    expect(m.text).toContain(base.trackingUrl);
  });

  it("sin enlace (no se pudo rotar), el correo sale igual y sin un botón muerto", () => {
    const m = buildTeamCompleteEmail({ ...base, trackingUrl: "" });
    expect(m.text.toLowerCase()).toContain("ya tenemos el equipo");
    expect(m.html).not.toContain("Ver cómo va tu pedido");
    expect(m.html).not.toContain("copiá y pegá");
  });

  it("sin ciudad, la frase no queda colgada", () => {
    const m = buildTeamCompleteEmail({ ...base, city: null });
    expect(m.text).toContain("Nos vemos el 26.09.2026, 09:30.");
  });

  it("no promete un aviso que el circuito no manda si algo cambia", () => {
    // No hay ningún correo para una cobertura que se reprograma o se cae (ver
    // `COVERAGE_EMAIL_KEYS`): "si algo cambia, te avisamos" era prometer un aviso que no existe.
    // El seguimiento sí muestra el estado en todo momento, y es lo que se ofrece.
    const m = buildTeamCompleteEmail(base);
    expect(m.text).not.toMatch(/te avisamos/);
    expect(m.text.toLowerCase()).toContain("escribinos desde el enlace");
  });
});

/**
 * La regla que no se ve en ningún caso de prueba porque es una AUSENCIA: el briefing privado
 * —teléfono de emergencia, contacto del día— no viaja por correo. Se ve en la pantalla de la
 * asignación, con sesión iniciada.
 *
 * Se verifica sobre el código fuente, como ya hace `aislamiento.test.ts` con el repositorio: un
 * caso de prueba normal no puede demostrar que algo no está, porque el día que alguien agregue
 * el campo al armado, el test que "no lo encuentra" seguiría pasando si nadie se lo pasa.
 */
describe("el briefing privado no viaja por correo", () => {
  it("ningún armado de email menciona privateBriefing", () => {
    const fuente = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), "emails.ts"),
      "utf8",
    )
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/(^|[^:])\/\/.*$/gm, "$1");
    expect(fuente).not.toMatch(/privateBriefing/);
  });
});

describe("buildAssignmentWithdrawnEmail", () => {
  const base = {
    coverageTitle: "Jornada solidaria para familias",
    personName: "Ana Pérez",
    roleName: "Fotógrafa principal",
    fechaLabel: "26.09.2026, 09:30",
    motivo: null,
    panelUrl: "https://fotoffice.com/coberturas/c/cov-1",
  };

  it("con tiempo cuenta que el lugar quedó libre y que la convocatoria se reabrió sola", () => {
    const email = buildAssignmentWithdrawnEmail({ ...base, horasQueFaltan: 96 });
    expect(email.subject).toContain("Se liberó un lugar");
    expect(email.text).toContain("Ana Pérez");
    expect(email.text).toContain("Fotógrafa principal");
    expect(email.text).toContain("4 días");
    expect(email.text).toContain("se reabrió");
  });

  it("sobre la hora avisa que reabrir la convocatoria no va a alcanzar", () => {
    const email = buildAssignmentWithdrawnEmail({ ...base, horasQueFaltan: 14 });
    expect(email.subject).toContain("falta poco");
    expect(email.text).toContain("14 horas");
    expect(email.text).toContain("no alcanza");
  });

  it("el motivo sale sólo si la persona escribió uno", () => {
    const sinMotivo = buildAssignmentWithdrawnEmail({ ...base, horasQueFaltan: 96 });
    expect(sinMotivo.text).not.toContain("Nos dijo");

    const conMotivo = buildAssignmentWithdrawnEmail({
      ...base,
      horasQueFaltan: 96,
      motivo: "Me cambiaron el turno en el trabajo.",
    });
    expect(conMotivo.text).toContain("Nos dijo: «Me cambiaron el turno en el trabajo.»");
  });

  /**
   * El gestor necesita saber que tiene un lugar libre y cuánto tiempo le queda. No que alguien
   * le falló: quien avisa está haciendo exactamente lo que se espera.
   */
  it("no reprocha a quien avisó", () => {
    for (const horas of [96, 14]) {
      const email = buildAssignmentWithdrawnEmail({ ...base, horasQueFaltan: horas });
      const todo = `${email.subject} ${email.text}`.toLowerCase();
      for (const palabra of ["se bajó", "abandonó", "incumpl", "a último momento", "⚠"]) {
        expect(todo).not.toContain(palabra);
      }
    }
  });
});

describe("buildAssignmentReminderEmail", () => {
  const base = {
    context: contexto,
    greetingName: "Ana",
    coverageTitle: "Jornada solidaria para familias",
    roleName: "Fotógrafa principal",
    fechaLabel: "26.09.2026, 09:30",
    city: "Rafaela",
    assignmentUrl: "https://fotoffice.com/portal/coberturas/asignacion/asg-1",
  };

  it("recuerda el día, el rol y dónde", () => {
    const email = buildAssignmentReminderEmail(base);
    expect(email.text).toContain("Hola Ana");
    expect(email.text).toContain("26.09.2026, 09:30");
    expect(email.text).toContain("Fotógrafa principal");
    expect(email.text).toContain("Rafaela");
  });

  it("dice que si todo sigue en pie no hay nada que hacer", () => {
    const email = buildAssignmentReminderEmail(base);
    expect(email.text.toLowerCase()).toContain("no tenés que hacer nada");
  });

  /**
   * El recordatorio existe para que las 72 horas sean posibles de cumplir: si no ofreciera la
   * salida en el mismo correo, sería nada más que un aviso.
   */
  it("ofrece la salida, sin reproche", () => {
    const email = buildAssignmentReminderEmail(base);
    expect(email.text.toLowerCase()).toContain("se te complicó");
    expect(email.html).toContain(base.assignmentUrl);
    for (const palabra of ["comprometi", "obligatori", "cuentan con vos", "recordá que"]) {
      expect(`${email.subject} ${email.text}`.toLowerCase()).not.toContain(palabra);
    }
  });

  it("sin ciudad cargada no deja el renglón colgado", () => {
    const email = buildAssignmentReminderEmail({ ...base, city: null });
    expect(email.text).not.toContain("Dónde:");
  });
});

describe("buildAlbumNotDeletedEmail", () => {
  const base = {
    coverageTitle: "Colecta de abrigos",
    fechaLabel: "26.09.2026, 09:30",
    cantidadDeFotos: 12,
    albumUrl: "https://fotopositiva.smugmug.com/Colecta",
    panelUrl: "https://fotoffice.com/coberturas/c/abc",
  };

  it("dice qué álbum quedó y por qué", () => {
    const email = buildAlbumNotDeletedEmail(base);
    expect(email.subject).toContain("Colecta de abrigos");
    expect(email.text).toContain("12 fotos");
    expect(email.text).toContain(base.albumUrl);
  });

  /** Borrar en SmugMug no tiene vuelta atrás: el aviso no puede sonar a trámite automático. */
  it("deja claro que hay que mirarlo antes de borrar nada", () => {
    const email = buildAlbumNotDeletedEmail(base);
    expect(email.text.toLowerCase()).toContain("no se borró");
    expect(email.text.toLowerCase()).toContain("a mano");
  });

  it("habla en singular cuando es una sola foto", () => {
    const email = buildAlbumNotDeletedEmail({ ...base, cantidadDeFotos: 1 });
    expect(email.text).toContain("1 foto");
    expect(email.text).not.toContain("1 fotos");
  });

  it("sin dirección del álbum no deja un enlace roto", () => {
    const email = buildAlbumNotDeletedEmail({ ...base, albumUrl: null });
    expect(email.text).not.toContain("fotopositiva.smugmug.com");
    expect(email.html).toContain(base.panelUrl);
  });
});
