import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * «Lo que viene»: que el voluntario que aceptó una cobertura pueda volver a encontrarla.
 *
 * Hasta acá, aceptar una invitación hacía desaparecer el evento del portal: la única consulta
 * que traía asignaciones pedía `status: "INVITADA"`, así que en cuanto la persona contestaba
 * «sí», su propio evento dejaba de estar en la pantalla. Quedaba en el correo y en ningún otro
 * lado.
 *
 * Se verifica sobre el código fuente, igual que `aislamiento.test.ts` con el `workspaceId` y
 * `que-hace-falta.test.ts` con las columnas del rol: a un `select` al que le falta una columna
 * no se le nota nada —no rompe, simplemente el dato no aparece— y un filtro de horas mal
 * comparado tampoco, sólo corre el corte tres horas en silencio.
 */

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

const REPO = readFileSync(join(RAIZ, "lib/coverages/repository.ts"), "utf8");

/**
 * El cuerpo de una función del repositorio, anclado en **su nombre** y cortado en el próximo
 * `export` de arriba.
 *
 * El anclaje es lo importante: anclar en la indentación ya hizo que una prueba de este módulo
 * mirara la consulta equivocada y pasara en verde mientras el `select` real le faltaba una
 * columna.
 */
function bloqueDespuesDe(fuente: string, marca: string): string {
  const desde = fuente.indexOf(marca);
  if (desde === -1) throw new Error(`no encontré «${marca}» en el código`);
  const resto = fuente.slice(desde + marca.length);
  const hasta = resto.indexOf("\nexport ");
  return hasta === -1 ? resto : resto.slice(0, hasta);
}

/**
 * El objeto `{ ... }` que sigue a una marca, cortado en su llave de cierre.
 *
 * Hace falta porque una expresión regular con `[\s\S]*` se cuela al bloque siguiente: pedirle
 * `role:[\s\S]*startsAt: true` al cuerpo de `loadMyAssignment` pasaba en verde sin que el rol
 * trajera el horario, porque encontraba el `startsAt` del `select` de la cobertura, más abajo.
 */
function objetoDespuesDe(fuente: string, marca: string): string {
  const desde = fuente.indexOf(marca);
  if (desde === -1) throw new Error(`no encontré «${marca}» en el código`);
  const abre = fuente.indexOf("{", desde);
  if (abre === -1) throw new Error(`«${marca}» no abre un objeto`);
  let nivel = 0;
  for (let i = abre; i < fuente.length; i += 1) {
    if (fuente[i] === "{") nivel += 1;
    else if (fuente[i] === "}") {
      nivel -= 1;
      if (nivel === 0) return fuente.slice(abre, i + 1);
    }
  }
  throw new Error(`«${marca}» abre un objeto que no cierra`);
}

describe("la consulta de los eventos que vienen", () => {
  // Con los espacios aplastados: los saltos de línea los decide prettier, no quien escribe.
  const consulta = () =>
    bloqueDespuesDe(REPO, "function listMyUpcomingAssignments").replace(/\s+/g, " ");

  it("sólo trae lo que la persona aceptó, no las invitaciones sin contestar", () => {
    expect(consulta()).toContain('["ACEPTADA", "CONFIRMADA"]');
    expect(consulta()).not.toContain('"INVITADA"');
  });

  it("deja afuera los eventos que ya terminaron, comparando en hora argentina", () => {
    expect(consulta()).toContain("endsAt: { gte:");
    expect(consulta()).toContain("horaLocalDeAhora");
  });

  it("filtra por institución igual que su hermana", () => {
    expect(consulta()).toContain("coverage: { workspaceId: input.workspaceId");
  });

  it("trae el horario propio del rol, que es el que se agenda", () => {
    const rol = objetoDespuesDe(consulta(), "role:");
    expect(rol).toContain("startsAt: true");
    expect(rol).toContain("endsAt: true");
    expect(rol).toContain("equipmentRequired: true");
  });

  it("ordena por cuándo empieza el evento, no por cuándo se creó la invitación", () => {
    expect(consulta()).toContain("orderBy: { coverage: { startsAt: \"asc\" } }");
  });
});

describe("las dos consultas que ya existían", () => {
  it("la lista de invitaciones trae el plazo de respuesta", () => {
    expect(bloqueDespuesDe(REPO, "function listMyPendingAssignments")).toContain("respondBy: true");
  });

  it("la pantalla de la asignación trae el horario del rol, que es el que se agenda", () => {
    const rol = objetoDespuesDe(bloqueDespuesDe(REPO, "function loadMyAssignment"), "role:");
    expect(rol).toContain("startsAt: true");
    expect(rol).toContain("endsAt: true");
  });
});
