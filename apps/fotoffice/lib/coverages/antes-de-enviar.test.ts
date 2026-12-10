import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  avisoDeProblemas,
  correoParece,
  problemasAntesDeEnviar,
  type PermisoDelFormulario,
} from "./antes-de-enviar";
import { DEFAULT_REQUEST_FORM_CONFIG, type RequestFormFieldConfig } from "./request-fields";

/**
 * Que un envío que no sale diga qué falta y lleve ahí.
 *
 * El botón «Enviar el pedido» no avisaba nada cuando faltaba un campo obligatorio: el navegador
 * se quedaba con el envío y en el teléfono eso es un botón roto. Acá se prueba la regla que lo
 * reemplaza, con la misma configuración de campos que dibuja el formulario.
 */

const PERMISOS: readonly PermisoDelFormulario[] = [
  { kind: "AUTORIZA_COBERTURA", label: "Autorizan la cobertura", required: true },
  { kind: "TERMINOS", label: "Aceptan los términos", required: true },
  { kind: "USO_INSTITUCIONAL", label: "Podemos mostrar las fotos", required: false },
];

/** Un formulario que sale, para que cada caso rompa una sola cosa. */
function base(extra: Record<string, string> = {}): Record<string, string> {
  return {
    orgName: "Asociación Manos Abiertas",
    contactName: "María Pérez",
    contactEmail: "contacto@manosabiertas.org",
    eventTitle: "Jornada solidaria para familias",
    startsAt: "2026-09-26T14:00",
    endsAt: "2026-09-26T18:30",
    consent_AUTORIZA_COBERTURA: "on",
    consent_TERMINOS: "on",
    ...extra,
  };
}

function problemas(
  form: Record<string, string>,
  campos: RequestFormFieldConfig = DEFAULT_REQUEST_FORM_CONFIG,
) {
  return problemasAntesDeEnviar({ valores: form, campos, consents: PERMISOS });
}

describe("un formulario que está listo no frena nada", () => {
  it("sin problemas no hay aviso", () => {
    expect(problemas(base())).toEqual([]);
    expect(avisoDeProblemas([])).toBe(null);
  });

  it("un campo opcional vacío no frena el envío: para eso es opcional", () => {
    expect(problemas(base({ city: "", notes: "" }))).toEqual([]);
  });

  it("un campo obligatorio que la institución esconde no se pide", () => {
    // "Oculto gana" es la regla del catálogo. Si acá se pidiera igual, el formulario frenaría
    // por un campo que nadie dibujó: el callejón perfecto, uno del que no se puede salir.
    expect(problemas(base({ contactName: "" }), { hidden: ["contactName"], required: ["contactName"] })).toEqual(
      [],
    );
  });
});

describe("lo que falta se nombra con la etiqueta que la persona vio", () => {
  it("un campo obligatorio vacío se nombra y se puede enfocar", () => {
    expect(problemas(base({ contactName: "" }))).toEqual([
      { name: "contactName", label: "Nombre del contacto", clase: "CAMPO", problema: "FALTA" },
    ]);
  });

  it("el aviso dice qué falta y que el foco se mueve", () => {
    const aviso = avisoDeProblemas(problemas(base({ contactName: "" })));
    expect(aviso).toBe("Falta completar «Nombre del contacto». Te llevamos ahí.");
  });

  it("el primero de la lista es el de más arriba de la pantalla", () => {
    // Es a donde se lleva el foco: mandar a la persona al último campo cuando le faltan tres
    // sería hacerla subir de nuevo.
    const faltan = problemas(base({ orgName: "", contactName: "", eventTitle: "" }));
    expect(faltan.map((p) => p.name)).toEqual(["orgName", "contactName", "eventTitle"]);
  });

  it("los permisos van al final, porque al final están en la pantalla", () => {
    const faltan = problemas(base({ orgName: "", consent_TERMINOS: "" }));
    expect(faltan.map((p) => p.name)).toEqual(["orgName", "consent_TERMINOS"]);
    expect(faltan.at(-1)).toEqual({
      name: "consent_TERMINOS",
      label: "Aceptan los términos",
      clase: "PERMISO",
      problema: "FALTA",
    });
  });

  it("un permiso se marca, no se completa: el aviso lo dice distinto", () => {
    const aviso = avisoDeProblemas(problemas(base({ consent_TERMINOS: "" })));
    expect(aviso).toBe("Falta marcar el permiso «Aceptan los términos». Te llevamos ahí.");
  });

  it("un permiso que no es obligatorio no frena nada", () => {
    expect(problemas(base())).toEqual([]);
    expect(problemas(base({ consent_USO_INSTITUCIONAL: "" }))).toEqual([]);
  });

  it("con varias cosas, se nombran las tres primeras y se resume el resto", () => {
    // Una lista de diez campos no se lee: se saltea, y volvemos al "revisá el formulario".
    const faltan = problemas({ consent_AUTORIZA_COBERTURA: "on", consent_TERMINOS: "on" });
    expect(faltan).toHaveLength(6); // los cinco fijos y el nombre del contacto
    expect(avisoDeProblemas(faltan)).toBe(
      "Todavía hay 6 cosas para completar o revisar: «Nombre de la organización», " +
        "«Nombre del contacto», «Correo electrónico» y 3 cosas más. Te llevamos a la primera.",
    );
  });

  it("con dos, se nombran las dos", () => {
    const aviso = avisoDeProblemas(problemas(base({ orgName: "", consent_TERMINOS: "" })));
    expect(aviso).toBe(
      "Todavía hay 2 cosas para completar o revisar: «Nombre de la organización» y " +
        "el permiso «Aceptan los términos». Te llevamos a la primera.",
    );
  });
});

