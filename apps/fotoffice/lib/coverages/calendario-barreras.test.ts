import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Barreras de la publicación en Google Calendar: tres defectos que ninguna prueba de
 * comportamiento puede atrapar, porque no fallan — hacen algo distinto, en silencio.
 */

const leer = (ruta: string): string => readFileSync(ruta, "utf8");

/**
 * El archivo sin sus comentarios.
 *
 * Hace falta porque los comentarios de estos módulos NOMBRAN la trampa para explicarla —«acá no
 * se usa `toISOString`», «no lleva `privateBriefing`»—, y una barrera que busca el texto a secas
 * se dispara justamente con la explicación que la vuelve innecesaria. Lo que importa es lo que
 * el código hace.
 */
const soloCodigo = (ruta: string): string =>
  leer(ruta)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");

const EN_PALABRAS = "lib/coverages/calendario-en-palabras.ts";
const GOOGLE = "lib/coverages/calendario-google.ts";
const REPOSITORIO = "lib/coverages/repository.ts";

describe("la hora no se convierte a UTC", () => {
  /**
   * `Coverage.startsAt` es hora de reloj argentina sin zona. `toISOString()` trata esos números
   * como si ya fueran UTC, así que un evento de las 08:30 caería en el calendario a las 05:30 —y
   * nadie lo ve en los tests, porque el evento existe y la hora es "una hora".
   *
   * En la Agenda `toISOString()` es lo correcto (las citas guardan instantes). Acá, nunca.
   */
  it("el módulo que arma el evento no usa toISOString ni getHours", () => {
    const fuente = soloCodigo(EN_PALABRAS);
    expect(fuente).not.toContain("toISOString");
    expect(fuente).not.toContain("getHours");
    expect(fuente).not.toContain("toLocaleString");
  });

  it("la hora viaja con el huso puesto, que es lo que la hace legible para Google", () => {
    expect(leer(EN_PALABRAS)).toContain("timeZone: COVERAGES_TIME_ZONE");
  });
});

describe("el briefing privado no llega al calendario", () => {
  /**
   * `CoverageCall.privateBriefing` es el teléfono de emergencia y el contacto del día: es para
   * quien va. Un calendario de Google se comparte con un clic. Que no se lea de la base es la
   * única garantía real: lo que no se trae no se puede filtrar por descuido.
   */
  it("ni el armado del evento ni el sincronizador lo mencionan", () => {
    expect(soloCodigo(EN_PALABRAS)).not.toContain("privateBriefing");
    expect(soloCodigo(GOOGLE)).not.toContain("privateBriefing");
  });

  it("la consulta que alimenta al calendario no trae la convocatoria", () => {
    const fuente = leer(REPOSITORIO);
    const desde = fuente.indexOf("export async function loadCoberturasParaCalendario");
    expect(desde).toBeGreaterThan(-1);
    const hasta = fuente.indexOf("export async function", desde + 10);
    const consulta = fuente.slice(desde, hasta === -1 ? undefined : hasta);
    expect(consulta).not.toContain("privateBriefing");
    expect(consulta).not.toContain("call:");
  });
});

describe("el cron está dado de alta", () => {
  /**
   * Sin la entrada en `vercel.json` nada de esto corre nunca: el interruptor se enciende, la
   * pantalla dice "la primera publicación está en curso" y no pasa nada más. Es el modo de falla
   * más silencioso de todos, y el más fácil de dejar a medias.
   */
  it("corre cada diez minutos, como el de la Agenda y el de Reservas", () => {
    const vercel = JSON.parse(leer("vercel.json")) as {
      crons: { path: string; schedule: string }[];
    };
    const mio = vercel.crons.find((c) => c.path === "/api/cron/coberturas-calendar-sync");
    expect(mio).toBeDefined();
    expect(mio?.schedule).toBe("*/10 * * * *");
  });

  it("la ruta existe y pide el secreto antes de hacer nada", () => {
    const fuente = leer("app/api/cron/coberturas-calendar-sync/route.ts");
    expect(fuente).toContain("isAuthorizedCronRequest");
    // GET, porque Vercel Cron no manda POST.
    expect(fuente).toContain("export async function GET");
  });
});

describe("no se toca ningún calendario ajeno", () => {
  /**
   * Reservas espeja un calendario por espacio y la Agenda tiene el suyo. Escribir en los de otro
   * módulo no da error: borra o mueve reservas y citas de verdad.
   */
  it("el sincronizador escribe sólo en el calendario de este módulo", () => {
    const fuente = soloCodigo(GOOGLE);
    expect(fuente).not.toContain("googleCalendarId: ajustes");
    expect(fuente).not.toContain("bookingSpace");
    expect(fuente).not.toContain("fotofficeAgendaAjustes");
    // Siempre el id que guarda la configuración del módulo.
    expect(fuente).toContain("settings.googleCalendarId");
  });

  it("al listar sólo mira los eventos con la marca de este módulo", () => {
    expect(leer(GOOGLE)).toContain("propiedadPrivada: `${CLAVE_TIPO_EVENTO}=${VALOR_EVENTO_COBERTURA}`");
  });
});
