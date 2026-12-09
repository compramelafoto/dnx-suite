import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * «Qué hace falta para este rol» llega entero a quien tiene que leerlo.
 *
 * El dato concreto que motiva todo esto: «es en un lugar cerrado, traigan flash o un lente
 * luminoso». Es la diferencia entre un voluntario que llega con el equipo que sirve y uno que
 * llega y no puede trabajar. Vive en tres columnas de `CoverageRole` que existían desde el
 * principio y que **nadie podía escribir**: no había pantalla. Se escribía a mano en el grupo de
 * WhatsApp, por fuera del sistema, y quien se anotaba desde el correo nunca se enteraba.
 *
 * Son cuatro lugares que tienen que estar de acuerdo —la consulta que trae las columnas, el
 * panel que las escribe, la convocatoria del portal y la pantalla de quien ya quedó asignado— y
 * el acuerdo no se puede verificar renderizando: un `select` al que le falta una columna no
 * rompe nada, simplemente hace que el dato no aparezca, en silencio. Que es exactamente lo que
 * venía pasando con `equipmentRequired` en el portal mientras el correo sí lo mandaba.
 *
 * Se verifica sobre el código, igual que `aislamiento.test.ts` con el `workspaceId`.
 */

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

const fuente = (ruta: string) => readFileSync(join(RAIZ, ruta), "utf8");

const REPOSITORIO = "lib/coverages/repository.ts";
const PANEL = "app/(shell)/coberturas/c/[coverageId]/equipo-panel.tsx";
const ACCIONES = "app/(shell)/coberturas/c/[coverageId]/actions.ts";
const CONVOCATORIA = "app/portal/coberturas/[callId]/page.tsx";
const ASIGNACION = "app/portal/coberturas/asignacion/[id]/page.tsx";

/**
 * El bloque de llaves que arranca en `marca`, balanceado.
 *
 * Busca `marca` recién DESPUÉS del nombre de la función, porque el repositorio tiene varias
 * consultas con el mismo `roles: {`. Así se le pregunta a un `select` qué columnas pide sin
 * depender de cómo quedó indentado ni de cuál viene primero en el archivo.
 */
function bloqueDespuesDe(fuente: string, funcion: string, marca: string): string {
  const arranque = fuente.indexOf(funcion);
  expect(arranque, `no se encontró «${funcion}» en el repositorio`).toBeGreaterThan(-1);
  const desde = fuente.indexOf(marca, arranque);
  expect(desde, `no se encontró «${marca}» dentro de ${funcion}`).toBeGreaterThan(-1);
  const apertura = fuente.indexOf("{", desde + marca.length - 1);
  let profundidad = 0;
  for (let i = apertura; i < fuente.length; i++) {
    if (fuente[i] === "{") profundidad++;
    else if (fuente[i] === "}") {
      profundidad--;
      if (profundidad === 0) return fuente.slice(apertura, i + 1);
    }
  }
  throw new Error(`el bloque de «${marca}» no cierra`);
}

/** Las tres columnas, siempre las tres. */
const CAMPOS = ["equipmentRequired", "minExperience", "requirements"] as const;

describe("qué hace falta para un rol", () => {
  it("hay una pantalla que lo escribe", () => {
    const panel = fuente(PANEL);
    for (const campo of CAMPOS) {
      expect(panel).toContain(`name="${campo}"`);
    }
  });

  it("la acción guarda los tres campos", () => {
    const acciones = fuente(ACCIONES);
    for (const campo of CAMPOS) {
      expect(acciones).toContain(`${campo}: limpio("${campo}")`);
    }
  });

  it("un campo vacío se guarda como nulo, no como texto vacío", () => {
    // Si no, el correo y las pantallas preguntan "¿hay dato?", una cadena vacía contesta que sí
    // y queda un renglón «Hace falta llevar: » colgado.
    expect(fuente(ACCIONES)).toContain("return valor ? valor : null;");
  });

  it("la convocatoria del portal muestra los tres", () => {
    const pantalla = fuente(CONVOCATORIA);
    expect(pantalla).toContain("<QueHaceFalta rol={r} />");
    expect(pantalla).toContain('["Hace falta llevar", rol.equipmentRequired]');
    expect(pantalla).toContain('["Experiencia", rol.minExperience]');
    expect(pantalla).toContain('["Además", rol.requirements]');
  });

  it("la pantalla de quien quedó asignado muestra los tres", () => {
    const pantalla = fuente(ASIGNACION);
    expect(pantalla).toContain('label="Hace falta llevar" valor={role.equipmentRequired}');
    expect(pantalla).toContain('label="Experiencia" valor={role.minExperience}');
    expect(pantalla).toContain('label="Además" valor={role.requirements}');
  });

  it("las dos consultas del portal traen las tres columnas", () => {
    // Se busca por bloque y no por renglones exactos: el formato se reacomoda cada vez que se
    // agrega una columna, y una prueba que se rompe por una coma movida enseña a ignorarla.
    const repo = fuente(REPOSITORIO);

    // La de la convocatoria: el `select` de los roles de la cobertura del portal. Se ancla en
    // el NOMBRE de la función, no en la indentación: hay varios `roles: {` en el archivo y el
    // primero que aparece es de otra consulta.
    const convocatoria = bloqueDespuesDe(repo, "function loadCallForPortal", "roles: {");
    for (const campo of CAMPOS) {
      expect(convocatoria, `falta ${campo} en el select del portal`).toContain(`${campo}: true`);
    }

    // La de la asignación: el `select` del rol de quien ya quedó.
    const asignacion = bloqueDespuesDe(repo, "function loadMyAssignment", "role: {");
    for (const campo of CAMPOS) {
      expect(asignacion, `falta ${campo} en el select de la asignación`).toContain(
        `${campo}: true`,
      );
    }
  });

  it("los títulos son los mismos en el correo y en las pantallas", () => {
    // A la convocatoria del portal se llega desde el correo. Leer el mismo dato con dos nombres
    // distintos hace dudar de si es el mismo dato.
    const correo = fuente("lib/coverages/convocatoria-en-palabras.ts");
    expect(correo).toContain("`Hace falta llevar: ${equipo}`");
    expect(correo).toContain("`Experiencia: ${experiencia}`");
    expect(correo).toContain("`Además: ${requisitos}`");
  });

  it("el comentario del correo ya no dice que no hay pantalla", () => {
    // Un comentario que afirma algo falso es peor que no tenerlo: el próximo que lo lea va a
    // creerle y no va a buscar la pantalla que sí existe.
    expect(fuente("lib/coverages/convocatoria-en-palabras.ts")).not.toContain(
      "todavía no hay pantalla que los escriba",
    );
  });
});
