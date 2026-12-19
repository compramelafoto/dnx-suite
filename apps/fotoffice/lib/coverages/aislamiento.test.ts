import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Ninguna consulta del módulo puede olvidarse del workspace.
 *
 * Una sola consulta que no aísle es una fuga entre instituciones: hoy nadie la usa mal, y dentro
 * de seis meses alguien la llama desde otra pantalla y la SFPR ve una solicitud de FOTOPOSITIVA.
 * No se puede verificar renderizando; se verifica sobre el código, igual que ya hacen otras
 * barreras del proyecto.
 *
 * **El barrido cubre el módulo entero, no sólo el repositorio.** Empezó mirando únicamente
 * `repository.ts`, y para cuando la etapa 1b terminó había unas treinta consultas más viviendo en
 * las acciones y en las pantallas, fuera de su alcance: todas aislaban bien, pero una nueva que
 * no lo hiciera habría dejado el test en verde. Se barren `lib/coverages`, las pantallas y
 * acciones de `app/(shell)/coberturas` y `app/portal/coberturas`, y las acciones
 * `app/actions/coverage*`.
 *
 * **Cómo se decide si una consulta aísla.** Mira lo que la consulta FILTRA, no lo que nombra:
 * - las lecturas y las escrituras dirigidas (`findFirst`, `update`, `updateMany`, `count`…)
 *   tienen que llevar `workspaceId` adentro de su `where` de primer nivel —sea directo o por una
 *   relación, como `call: { workspaceId }`—;
 * - las altas (`create`, `createMany`) lo llevan en lo que escriben.
 *
 * Buscar `workspaceId` en el cuerpo entero de la función confundiría FILTRAR con DEVOLVER: una
 * consulta que apenas le hace `select` a ese campo pasaría sin aislar nada.
 *
 * **La única salida es declararla.** Hay consultas que legítimamente no pueden llevarlo —la que
 * resuelve de qué workspace estamos hablando, o una escritura por `id` sobre una fila que la
 * consulta de arriba ya verificó—. Esas llevan un comentario `// aislamiento: …` en la línea de
 * arriba, diciendo qué las aísla en su lugar. No es una lista blanca en un archivo aparte: vive
 * pegada a la consulta, hay que escribirla a propósito, y una consulta nueva que se olvide del
 * workspace y no explique nada cae en el barrido y el test la nombra con archivo y línea.
 */

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** Dónde vive el módulo. `filtro` acota cuando la carpeta tiene además cosas ajenas. */
const ZONAS: readonly { carpeta: string; filtro?: (archivo: string) => boolean }[] = [
  { carpeta: "lib/coverages" },
  { carpeta: "app/(shell)/coberturas" },
  { carpeta: "app/portal/coberturas" },
  { carpeta: "app/actions", filtro: (a) => a.startsWith("coverage") },
  // La puerta de la organización: sin sesión, con el token de la dirección como única llave.
  { carpeta: "app/entrega" },
  // La ruta que sirve una foto suelta, y cualquier otra que se sume al módulo.
  { carpeta: "app/api/coberturas" },
];

/** Las operaciones que escriben filas nuevas: ahí el aislamiento viaja en `data`, no en `where`. */
const ALTAS = new Set(["create", "createMany", "createManyAndReturn"]);

function archivosDe(carpeta: string, filtro?: (archivo: string) => boolean): string[] {
  const base = join(RAIZ, carpeta);
  const salida: string[] = [];
  const recorrer = (dir: string) => {
    for (const entrada of readdirSync(dir, { withFileTypes: true })) {
      const ruta = join(dir, entrada.name);
      if (entrada.isDirectory()) {
        recorrer(ruta);
        continue;
      }
      if (!/\.tsx?$/.test(entrada.name)) continue;
      if (/\.test\.tsx?$/.test(entrada.name)) continue;
      if (filtro && !filtro(entrada.name)) continue;
      salida.push(ruta);
    }
  };
  recorrer(base);
  return salida;
}

/**
 * El fuente con los comentarios y el contenido de los textos reemplazados por espacios.
 *
 * Conserva las posiciones y los saltos de línea, así que lo que se encuentre acá se puede ubicar
 * en el archivo de verdad. Hace falta para contar llaves y paréntesis sin que una llave escrita
 * adentro de un texto o de un comentario descoloque el conteo, y de paso hace que una consulta
 * que quedó comentada no entre al barrido.
 */
