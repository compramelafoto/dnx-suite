import { describe, expect, it } from "vitest";
import { CONSENT_KINDS } from "./consents";
import { loEscrito } from "./lo-escrito";
import {
  consentInputName,
  REQUEST_FIELDS,
  requestFieldOtherInputName,
} from "./request-fields";

/**
 * Lo que vuelve al formulario cuando el servidor rechaza el envío.
 *
 * El caso que importa es el más caro de todos: la ONG completó veintiséis campos, el servidor
 * no pudo tomar el pedido —convocatoria cerrada, cupo lleno, pedido repetido— y React vacía el
 * formulario al terminar la acción. Lo que esta función devuelve es lo que la pantalla vuelve a
 * poner como valor por defecto, que es lo que el reset restaura.
 */
describe("loEscrito", () => {
  it("vuelve lo que la persona escribió, tal como lo escribió", () => {
    const vuelve = loEscrito(
      {
        orgName: "Manos a la Obra",
        contactEmail: "contacto@manos.org",
        eventTitle: "Entrega de mochilas",
        notes: "Primer renglón\nSegundo renglón  ",
      },
      CONSENT_KINDS,
    );

    expect(vuelve.orgName).toBe("Manos a la Obra");
    expect(vuelve.contactEmail).toBe("contacto@manos.org");
    expect(vuelve.eventTitle).toBe("Entrega de mochilas");
    // Sin recortar: los renglones y los espacios del final son de quien los escribió.
    expect(vuelve.notes).toBe("Primer renglón\nSegundo renglón  ");
  });

  it("vuelve la elección con su aclaración, los permisos marcados y el punto del mapa", () => {
    const vuelve = loEscrito(
      {
        showcaseScope: "CON_RESTRICCIONES",
        [requestFieldOtherInputName("showcaseScope")]: "no al salón",
        [consentInputName("AUTORIZA_COBERTURA")]: "on",
        [consentInputName("TERMINOS")]: "on",
        addressLine: "Mitre 1234",
        latitude: "-31.4201",
        longitude: "-64.1888",
      },
      CONSENT_KINDS,
    );

    expect(vuelve.showcaseScope).toBe("CON_RESTRICCIONES");
    expect(vuelve[requestFieldOtherInputName("showcaseScope")]).toBe("no al salón");
    expect(vuelve[consentInputName("AUTORIZA_COBERTURA")]).toBe("on");
    expect(vuelve[consentInputName("TERMINOS")]).toBe("on");
    expect(vuelve.addressLine).toBe("Mitre 1234");
    // El punto marcado en el mapa es trabajo de la persona igual que la dirección escrita.
    expect(vuelve.latitude).toBe("-31.4201");
    expect(vuelve.longitude).toBe("-64.1888");
  });

  it("no vuelve nada que el formulario no dibuje", () => {
    // En el `FormData` viajan los campos escondidos que Next pone para que el envío funcione
    // sin JavaScript, y cualquier cosa que alguien agregue a mano a un POST. Nada de eso tiene
    // dónde volver a dibujarse.
    const vuelve = loEscrito(
      {
        orgName: "Manos a la Obra",
        $ACTION_ID_a1b2c3: "",
        $ACTION_REF_1: "algo",
        inventado: "x",
        // Con corchetes y no como `__proto__: "x"`: escrito así es una clave propia de verdad,
        // que es como llegaría en un POST armado a mano.
        ["__proto__"]: "x",
        ["constructor"]: "x",
        "consent_LO QUE SEA": "on",
      },
      CONSENT_KINDS,
    );

    expect(Object.keys(vuelve)).toEqual(["orgName"]);
    // La lista cerrada es lo que hace imposible que una clave del prototipo llegue a la vuelta.
    expect(Object.hasOwn(vuelve, "__proto__")).toBe(false);
    expect(Object.hasOwn(vuelve, "constructor")).toBe(false);
  });

  it("un campo vacío no vuelve: no hay nada que restaurar", () => {
    const vuelve = loEscrito({ orgName: "Manos a la Obra", orgTaxId: "" }, CONSENT_KINDS);

    expect(vuelve).toEqual({ orgName: "Manos a la Obra" });
  });

  it("un formulario completo vuelve completo", () => {
    // La prueba que le importa a la ONG: lo que mandó es lo que recibe de vuelta, campo por
    // campo. Se arma desde el catálogo, así que el día que se agregue una pregunta nueva este
    // test la cubre sin tocarlo.
    const mandado: Record<string, string> = {};
    for (const campo of REQUEST_FIELDS) {
      mandado[campo.key] = `valor de ${campo.key}`;
      if (campo.input === "choice") {
        mandado[requestFieldOtherInputName(campo.key)] = `aclaración de ${campo.key}`;
      }
    }
    for (const permiso of CONSENT_KINDS) mandado[consentInputName(permiso)] = "on";
    mandado.latitude = "-31.4201";
    mandado.longitude = "-64.1888";

    const vuelve = loEscrito(mandado, CONSENT_KINDS);

    expect(vuelve).toEqual(mandado);
    expect(Object.keys(vuelve).length).toBeGreaterThan(26);
  });
});
