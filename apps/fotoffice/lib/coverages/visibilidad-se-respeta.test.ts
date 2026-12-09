import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * La visibilidad de una convocatoria se respeta en los cuatro lugares donde se la ve.
 *
 * `CoverageCall.visibility` existió más de un año sin que nadie la leyera: se guardaba, se
 * mostraba en la ficha, y el aviso por correo salía igual al padrón entero. La pantalla de
 * publicar, mientras tanto, prometía escribirle «a los colaboradores que la puedan ver». Nadie
 * se dio cuenta porque ningún test podía darse cuenta: la regla no existía en ningún lado, así
 * que no había nada que pudiera estar mal.
 *
 * Ahora existe —`alcance.ts`, una función pura con sus propios tests— y el riesgo cambió de
 * forma: ya no es «no está implementada», es «alguien la desconecta de una de las cuatro
 * pantallas y las otras tres siguen en verde». Una convocatoria por zona que no aparece en el
 * listado pero sí en la campanita no es media función: es la misma mentira de antes, más difícil
 * de encontrar.
 *
 * Por eso se verifica sobre el código fuente, como `aislamiento.test.ts` con el `workspaceId`.
 * Un test que montara las pantallas probaría una sola a la vez, y la que falta es siempre la que
 * nadie montó.
 */

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

const fuente = (ruta: string) => readFileSync(join(RAIZ, ruta), "utf8");

/**
 * Los cuatro caminos por los que una convocatoria llega a una persona. Si mañana aparece un
 * quinto —una app, un resumen semanal por correo— va en esta lista antes de salir a producción.
 */
const DONDE_SE_FILTRA: readonly { ruta: string; porque: string }[] = [
  {
    ruta: "lib/coverages/repository.ts",
    porque: "el aviso por correo al publicar y el listado de convocatorias del portal",
  },
  {
    ruta: "app/portal/coberturas/[callId]/page.tsx",
    porque: "la pantalla donde alguien decide anotarse",
  },
  {
    ruta: "app/actions/coverage-portal.ts",
    porque: "la acción que guarda la postulación, que es la que de verdad controla",
  },
  {
    ruta: "lib/notifications/sources.ts",
    porque: "la campanita de novedades del portal",
  },
];

describe("el filtro de visibilidad sigue conectado", () => {
  for (const { ruta, porque } of DONDE_SE_FILTRA) {
    it(`${ruta} — ${porque}`, () => {
      expect(fuente(ruta)).toContain("leAlcanzaLaConvocatoria");
    });
  }

  /**
   * En el repositorio son DOS usos, no uno: el aviso por correo y el listado del portal. Con un
   * solo `toContain` arriba, sacar cualquiera de los dos dejaba el test en verde.
   */
  it("en el repositorio el filtro está en las dos consultas, no en una", () => {
    const usos = fuente("lib/coverages/repository.ts").match(/leAlcanzaLaConvocatoria\(/g) ?? [];
    expect(usos.length).toBeGreaterThanOrEqual(2);
  });

  /**
   * La acción del portal es el único control real: la pantalla puede esconder el botón, pero el
   * formulario llega por POST y nada garantiza que venga de esa pantalla. Que ahí el filtro
   * viaje DENTRO del candidato que se le pasa a `puedePostularse` —y no como un `if` suelto
   * antes o después— es lo que mantiene una sola lista de razones por las que alguien no puede
   * anotarse, en el orden que decidió el plan.
   */
  it("la acción del portal decide con `puedePostularse`, no con un `if` aparte", () => {
    const src = fuente("app/actions/coverage-portal.ts");
    const candidato = src.indexOf("const candidato: CandidatoAConvocatoria");
    const filtro = src.indexOf("leCorresponde: leAlcanzaLaConvocatoria");
    const decision = src.indexOf("puedePostularse(candidato");
    expect(candidato).toBeGreaterThan(-1);
    expect(filtro).toBeGreaterThan(candidato);
    expect(decision).toBeGreaterThan(filtro);
  });

  /**
   * El tipo es lo que obliga: mientras `leCorresponde` sea obligatorio en
   * `CandidatoAConvocatoria`, una pantalla nueva que llame a `puedePostularse` no compila sin
   * contestar la pregunta. Volverlo opcional —con un `?` o un valor por omisión— desarmaría
   * esa obligación sin romper ninguna otra prueba.
   */
  it("`leCorresponde` es obligatorio en el candidato, así nadie puede olvidarse de contestarlo", () => {
    const src = fuente("lib/coverages/elegibilidad.ts");
    expect(src).toContain("leCorresponde: boolean;");
    expect(src).not.toContain("leCorresponde?:");
  });
});