function enmascarar(fuente: string): string {
  const salida = fuente.split("");
  const n = fuente.length;
  const blanquear = (desde: number, hasta: number) => {
    for (let k = desde; k < hasta && k < n; k++) if (salida[k] !== "\n") salida[k] = " ";
  };
  let i = 0;
  while (i < n) {
    const c = fuente[i];
    const d = fuente[i + 1];
    if (c === "/" && d === "/") {
      let j = i;
      while (j < n && fuente[j] !== "\n") j++;
      blanquear(i, j);
      i = j;
      continue;
    }
    if (c === "/" && d === "*") {
      const cierre = fuente.indexOf("*/", i + 2);
      const j = cierre === -1 ? n : cierre + 2;
      blanquear(i, j);
      i = j;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") {
      let j = i + 1;
      while (j < n) {
        if (fuente[j] === "\\") {
          j += 2;
          continue;
        }
        if (fuente[j] === c) {
          j++;
          break;
        }
        j++;
      }
      blanquear(i, j);
      i = j;
      continue;
    }
    i++;
  }
  return salida.join("");
}

/** Desde una apertura, hasta su cierre, contando anidamiento. Devuelve el bloque con los bordes. */
function bloqueBalanceado(fuente: string, apertura: number, abre: string, cierra: string): string {
  let profundidad = 0;
  for (let i = apertura; i < fuente.length; i++) {
    if (fuente[i] === abre) profundidad++;
    else if (fuente[i] === cierra) {
      profundidad--;
      if (profundidad === 0) return fuente.slice(apertura, i + 1);
    }
  }
  return fuente.slice(apertura);
}

/**
 * El `where` de primer nivel del objeto que recibe la consulta, o `""` si no tiene.
 *
 * "De primer nivel" es lo que importa: un `where` anidado adentro de un `include` filtra las
 * filas relacionadas, no las de la consulta, y confundirlo con el otro dejaría pasar una consulta
 * que no aísla nada.
 */
function whereDePrimerNivel(argumentos: string): string {
  const objeto = argumentos.indexOf("{");
  if (objeto === -1) return "";
  const cuerpo = bloqueBalanceado(argumentos, objeto, "{", "}");
  let profundidad = 0;
  for (let i = 0; i < cuerpo.length; i++) {
    const c = cuerpo[i];
    if (c === "{" || c === "[" || c === "(") profundidad++;
    else if (c === "}" || c === "]" || c === ")") profundidad--;
    else if (profundidad === 1 && cuerpo.startsWith("where:", i)) {
      const apertura = cuerpo.indexOf("{", i);
      if (apertura === -1) return "";
      return bloqueBalanceado(cuerpo, apertura, "{", "}");
    }
  }
  return "";
}

type Consulta = {
  archivo: string;
  linea: number;
  etiqueta: string;
  aisla: boolean;
  declarada: boolean;
};

/**
 * Toda llamada a Prisma de un archivo, con lo que hace falta para juzgarla.
 *
 * `$executeRaw` y `$queryRaw` entran igual aunque no se les pueda leer un `where`: el SQL crudo es
 * justamente donde un filtro que falta pasa más desapercibido, así que siempre hay que declarar
 * qué lo aísla.
 */