describe("lo que está escrito pero no se puede usar", () => {
  it("un correo que no es un correo se señala antes de gastar el viaje", () => {
    // El servidor lo rechaza igual, pero el viaje perdido se cobra caro: React rehace el
    // formulario al terminar la acción y la ONG pierde los veintiséis campos.
    const faltan = problemas(base({ contactEmail: "no-es-un-mail" }));
    expect(faltan).toEqual([
      { name: "contactEmail", label: "Correo electrónico", clase: "CAMPO", problema: "NO_SIRVE" },
    ]);
    expect(avisoDeProblemas(faltan)).toBe(
      "Revisá «Correo electrónico»: así como está no nos sirve. Te llevamos ahí.",
    );
  });

  it("un campo vacío falta, no «no sirve»: es un aviso por cosa", () => {
    expect(problemas(base({ contactEmail: "" }))[0]?.problema).toBe("FALTA");
  });

  it("la misma regla de correo que usa el servidor", () => {
    expect(correoParece("contacto@manosabiertas.org")).toBe(true);
    expect(correoParece("  Contacto@Manos.ORG ")).toBe(true);
    expect(correoParece("a@b")).toBe(false);
    expect(correoParece("no-es-un-mail")).toBe(false);
  });

  it("una actividad que termina antes de empezar se señala en la fecha que se corrige", () => {
    const faltan = problemas(base({ startsAt: "2026-09-26T18:00", endsAt: "2026-09-26T14:00" }));
    expect(faltan).toEqual([
      {
        name: "endsAt",
        label: "Fecha y horario exacto de finalización",
        clase: "CAMPO",
        problema: "NO_SIRVE",
      },
    ]);
  });

  it("empezar y terminar a la misma hora tampoco es una actividad", () => {
    const faltan = problemas(base({ startsAt: "2026-09-26T18:00", endsAt: "2026-09-26T18:00" }));
    expect(faltan.map((p) => p.name)).toEqual(["endsAt"]);
  });

  it("con una sola fecha escrita, el problema es que falta la otra", () => {
    expect(problemas(base({ endsAt: "" })).map((p) => p.problema)).toEqual(["FALTA"]);
  });
});

describe("la aclaración de una respuesta", () => {
  it("«con restricciones» sin las restricciones no sale, aunque la pregunta sea opcional", () => {
    // Contestar era opcional; esa respuesta en particular no significa nada sin su aclaración, y
    // además otorga el permiso de difusión.
    const faltan = problemas(base({ showcaseScope: "CON_RESTRICCIONES" }));
    expect(faltan).toEqual([
      {
        name: "showcaseScope__otro",
        label: "Cuáles son las restricciones",
        clase: "CAMPO",
        problema: "FALTA",
      },
    ]);
    expect(avisoDeProblemas(faltan)).toBe(
      "Falta completar «Cuáles son las restricciones». Te llevamos ahí.",
    );
  });

  it("con las restricciones escritas, sale", () => {
    expect(
      problemas(
        base({ showcaseScope: "CON_RESTRICCIONES", showcaseScope__otro: "nada del salón" }),
      ),
    ).toEqual([]);
  });

  it("«Otros» sin explicar sale: es una respuesta en sí misma", () => {
    expect(problemas(base({ venueKind: "OTROS" }))).toEqual([]);
  });

  it("una respuesta sin aclaración obligatoria no pide nada", () => {
    expect(problemas(base({ showcaseScope: "NADA" }))).toEqual([]);
    expect(problemas(base({ showcaseScope: "TODO" }))).toEqual([]);
  });

  it("sin contestar la pregunta no se pide ninguna aclaración", () => {
    expect(problemas(base({ showcaseScope: "" }))).toEqual([]);
  });

  it("un campo de elección oculto no pide su aclaración", () => {
    expect(
      problemas(base({ showcaseScope: "CON_RESTRICCIONES" }), {
        hidden: ["showcaseScope"],
        required: [],
      }),
    ).toEqual([]);
  });
});

/**
 * Las dos mitades del arreglo tienen que estar las dos.
 *
 * No se puede verificar renderizando —no hay DOM en estos tests— y es exactamente el descuido
 * que dejó el botón mudo en producción: la regla puede estar perfecta y no correr nunca. Se
 * verifica sobre el código, igual que ya hacen `aislamiento.test.ts` y
 * `botones-con-variante.test.ts`.
 *
 * El test de callejones (`criterios-callejones.test.ts`) no podía agarrar esto: mira las
 * transiciones de estado de un pedido ya guardado contra lo que ofrece el panel de la
 * coordinación. El callejón de acá es de quien todavía no pudo mandar el pedido, y pasa en una
 * pantalla que ese test no abre.
 */
describe("el formulario público realmente usa la regla", () => {
  const FUENTE = readFileSync(
    join(
      dirname(fileURLToPath(import.meta.url)),
      "..",
      "..",
      "app",
      "w",
      "[workspaceSlug]",
      "coberturas",
      "solicitar",
      "request-form.tsx",
    ),
    "utf8",
  );

  it("apaga la validación del navegador, que era la que se comía el envío", () => {
    // Con los globos nativos encendidos, un campo obligatorio vacío hace que el navegador no
    // dispare `submit`: el `onSubmit` no corre, y en iOS tampoco aparece ningún globo.
    expect(FUENTE).toMatch(/noValidate/);
  });

  it("revisa antes de enviar y frena el envío cuando falta algo", () => {
    expect(FUENTE).toContain("problemasAntesDeEnviar");
    expect(FUENTE).toContain("avisoDeProblemas");
    expect(FUENTE).toContain("preventDefault");
  });

  it("lleva el foco al primero que falta", () => {
    // Decir qué falta y no llevar ahí es el mismo callejón un poco más amable.
    expect(FUENTE).toMatch(/\.focus\(/);
  });
});
