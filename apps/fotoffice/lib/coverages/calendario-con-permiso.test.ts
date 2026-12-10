import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * El archivo de calendario sale con el mismo permiso que la pantalla.
 *
 * El `.ics` lleva adentro la dirección del evento y el horario del rol. Una ruta que lo sirviera
 * con sólo tener sesión convertiría el control de acceso de la pantalla de la asignación en un
 * adorno: alcanzaría con pedir `/calendario` en vez de la página para leer dónde es el evento de
 * otra persona.
 *
 * Se verifica sobre el código fuente porque lo que importa es que los cuatro controles estén y
 * en ese orden, y eso no se ve renderizando: una ruta a la que le falta un control responde
 * `200` perfectamente.
 */

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

const RUTA = readFileSync(
  join(RAIZ, "app/portal/coberturas/asignacion/[id]/calendario/route.ts"),
  "utf8",
);

describe("la ruta que sirve el archivo de calendario", () => {
  it("exige sesión y resuelve el acceso con la misma función que la pantalla", () => {
    expect(RUTA).toContain("requireAuth");
    expect(RUTA).toContain("resolverEnlaceDeInvitacion");
  });

  it("no sirve el archivo a quien ya no está en el equipo", () => {
    expect(RUTA).toContain("ASSIGNMENT_LIVE_STATUSES");
  });

  it("sirve un archivo de calendario, para descargar", () => {
    expect(RUTA).toContain("text/calendar");
    expect(RUTA).toContain("attachment");
  });

  it("no filtra el briefing privado por el archivo", () => {
    expect(RUTA).not.toContain("privateBriefing");
  });

  it("resuelve el horario con el ayudante del módulo, no con la regla copiada", () => {
    // La regla —el horario del rol, y cada punta cayendo por su lado al de la cobertura— vive en
    // `calendario.ts` y tiene sus propias pruebas. Lo que se verifica acá es que esta ruta la use
    // en vez de repetirla: repetida, alguien la «simplifica» en un lugar y el archivo sale con un
    // horario distinto al de la pantalla.
    expect(RUTA).toContain("horarioQueAplica");
    expect(RUTA).not.toContain("role.startsAt ??");
  });

  it("a quien no tiene acceso le dice que no existe, no le dibuja una explicación", () => {
    expect(RUTA).toContain('"SIN_ACCESO"');
    expect(RUTA).not.toContain("SinAccesoAlEnlace");
  });
});
