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

  it("el teléfono de quien recibe se ofrece arriba de todo, antes que cualquier dato", () => {
    // El día del evento ese número es lo único que se busca, muchas veces apurado en la puerta
    // de un lugar. Vive en el encabezado como botón de llamar, así que no hay que bajar nada:
    // antes había que atravesar la decisión del pedido —que ese día ya no le importa a nadie—
    // para llegar a él.
    // `<EncabezadoFicha` y `<LugarConfirmado` con el signo: sin él se encuentra primero la
    // línea del `import`, que está arriba de todo y no dice nada sobre el orden de la pantalla.
    const encabezado = FICHA.indexOf("<EncabezadoFicha");
    const primerOnSitePhone = FICHA.indexOf("solicitud.onSitePhone");
    const donde = FICHA.indexOf("<LugarConfirmado");
    expect(encabezado).toBeGreaterThan(-1);
    expect(donde).toBeGreaterThan(-1);
    expect(primerOnSitePhone).toBeGreaterThan(encabezado);
    expect(primerOnSitePhone).toBeLessThan(donde);
  });

  it("los dos campos que el fotógrafo usa el día del evento siguen pegados al lugar", () => {
    // Que el teléfono esté arriba no lo saca de su sección: «a dónde voy» y «con quién me
    // encuentro» son una sola pregunta, y quien lee la ficha entera los espera juntos. Se mide
    // con `lastIndexOf` porque la primera aparición del teléfono es la del encabezado, que es
    // la que comprueba la prueba de arriba.
    const donde = FICHA.indexOf("<LugarConfirmado");
    const contacto = FICHA.indexOf("solicitud.onSiteContactName");
    const telefonoEnLaSeccion = FICHA.lastIndexOf("solicitud.onSitePhone");
    expect(donde).toBeGreaterThan(-1);
    expect(contacto).toBeGreaterThan(donde);
    expect(telefonoEnLaSeccion).toBeGreaterThan(contacto);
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