function consultasDe(ruta: string): Consulta[] {
  const crudo = readFileSync(ruta, "utf8");
  const limpio = enmascarar(crudo);
  const lineasCrudas = crudo.split("\n");
  const archivo = relative(RAIZ, ruta);
  const salida: Consulta[] = [];

  const marcada = (posicion: number): boolean => {
    const linea = limpio.slice(0, posicion).split("\n").length - 1;
    // El comentario va pegado arriba de la consulta. Se sube por el bloque de comentarios que la
    // precede —una declaración puede ocupar dos o tres renglones— y se corta en cuanto aparece
    // una línea de código: así la declaración de una consulta no puede cubrir a la de al lado.
    for (let i = linea; i >= 0; i--) {
      const texto = (lineasCrudas[i] ?? "").trim();
      if (/aislamiento:/.test(texto)) return true;
      if (i === linea) continue;
      if (texto === "" || texto.startsWith("//")) continue;
      break;
    }
    return false;
  };

  const posicionEnLineas = (posicion: number) => limpio.slice(0, posicion).split("\n").length;

  const raw = /\b(?:prisma|tx)\.\$(?:executeRaw|queryRaw)(?:Unsafe)?\b/g;
  for (const m of limpio.matchAll(raw)) {
    salida.push({
      archivo,
      linea: posicionEnLineas(m.index),
      etiqueta: m[0],
      aisla: false,
      declarada: marcada(m.index),
    });
  }

  const llamada = /\b(?:prisma|tx)\.([a-zA-Z]\w*)\.([a-zA-Z]\w*)\s*\(/g;
  for (const m of limpio.matchAll(llamada)) {
    const [modelo, operacion] = [m[1]!, m[2]!];
    const apertura = limpio.indexOf("(", m.index + m[0].length - 1);
    const argumentos = bloqueBalanceado(limpio, apertura, "(", ")");
    const aisla = ALTAS.has(operacion)
      ? /workspaceId/.test(argumentos)
      : /workspaceId/.test(whereDePrimerNivel(argumentos));
    salida.push({
      archivo,
      linea: posicionEnLineas(m.index),
      etiqueta: `${modelo}.${operacion}`,
      aisla,
      declarada: marcada(m.index),
    });
  }

  return salida;
}

describe("el módulo de coberturas no puede filtrar entre workspaces", () => {
  const archivos = ZONAS.flatMap((z) => archivosDe(z.carpeta, z.filtro));
  const consultas = archivos.flatMap(consultasDe);

  it("el barrido encuentra archivos y consultas (si no, estaría pasando de gusto)", () => {
    expect(archivos.length).toBeGreaterThanOrEqual(10);
    expect(consultas.length).toBeGreaterThanOrEqual(30);
  });

  it("barre también la ruta pública de la organización y la de la API", () => {
    // Son las dos superficies donde una consulta sin institución haría más daño: la pública no
    // tiene sesión (la llave es el token de la dirección) y la de API se llama desde afuera. Esta
    // barrera ya se quedó corta una vez por mirar de menos; estas dos carpetas nacieron el
    // 2026-12-09 con la galería de la organización y entran al barrido el mismo día.
    for (const carpeta of ["app/entrega", "app/api/coberturas"]) {
      expect(
        ZONAS.some((z) => z.carpeta === carpeta),
        `${carpeta} no se barre`,
      ).toBe(true);
    }
  });

  it("cubre todas las zonas del módulo, no sólo el repositorio", () => {
    // El barrido empezó mirando sólo `repository.ts` y se quedó corto una etapa entera. Si alguien
    // mueve o renombra una carpeta, la zona queda vacía y esto lo dice en vez de encogerse en
    // silencio. Se cuentan archivos y no consultas: hoy las pantallas del portal consultan todo a
    // través del repositorio y no tienen ninguna propia, que es justamente como debería ser.
    for (const zona of ZONAS) {
      const enLaZona = archivosDe(zona.carpeta, zona.filtro);
      expect(enLaZona.length, `sin archivos en ${zona.carpeta}`).toBeGreaterThan(0);
    }
  });

  it("ninguna consulta se olvida del workspace sin decir qué la aísla", () => {
    const sueltas = consultas
      .filter((c) => !c.aisla && !c.declarada)
      .map((c) => `${c.archivo}:${c.linea} — ${c.etiqueta}`);
    expect(sueltas).toEqual([]);
  });

  it("las consultas declaradas son pocas y son las que ya conocemos", () => {
    // No es una lista blanca —una consulta nueva sin declarar falla arriba, esté o no acá— pero sí
    // un contador: si las excepciones empiezan a multiplicarse es que la regla dejó de valer, y
    // eso hay que mirarlo con alguien y no aprobarlo de a una.
    //
    // De 20 a 22 el 2026-12-08, por el arreglo del enlace de coberturas que llega por correo.
    // Las dos nuevas son del primer tipo que esta misma barrera nombra como legítimo —"la que
    // resuelve de qué workspace estamos hablando"— y no podrían filtrar por workspace ni
    // queriendo: son justamente las que lo averiguan, `loadCallInstitutionForLink` desde el
    // `callId` y `loadAssignmentInstitutionForLink` desde el `assignmentId`. La segunda, además,
    // filtra por `member: { userId }`, que es MÁS angosto que un workspace. Todo lo que se
    // consulta después sí lleva el workspace que ellas devolvieron.
    //
    // De 22 a 23 el 2026-12-09, por el formulario que carga qué hace falta para cada rol. La
    // nueva es un `update` por clave primaria DENTRO de la misma acción que acaba de buscar esa
    // fila con `coverage: { workspaceId }`: el id no viene del formulario sin revisar, viene de
    // una fila que ya se comprobó que es de esta institución. Es el segundo tipo legítimo —"la
    // que escribe una fila que acabamos de leer bajo el filtro"— y no se puede escribir de otra
    // forma: Prisma no acepta un `where` con relaciones en `update`.
    //
    // De 23 a 26 el 2026-12-09, por dos trabajos que entraron juntos.
    //
    // Por publicar las coberturas en Google Calendar: `loadWorkspacesConCalendario`, la consulta
    // del cron. No tiene una institución a la que filtrar porque su trabajo es justamente
    // averiguar CUÁLES encendieron el interruptor; devuelve ids y nada más. Lo que se lee después
    // de cada id lo lee `loadCoberturasParaCalendario`, que sí lleva `workspaceId`.
    //
    // Por el acceso de la organización a la galería de su evento, dos más, una de cada tipo
    // legítimo: `fotofficeWorkspaceBranding.findUnique` es la que AVERIGUA de qué institución
    // habla el enlace, a partir del slug de la dirección, y `coverageGalleryDownload.create`
    // escribe en una tabla que no tiene columna de institución —cuelga del acceso, que sí la
    // tiene— después de leer esa fila del acceso con su `workspaceId`.
    //
    // Todo lo demás de los dos módulos nuevos filtra por institución en la consulta.
    //
    // De 26 a 27 el 2026-12-16, por la baja del voluntario. La nueva es el `updateMany` que pasa
    // la asignación a `BAJA`, del segundo tipo legítimo: escribe la fila que la consulta de
    // arriba acaba de leer con `coverage: { workspaceId }`, y además vuelve a filtrar por el
    // `memberId` de la sesión, que es MÁS angosto que un workspace. No se puede escribir de otra
    // forma: Prisma no acepta un `where` con relaciones en `updateMany`, y el `status` de ese
    // `where` es el control de concurrencia que impide pisar una cancelación de la coordinación.
    //
    // De 27 a 28 el mismo día, por el recordatorio de tres días. La nueva es la consulta de la
    // tarea diaria, del primer tipo legítimo, como la del calendario: no tiene una institución a
    // la que filtrar porque su trabajo es justamente recorrerlas todas. Devuelve el
    // `workspaceId` de cada fila, y todo lo que pasa después —el correo, la firma, el evento— va
    // con el suyo. La consulta que la acompaña, la de a quién ya se le recordó, sí filtra por
    // institución: lleva los `workspaceId` de las filas candidatas.
    //
    // De 28 a 29 el 2026-12-19, por el álbum de SmugMug del evento. La nueva es el
    // `coverageDeliverable.create` que escribe la entrega de galería cuando la cobertura todavía
    // no tenía ninguna, del segundo tipo legítimo: `CoverageDeliverable` no tiene columna de
    // institución —cuelga de la cobertura— y el `coverageId` que se le pasa viene del `findFirst`
    // de arriba, que sí filtró por `workspaceId`. Las dos escrituras que la acompañan son
    // `updateMany` con `coverage: { workspaceId }` y no necesitan declaración.
    const declaradas = consultas.filter((c) => !c.aisla && c.declarada);
    expect(declaradas.length).toBeLessThanOrEqual(29);
  });

  it("la del enlace de seguimiento sigue siendo la excepción explicada", () => {
    // El token ES la credencial: no sabe de qué institución es, y quien lo tiene ve esa solicitud
    // y ninguna otra. Si alguna vez deja de estar documentado así, este test obliga a volver a
    // pensarlo.
    const fuente = readFileSync(join(RAIZ, "lib/coverages/repository.ts"), "utf8");
    expect(fuente).toMatch(/No filtra por workspace a propósito/);
    const tokenQuery = consultas.find(
      (c) => c.archivo.endsWith("repository.ts") && c.etiqueta === "coverageRequest.findUnique",
    );
    expect(tokenQuery).toBeDefined();
    expect(tokenQuery!.aisla).toBe(false);
    expect(tokenQuery!.declarada).toBe(true);
  });
});
