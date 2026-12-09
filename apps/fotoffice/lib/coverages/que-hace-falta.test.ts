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
    const repo = fuente(REPOSITORIO);
    // La de la convocatoria.
    expect(repo).toContain(
      "              requirements: true,\n" +
        "              equipmentRequired: true,\n" +
        "              minExperience: true,",
    );
    // La de la asignación. Sin anclar en el formato: el bloque del rol creció cuando se le sumó
    // su horario propio, y una cadena literal con la indentación de entonces se rompía sin que
    // faltara ninguna columna. Lo que importa es que las tres estén en el `select` DEL ROL, y no
    // más abajo en el de la cobertura.
    const asignacion = repo.slice(repo.indexOf("function loadMyAssignment"));
    // El `coverage:` del `where` viene antes que el del `select`, así que se busca después del
    // rol: buscarlo desde el principio dejaba el recorte al revés y vacío.
    const empiezaElRol = asignacion.indexOf("role: {");
    const rolDeLaAsignacion = asignacion.slice(
      empiezaElRol,
      asignacion.indexOf("coverage: {", empiezaElRol),
    );
    for (const campo of CAMPOS) {
      expect(rolDeLaAsignacion).toContain(`${campo}: true`);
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
