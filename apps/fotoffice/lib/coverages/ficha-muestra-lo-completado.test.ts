import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { REQUEST_FIELDS } from "./request-fields";

/**
 * Todo lo que la organización completa se ve en la ficha.
 *
 * El formulario público pregunta 26 cosas y la ficha de la solicitud mostraba dos. Los otros
 * datos se guardaban bien y no los leía ninguna pantalla: la descripción del evento —obligatoria
 * en el formulario de la mayoría de las instituciones—, cuánta gente esperaban, cuántos
 * fotógrafos pedían, con quién y a qué teléfono ubicarse el día del evento, para cuándo
 * necesitaban las fotos, los enlaces que dejaban y los comentarios. Lo descubrió un coordinador
 * cargando un pedido de prueba en producción.
 *
 * **Por qué se verifica sobre el código.** Un campo nuevo en el catálogo aparece solo en el
 * formulario público y en la pantalla de configuración —las dos leen `REQUEST_FIELDS`— pero la
 * ficha nombra cada dato a mano, que es lo que tiene que hacer: cada uno se muestra distinto (una
 * fecha con el helper de la zona, un teléfono como enlace para llamar, los enlaces como lista).
 * Ese "a mano" es justo donde un campo se queda afuera sin que nada se ponga en rojo. Es el mismo
 * criterio de `aislamiento.test.ts` y de `botones-con-variante.test.ts`.
 *
 * Lo que se mira es que la ficha **lea** la columna (`solicitud.loQueSea`), no cómo la escribe:
 * las etiquetas se van a seguir mejorando y un test que se rompa al mejorar una frase termina
 * borrado.
 */

const FICHA = readFileSync(
  join(
    dirname(fileURLToPath(import.meta.url)),
    "..",
    "..",
    "app",
    "(shell)",
    "coberturas",
    "[id]",
    "page.tsx",
  ),
  "utf8",
);

/**
 * Los campos del catálogo que la ficha no lee de la solicitud, y por qué.
 *
 * Los tres que quedan no tienen columna propia en `CoverageRequest`: viven en el padrón de
 * clientes. Dos de ellos la ficha los muestra desde ahí; el tercero, el nombre del contacto, ni
 * eso, porque el padrón lo parte en nombre y apellido y en un cliente que ya existía puede ser
 * otra persona.
 *
 * **La lista se vacía a medida que los agujeros se cierran.** `orgKind`, `orgWebsite` y
 * `contactRole` estuvieron acá mientras el formulario los preguntaba, `parseCoverageRequest` los
 * devolvía y `submit.ts` no los escribía porque no existía la columna. Ya tienen la suya, se
 * guardan y la ficha los muestra, así que salieron: la lista deja escrito el agujero en vez de
 * taparlo, y no se queda con el agujero una vez tapado.
 */
const NO_SE_LEEN_DE_LA_SOLICITUD: Record<string, string> = {
  orgName: "se muestra desde el padrón, en «Quién lo pide» (client.businessName).",
  contactEmail: "se muestra desde el padrón, en «Quién lo pide» (client.email).",
  contactName:
    "no tiene columna propia: se parte en nombre y apellido del padrón, y en un cliente que ya existía puede ser otra persona.",
};

describe("la ficha de una solicitud", () => {
  const aMostrar = REQUEST_FIELDS.filter((campo) => !(campo.key in NO_SE_LEEN_DE_LA_SOLICITUD));

  it.each(aMostrar.map((campo) => [campo.key, campo.label] as const))(
    "muestra lo que la organización contestó en «%s»",
    (key) => {
      expect(FICHA).toContain(`solicitud.${key}`);
    },
  );

  it("los dos campos que el fotógrafo usa el día del evento están pegados al lugar", () => {
    // Si alguien los manda al final de la pantalla, el día del evento hay que bajar toda la
    // ficha —arriba está la decisión del pedido, que ese día ya no le importa a nadie— para
    // encontrar con quién ubicarse en la puerta.
    const donde = FICHA.indexOf("LugarConfirmado");
    const contacto = FICHA.indexOf("solicitud.onSiteContactName");
    const telefono = FICHA.indexOf("solicitud.onSitePhone");
    expect(donde).toBeGreaterThan(-1);
    expect(contacto).toBeGreaterThan(donde);
    expect(telefono).toBeGreaterThan(contacto);
    // Y el teléfono va como enlace para llamar, no como texto para copiar a mano.
    expect(FICHA).toContain("DatoTelefono");
  });

  it("las fechas y horas salen de los helpers de `format.ts`, nunca de un `Intl` propio", () => {
    // Hay un solo lugar donde se decide la zona horaria del módulo. Una pantalla que formatee
    // por su cuenta queda afuera de ese arreglo y muestra un día distinto al resto.
    expect(FICHA).toContain('from "@/lib/coverages/format"');
    expect(FICHA).not.toContain("Intl.DateTimeFormat");
    expect(FICHA).not.toContain("toLocaleDateString");
  });
});
