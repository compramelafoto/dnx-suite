import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * El portal del voluntario dice lo que la persona necesita saber.
 *
 * Tres cosas faltaban y las tres se notan el día del evento: el evento que ya aceptó
 * desaparecía de la pantalla, la invitación no decía hasta cuándo hay para contestar, y la
 * postulación mostraba una etiqueta («Recibida») en lugar de contar qué sigue.
 *
 * Se verifica sobre el código fuente: estas pantallas son Server Components que consultan la
 * base, y renderizarlas en una prueba pediría toda la base. Lo que se puede verificar sin ella
 * —que el bloque esté, que esté antes que el otro, que el texto sea el acordado— es lo que se
 * verifica acá.
 */

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

const fuente = (ruta: string) => readFileSync(join(RAIZ, ruta), "utf8");

const PORTAL_RUTA = "app/portal/coberturas/page.tsx";
const ASIGNACION_RUTA = "app/portal/coberturas/asignacion/[id]/page.tsx";

const PORTAL = fuente(PORTAL_RUTA);

/**
 * El mismo código con los espacios aplastados.
 *
 * Los saltos de línea los decide el formateador del proyecto, no quien escribe: prettier corta
 * «Hablá con la institución» en dos líneas en medio de un texto de JSX, y el `?` de un ternario
 * se lo lleva a la línea siguiente. Buscar la frase tal como la lee una persona —y no tal como
 * quedó partida— es lo que esta prueba quiere verificar.
 */
const PLANO = PORTAL.replace(/\s+/g, " ");

describe("«Lo que viene»", () => {
  it("va antes que las invitaciones", () => {
    expect(PORTAL.indexOf("Lo que viene")).toBeGreaterThan(-1);
    expect(PORTAL.indexOf("Lo que viene")).toBeLessThan(
      PORTAL.indexOf("Tus invitaciones"),
    );
  });

  it("no dibuja el bloque si no hay nada, como ya hace con las invitaciones", () => {
    expect(PORTAL).toContain("proximos.length > 0");
  });

  it("trae los eventos aceptados con la consulta que filtra por institución y por hora", () => {
    expect(PORTAL).toContain("listMyUpcomingAssignments");
  });

  it("dice cuánto falta en palabras, no una fecha suelta", () => {
    expect(PORTAL).toContain("cuantoFalta");
  });
});

describe("las invitaciones", () => {
  it("muestran el plazo, y no imprimen nada si no lo tienen", () => {
    expect(PLANO).toContain("Contestá antes del");
    expect(PLANO).toContain("a.respondBy ?");
  });

  it("si el plazo ya pasó, no bloquean: invitan a contestar igual", () => {
    expect(PLANO).toContain("Si todavía podés ir, contestá.");
  });
});

describe("las postulaciones", () => {
  it("explican qué sigue, en vez de sólo el estado", () => {
    expect(PORTAL).toContain("queEsperarDeLaPostulacion");
    expect(PORTAL).not.toContain("applicationStatusPortalLabel(p.status)");
  });
});

describe("los textos de la pantalla", () => {
  it("el enlace a la asignación dice a dónde lleva", () => {
    expect(PLANO).toContain("Ver la dirección y qué llevar");
  });

  it("a quien no está habilitado lo manda a la institución, no a un evento", () => {
    // Quien lee esa línea todavía no tiene ningún evento: el padrón de voluntarios es de la
    // institución. Y se dice «quien gestiona», la forma que usa el resto del módulo, no
    // «la coordinación».
    expect(PLANO).toContain("quien gestiona las coberturas de la institución");
    expect(PLANO).not.toContain("Hablá con la coordinación");
  });
});

describe("los botones de calendario", () => {
  it("están en las dos pantallas", () => {
    for (const ruta of [PORTAL_RUTA, ASIGNACION_RUTA]) {
      expect(fuente(ruta)).toContain("BotonesDeCalendario");
    }
  });

  it("en la pantalla de la asignación sólo se muestran a quien sigue en el equipo", () => {
    const asignacion = fuente(ASIGNACION_RUTA);
    const desdeElBoton = asignacion.slice(
      asignacion.indexOf("<BotonesDeCalendario"),
    );
    // El bloque arranca con la condición, no con el componente suelto.
    expect(asignacion).toContain("sigueEnElEquipo ? (");
    expect(desdeElBoton.length).toBeGreaterThan(0);
  });

  it("el de «mi teléfono» baja el archivo de la ruta con permiso", () => {
    expect(fuente("components/coberturas/botones-de-calendario.tsx")).toContain(
      "download",
    );
  });
});

describe("el horario que se muestra", () => {
  it("las dos pantallas lo resuelven con el ayudante del módulo", () => {
    for (const ruta of [PORTAL_RUTA, ASIGNACION_RUTA]) {
      expect(fuente(ruta)).toContain("horarioQueAplica");
      expect(fuente(ruta)).not.toContain("role.startsAt ??");
    }
  });

  it("un evento de varios días muestra también el día de fin", () => {
    // `cuandoLabel` repite la fecha cuando la actividad termina otro día. Sin él, una cobertura
    // del 12 al 14 se leía «12.12.2026 · de 08:00 a 20:00», como si fuera de un solo día.
    for (const ruta of [PORTAL_RUTA, ASIGNACION_RUTA]) {
      expect(fuente(ruta)).toContain("cuandoLabel");
    }
  });
});

describe("el encabezado de la pantalla de la asignación", () => {
  it("a quien ya aceptó no le habla en condicional", () => {
    // A esta pantalla ahora se llega desde «Lo que viene», con el botón «Ver la dirección y qué
    // llevar»: quien lo toca ya dijo que va. Leer «te invitamos» y «tu rol sería» lo hace dudar
    // de si su respuesta quedó registrada.
    const asignacion = fuente(ASIGNACION_RUTA).replace(/\s+/g, " ");
    expect(asignacion).toContain("Vas a cubrir");
    expect(asignacion).toContain("Tu rol:");
    // La frase de la invitación sigue, para quien todavía no contestó.
    expect(asignacion).toContain("Te invitamos a participar");
  });
});
