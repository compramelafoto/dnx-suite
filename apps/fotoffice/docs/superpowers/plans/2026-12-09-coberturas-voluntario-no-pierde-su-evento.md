# Que el voluntario no pierda su evento — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que un voluntario que aceptó una cobertura pueda volver a su evento desde el portal y agendarlo en su calendario, y que invitaciones y postulaciones digan hasta cuándo y qué esperar.

**Architecture:** Dos módulos puros nuevos (`calendario.ts`, `que-esperar.ts`) y dos funciones nuevas en el módulo de horas, todos sin Prisma y probados solos. Encima, una consulta nueva en el repositorio, una ruta que sirve el `.ics` con el mismo control de acceso que la pantalla de la asignación, y los cuatro bloques del portal del voluntario.

**Tech Stack:** Next.js App Router, React 19, Prisma sobre Neon, vitest. Sin dependencias nuevas.

**Spec:** `apps/fotoffice/docs/superpowers/specs/2026-12-09-coberturas-voluntario-no-pierde-su-evento-design.md`

## Global Constraints

- **Todo lo que lee una persona va en español.** Textos de pantalla, mensajes y comentarios del código.
- **Las horas de este módulo son hora de reloj argentina sin zona.** `Coverage.startsAt`, `Coverage.endsAt`, `CoverageRole.startsAt`, `CoverageRole.endsAt` y `CoverageAssignment.respondBy` se leen y escriben con `lib/coverages/hora-local.ts` y se muestran con `fechaArgentina` / `fechaHoraArgentina` / `horaArgentina` de `lib/coverages/format.ts`. **Nunca `new Date(texto)`.**
- **`createdAt` es un instante**, no hora de reloj: se muestra con `fechaDeInstante` de `format.ts`.
- **El módulo es genérico y multi-institución.** Ninguna cadena del código puede nombrar a Foto Positiva ni a ninguna institución.
- **El aislamiento por institución lo pone el repositorio.** Toda consulta nueva filtra por `workspaceId` de la misma forma que su hermana, y `lib/coverages/aislamiento.test.ts` tiene que seguir pasando **sin subirle el contador de excepciones**.
- **El portal se usa en el teléfono:** una columna, botones con `min-h-11`, nada que dependa del mouse encima.
- **El `privateBriefing` no sale de la pantalla de la asignación.** No va en el `.ics`, no va en el enlace de Google, no va en «Lo que viene».
- **La rama se corta de `origin/main`**, no del main local (que está 4011 commits atrás).

## Review Focus

Cinco cosas que el diseño implica, que ninguna tarea probaría si no se las pide, y que le romperían el día a una persona real. Cada una tiene su prueba agregada a la tarea que la posee.

1. **Un título o una dirección con coma, punto y coma o salto de línea** rompe el archivo `.ics` si no se escapan: el calendario lo rechaza entero o parte el campo en dos. Prueba en la Tarea 2.
2. **Un rol con hora de inicio pero sin hora de fin** (las dos columnas son nulas por separado) tiene que caer a la hora de fin de la cobertura, no dejar el evento sin `DTEND`. Prueba en la Tarea 5, que es donde se resuelve el horario.
3. **Un evento que ya empezó pero no terminó** tiene que seguir en «Lo que viene» y leerse «hoy», no «en 0 días» ni desaparecer. Pruebas en las Tareas 1, 4 y 6.
4. **Un `respondBy` nulo** no puede imprimir «Contestá antes del» sin fecha: la invitación sin plazo cargado existe en producción. Prueba en la Tarea 6.
5. **La misma asignación bajada dos veces** (desde «Lo que viene» y desde la pantalla de la asignación) tiene que dar el mismo `UID`, o el voluntario termina con el evento duplicado en su calendario. Prueba en la Tarea 2.

---

## Estructura de archivos

| Archivo | De qué se hace cargo |
|---|---|
| `lib/coverages/hora-local.ts` *(modificar)* | La regla de horas del módulo. Se le suman las dos conversiones entre hora de reloj e instante. |
| `lib/coverages/calendario.ts` *(nuevo)* | Armar el enlace de Google Calendar y el texto del `.ics`. Puro. |
| `lib/coverages/que-esperar.ts` *(nuevo)* | Las frases que le explican al voluntario lo que pasa: qué sigue con su postulación, y cuánto falta para un evento. Puro. |
| `lib/coverages/repository.ts` *(modificar)* | La consulta de los eventos que vienen, y dos campos que faltan en consultas existentes. |
| `app/portal/coberturas/asignacion/[id]/calendario/route.ts` *(nuevo)* | Servir el `.ics` con el control de acceso de la pantalla. |
| `components/coberturas/botones-de-calendario.tsx` *(nuevo)* | Los dos botones, para usarlos en las dos pantallas sin repetirlos. |
| `app/portal/coberturas/page.tsx` *(modificar)* | Los cuatro bloques del portal del voluntario. |
| `app/portal/coberturas/asignacion/[id]/page.tsx` *(modificar)* | Los botones de calendario en la pantalla de la asignación. |

---

## Task 1: Las dos conversiones de hora

**Files:**
- Modify: `apps/fotoffice/lib/coverages/hora-local.ts`
- Test: `apps/fotoffice/lib/coverages/hora-local.test.ts`

**Interfaces:**
- Consumes: `partesDeHoraLocal(date: Date): PartesHoraLocal`, que ya está en ese archivo.
- Produces:
  - `DESFASE_ARGENTINA_MS: number`
  - `instanteDeHoraLocal(horaDeReloj: Date): Date` — de hora de reloj argentina al instante real.
  - `horaLocalDeAhora(instante: Date): Date` — del instante real a un `Date` con la hora de reloj argentina en sus campos UTC, comparable con las columnas del módulo.

- [ ] **Step 1: Escribir las pruebas que fallan**

En `hora-local.test.ts`, agregar:

```ts
describe("instanteDeHoraLocal", () => {
  it("las 9:00 de reloj argentino son las 12:00 UTC", () => {
    const relojNueveDeLaManana = leerHoraLocal("2026-12-14T09:00")!;
    expect(instanteDeHoraLocal(relojNueveDeLaManana).toISOString()).toBe("2026-12-14T12:00:00.000Z");
  });

  it("la medianoche de reloj cae el mismo día a las 03:00 UTC", () => {
    expect(instanteDeHoraLocal(leerHoraLocal("2026-12-14T00:00")!).toISOString()).toBe(
      "2026-12-14T03:00:00.000Z",
    );
  });
});

describe("horaLocalDeAhora", () => {
  it("es la inversa exacta de instanteDeHoraLocal", () => {
    const reloj = leerHoraLocal("2026-12-14T09:00")!;
    expect(horaLocalDeAhora(instanteDeHoraLocal(reloj)).getTime()).toBe(reloj.getTime());
  });

  it("a las 01:00 UTC el reloj argentino todavía marca el día anterior", () => {
    const partes = partesDeHoraLocal(horaLocalDeAhora(new Date("2026-12-15T01:00:00.000Z")));
    expect([partes.dia, partes.hora]).toEqual([14, 22]);
  });
});
```

- [ ] **Step 2: Correr las pruebas y ver que fallan**

Run: `cd apps/fotoffice && pnpm test lib/coverages/hora-local.test.ts`
Expected: FAIL — `instanteDeHoraLocal is not a function`.

- [ ] **Step 3: Implementar las dos funciones en `lib/coverages/hora-local.ts`**

Exportar `DESFASE_ARGENTINA_MS = 3 * 60 * 60 * 1000`, `instanteDeHoraLocal(horaDeReloj: Date): Date` (suma el desfase) y `horaLocalDeAhora(instante: Date): Date` (lo resta).

El comentario de la constante tiene que decir **por qué** 3 horas y **cuándo dejaría de valer**: Argentina está fija en UTC−03:00 y no usa horario de verano desde 2009; si algún día vuelve, este es el único lugar que cambia. Y tiene que decir que no se puede usar `Intl` ni la zona de la máquina, porque este módulo es puro (ya lo dice la cabecera del archivo).

- [ ] **Step 4: Correr las pruebas y ver que pasan**

Run: `cd apps/fotoffice && pnpm test lib/coverages/hora-local.test.ts`
Expected: PASS, y las pruebas que ya existían en ese archivo siguen pasando.

- [ ] **Step 5: Commit**

```bash
git add apps/fotoffice/lib/coverages/hora-local.ts apps/fotoffice/lib/coverages/hora-local.test.ts
git commit -m "Coberturas: convertir entre hora de reloj argentina e instante"
```

---

## Task 2: El módulo del calendario

**Files:**
- Create: `apps/fotoffice/lib/coverages/calendario.ts`
- Create: `apps/fotoffice/lib/coverages/calendario.test.ts`

**Interfaces:**
- Consumes: `instanteDeHoraLocal` de la Tarea 1.
- Produces:

```ts
export type EventoParaAgendar = {
  assignmentId: string;
  institucion: string;
  tituloCobertura: string;
  rol: string;
  /** Horas de reloj argentinas. El inicio y el fin ya resueltos: el del rol si lo tiene, si no el de la cobertura. */
  empieza: Date;
  termina: Date;
  direccion: string | null;
  ciudad: string | null;
  /** `CoverageRole.equipmentRequired`. */
  queLlevar: string | null;
  /** Dirección absoluta de la pantalla de la asignación. Cadena vacía si no hay `appUrl` configurada. */
  enlaceAsignacion: string;
};

export function enlaceGoogleCalendar(evento: EventoParaAgendar): string;
export function armarIcsDeCobertura(evento: EventoParaAgendar, ahora: Date): string;
```

- [ ] **Step 1: Escribir las pruebas que fallan**

En `calendario.test.ts`, con un ayudante `evento(cambios?: Partial<EventoParaAgendar>)` que arma un `EventoParaAgendar` completo con `empieza` = `2026-12-14T09:00` y `termina` = `2026-12-14T13:00` leídos con `leerHoraLocal`:

```ts
describe("armarIcsDeCobertura", () => {
  it("escribe las horas en UTC, no los números del reloj", () => {
    const ics = armarIcsDeCobertura(evento(), AHORA);
    expect(ics).toContain("DTSTART:20261214T120000Z");
    expect(ics).toContain("DTEND:20261214T160000Z");
  });

  it("el UID sale de la asignación, así bajarlo dos veces no duplica el evento", () => {
    expect(armarIcsDeCobertura(evento({ assignmentId: "asg-1" }), AHORA)).toContain("UID:cobertura-asg-1@");
  });

  it("escapa las comas, los punto y coma y los saltos de línea del título y la dirección", () => {
    const ics = armarIcsDeCobertura(
      evento({ tituloCobertura: "Cena anual, 2026", direccion: "San Martín 123; piso 2\nTimbre B" }),
      AHORA,
    );
    expect(ics).toContain("Cena anual\\, 2026");
    expect(ics).toContain("San Martín 123\\; piso 2\\nTimbre B");
  });

  it("el título lleva la institución, para reconocerlo en un calendario lleno", () => {
    expect(armarIcsDeCobertura(evento(), AHORA)).toContain("SUMMARY:Maratón solidaria — Club Social");
  });

  it("lleva el rol, qué llevar y el enlace a la pantalla, y NO el briefing privado", () => {
    const ics = armarIcsDeCobertura(evento({ queLlevar: "Cámara y lente 50mm" }), AHORA);
    expect(ics).toContain("Fotógrafo de pista");
    expect(ics).toContain("Cámara y lente 50mm");
    expect(ics).toContain("/portal/coberturas/asignacion/asg-1");
  });

  it("termina cada línea con CRLF y cierra el calendario", () => {
    const ics = armarIcsDeCobertura(evento(), AHORA);
    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
  });
});

describe("enlaceGoogleCalendar", () => {
  it("manda las fechas en UTC en el parámetro dates", () => {
    expect(enlaceGoogleCalendar(evento())).toContain("dates=20261214T120000Z%2F20261214T160000Z");
  });

  it("no manda a Google qué hay que llevar ni el enlace de la asignación", () => {
    const url = enlaceGoogleCalendar(evento({ queLlevar: "Cámara y lente 50mm" }));
    expect(url).not.toContain("50mm");
    expect(url).not.toContain("asignacion");
  });

  it("escapa la dirección en el parámetro location", () => {
    expect(enlaceGoogleCalendar(evento({ direccion: "San Martín 123, piso 2" }))).toContain(
      "location=San+Mart%C3%ADn+123%2C+piso+2",
    );
  });
});
```

- [ ] **Step 2: Correr las pruebas y ver que fallan**

Run: `cd apps/fotoffice && pnpm test lib/coverages/calendario.test.ts`
Expected: FAIL — el módulo no existe.

- [ ] **Step 3: Implementar el módulo**

`armarIcsDeCobertura` arma las líneas de un `VCALENDAR` con un solo `VEVENT` y las une con `\r\n`. **Mirar `lib/turnos/ics.ts` como referencia del formato y del escapado, pero no importarlo**: su conversión de fecha usa `toISOString()` sobre el `Date` crudo, que para este módulo pondría el evento tres horas antes. Acá las fechas pasan por `instanteDeHoraLocal` antes de formatearse como `AAAAMMDDTHHMMSSZ`.

Campos: `UID` (`cobertura-<assignmentId>@fotoffice.com`), `SEQUENCE:0`, `DTSTAMP` (de `ahora`, que ya es un instante y **no** pasa por la conversión), `DTSTART`, `DTEND`, `SUMMARY` (`<tituloCobertura> — <institucion>`), `LOCATION` (dirección y ciudad, sin repetir la ciudad si ya está en la dirección), `DESCRIPTION` (rol, horario, qué llevar y el enlace, las partes que estén cargadas).

`enlaceGoogleCalendar` arma `https://calendar.google.com/calendar/render` con `action=TEMPLATE`, `text`, `dates` y `location`, usando `URLSearchParams`. Sin `details`: ahí es donde iría lo que no queremos mandarle a Google.

- [ ] **Step 4: Correr las pruebas y ver que pasan**

Run: `cd apps/fotoffice && pnpm test lib/coverages/calendario.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/fotoffice/lib/coverages/calendario.ts apps/fotoffice/lib/coverages/calendario.test.ts
git commit -m "Coberturas: armar el enlace de Google Calendar y el archivo .ics del evento"
```

---

## Task 3: Qué esperar de una postulación

**Files:**
- Create: `apps/fotoffice/lib/coverages/que-esperar.ts`
- Create: `apps/fotoffice/lib/coverages/que-esperar.test.ts`

**Interfaces:**
- Consumes: `applicationStatusPortalLabel(status: string): string` de `lib/coverages/states.ts`; `partesDeHoraLocal` y `horaLocalDeAhora` (Tarea 1).
- Produces:
  - `queEsperarDeLaPostulacion(status: string, anotadaEl: Date): string`
  - `cuantoFalta(empiezaHoraDeReloj: Date, ahoraInstante: Date): string` — «hoy», «mañana», «en N días» o «pasó hace N días», comparando días de calendario argentinos.

- [ ] **Step 1: Escribir las pruebas que fallan**

```ts
it("una postulación recién entrada dice cuándo se anotó y que le van a avisar", () => {
  expect(queEsperarDeLaPostulacion("RECIBIDA", new Date("2026-12-09T15:00:00.000Z"))).toBe(
    "Te anotaste el 9 dic. Cuando se arme el equipo te avisamos por correo.",
  );
});

it("una preseleccionada dice que la tienen en cuenta", () => {
  expect(queEsperarDeLaPostulacion("PRESELECCIONADA", ANOTADA)).toBe(
    "Te tienen en cuenta. Cuando se arme el equipo te avisamos por correo.",
  );
});

it("una seleccionada manda a mirar el bloque de arriba", () => {
  expect(queEsperarDeLaPostulacion("SELECCIONADA", ANOTADA)).toBe(
    "Quedaste. Los detalles están arriba, en «Lo que viene».",
  );
});

it("una no seleccionada reusa la frase amable que ya existe", () => {
  expect(queEsperarDeLaPostulacion("NO_SELECCIONADA", ANOTADA)).toBe(
    applicationStatusPortalLabel("NO_SELECCIONADA"),
  );
});

it("retirada y vencida tienen su propia frase", () => {
  expect(queEsperarDeLaPostulacion("RETIRADA", ANOTADA)).toBe("Te bajaste de esta convocatoria.");
  expect(queEsperarDeLaPostulacion("VENCIDA", ANOTADA)).toBe(
    "La convocatoria se cerró sin que se armara el equipo.",
  );
});

it("un estado que no conoce cae en la etiqueta del portal, sin romper la pantalla", () => {
  expect(queEsperarDeLaPostulacion("ALGO_NUEVO", ANOTADA)).toBe(applicationStatusPortalLabel("ALGO_NUEVO"));
});

it("la fecha sale de un instante, no de una hora de reloj", () => {
  expect(queEsperarDeLaPostulacion("RECIBIDA", new Date("2026-12-10T01:00:00.000Z"))).toContain("9 dic");
});

describe("cuantoFalta", () => {
  // El evento es hora de reloj argentina; `ahora` es un instante real.
  const alas9 = (dia: string) => leerHoraLocal(`2026-12-${dia}T09:00`)!;

  it("un evento que ya empezó hoy dice «hoy», no «en 0 días»", () => {
    expect(cuantoFalta(alas9("14"), new Date("2026-12-14T15:00:00.000Z"))).toBe("hoy");
  });

  it("el de mañana dice «mañana»", () => {
    expect(cuantoFalta(alas9("15"), new Date("2026-12-14T15:00:00.000Z"))).toBe("mañana");
  });

  it("más lejos, cuenta los días", () => {
    expect(cuantoFalta(alas9("19"), new Date("2026-12-14T15:00:00.000Z"))).toBe("en 5 días");
  });

  it("cuenta por día de calendario argentino, no por horas corridas", () => {
    // 01:00 UTC del 15 es todavía el 14 a las 22 en Argentina: el evento del 15 sigue siendo «mañana».
    expect(cuantoFalta(alas9("15"), new Date("2026-12-15T01:00:00.000Z"))).toBe("mañana");
  });

  it("un evento pasado lo dice, para la columna de lo que falta entregar", () => {
    expect(cuantoFalta(alas9("08"), new Date("2026-12-14T15:00:00.000Z"))).toBe("pasó hace 6 días");
  });
});
```

- [ ] **Step 2: Correr las pruebas y ver que fallan**

Run: `cd apps/fotoffice && pnpm test lib/coverages/que-esperar.test.ts`
Expected: FAIL — el módulo no existe.

- [ ] **Step 3: Implementar las dos funciones en `lib/coverages/que-esperar.ts`**

`queEsperarDeLaPostulacion`: un `switch` sobre el estado. `EN_REVISION` devuelve lo mismo que `RECIBIDA`. La fecha sale de `fechaDeInstante` de `format.ts` — `createdAt` es un instante que estampa el sistema, no una hora que tipeó una persona (esa prueba es justamente la que lo pincha: 01:00 UTC del 10 es el 9 en Argentina).

`cuantoFalta`: la diferencia en **días de calendario**, no en horas corridas. Se saca `partesDeHoraLocal` de las dos fechas —la del evento tal cual, y `horaLocalDeAhora(ahora)` para el instante— y se comparan los días, descartando la hora. Comparar milisegundos daría «mañana» para un evento que empieza en 25 horas y «hoy» para uno que empieza en 23, que no es como habla nadie.

El comentario de cabecera tiene que decir por qué este archivo no es `states.ts`: ahí viven **etiquetas** (palabras cortas para una lista) y acá **explicaciones** (frases para quien espera una respuesta).

- [ ] **Step 4: Correr las pruebas y ver que pasan**

Run: `cd apps/fotoffice && pnpm test lib/coverages/que-esperar.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/fotoffice/lib/coverages/que-esperar.ts apps/fotoffice/lib/coverages/que-esperar.test.ts
git commit -m "Coberturas: explicarle al voluntario qué sigue después de anotarse"
```

---

## Task 4: La consulta de los eventos que vienen

**Files:**
- Modify: `apps/fotoffice/lib/coverages/repository.ts`
- Test: `apps/fotoffice/lib/coverages/lo-que-viene.test.ts` *(nuevo — prueba de barrera sobre el código fuente, como el resto del módulo; ver `que-hace-falta.test.ts` de ejemplo)*

**Interfaces:**
- Consumes: `horaLocalDeAhora` de la Tarea 1.
- Produces: `listMyUpcomingAssignments(input: { workspaceId: string; memberId: string; now: Date })`, que devuelve, ordenadas por `coverage.startsAt` ascendente: `id`, `status`, `role: { name, startsAt, endsAt, equipmentRequired }`, `coverage: { title, startsAt, endsAt, addressLine, city }`.

- [ ] **Step 1: Escribir las pruebas de barrera que fallan**

```ts
const REPO = readFileSync("lib/coverages/repository.ts", "utf8");
const consulta = bloqueDespuesDe(REPO, "function listMyUpcomingAssignments");

it("sólo trae lo que la persona aceptó, no las invitaciones sin contestar", () => {
  expect(consulta).toContain('["ACEPTADA", "CONFIRMADA"]');
  expect(consulta).not.toContain('"INVITADA"');
});

it("deja afuera los eventos que ya terminaron, comparando en hora argentina", () => {
  expect(consulta).toContain("endsAt: { gte:");
  expect(consulta).toContain("horaLocalDeAhora");
});

it("filtra por institución igual que su hermana", () => {
  expect(consulta).toContain("coverage: { workspaceId: input.workspaceId");
});

it("trae el horario propio del rol, que es el que se agenda", () => {
  expect(consulta).toMatch(/role:[\s\S]*startsAt: true[\s\S]*endsAt: true/);
});

it("la lista de invitaciones trae el plazo de respuesta", () => {
  expect(bloqueDespuesDe(REPO, "function listMyPendingAssignments")).toContain("respondBy: true");
});
```

Copiar el ayudante `bloqueDespuesDe(fuente, marca)` de `lib/coverages/que-hace-falta.test.ts`, que ya existe y está probado. **Anclar en el nombre de la función, no en la indentación**: anclar en la indentación ya hizo que una prueba de este módulo mirara la consulta equivocada.

- [ ] **Step 2: Correr las pruebas y ver que fallan**

Run: `cd apps/fotoffice && pnpm test lib/coverages/lo-que-viene.test.ts`
Expected: FAIL — `listMyUpcomingAssignments` no existe en el archivo.

- [ ] **Step 3: Implementar la consulta y los dos campos que faltan**

En `repository.ts`:

1. `listMyUpcomingAssignments`, hermana de `listMyPendingAssignments` (que está justo arriba): mismo estilo de `where`, con `status: { in: ["ACEPTADA", "CONFIRMADA"] }` y `coverage: { workspaceId: input.workspaceId, endsAt: { gte: horaLocalDeAhora(input.now) } }`.
   La comparación **tiene que** pasar por `horaLocalDeAhora`: `endsAt` guarda hora de reloj y `input.now` es un instante; compararlos crudos corre el corte tres horas. El comentario de la función lo dice, y agrega que las pestañas de la bandeja del gestor (`lib/coverages/inbox-filters.ts`) **todavía tienen ese desfase** y que arreglarlas es otra tanda — para que nadie lo "arregle" acá a medias.
2. A `listMyPendingAssignments`, agregarle `respondBy: true` al `select`.
3. A `loadMyAssignment`, agregarle `startsAt: true` y `endsAt: true` al `select` de `role`, si todavía no están (los agrega el PR 1323; si ya se fusionó, no tocar nada).

- [ ] **Step 4: Correr las pruebas, las del módulo y el aislamiento**

Run: `cd apps/fotoffice && pnpm test lib/coverages/`
Expected: PASS, **incluido `aislamiento.test.ts` sin tocarle el contador de excepciones**. Si el contador falla, la consulta nueva no está filtrando como su hermana: arreglar la consulta, no el contador.

- [ ] **Step 5: Commit**

```bash
git add apps/fotoffice/lib/coverages/repository.ts apps/fotoffice/lib/coverages/lo-que-viene.test.ts
git commit -m "Coberturas: consultar los eventos que el voluntario ya aceptó"
```

---

## Task 5: La ruta que sirve el archivo de calendario

**Files:**
- Create: `apps/fotoffice/app/portal/coberturas/asignacion/[id]/calendario/route.ts`
- Test: `apps/fotoffice/lib/coverages/calendario-con-permiso.test.ts` *(nuevo — prueba de barrera)*

**Interfaces:**
- Consumes: `armarIcsDeCobertura` y `EventoParaAgendar` (Tarea 2); `resolverEnlaceDeInvitacion({ userId, assignmentId })` de `lib/coverages/acceso-por-enlace-server.ts`; `loadMyAssignment` de `repository.ts`; `requireAuth` de `lib/auth`.
- Produces: `GET` en `/portal/coberturas/asignacion/<id>/calendario`, que responde `text/calendar; charset=utf-8` con `Content-Disposition: attachment`.

- [ ] **Step 1: Escribir las pruebas de barrera que fallan**

```ts
const RUTA = readFileSync("app/portal/coberturas/asignacion/[id]/calendario/route.ts", "utf8");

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

it("el horario del rol cae al de la cobertura cuando falta, cada punta por su lado", () => {
  expect(RUTA).toContain("role.startsAt ?? ");
  expect(RUTA).toContain("role.endsAt ?? ");
});
```

- [ ] **Step 2: Correr las pruebas y ver que fallan**

Run: `cd apps/fotoffice && pnpm test lib/coverages/calendario-con-permiso.test.ts`
Expected: FAIL — la ruta no existe.

- [ ] **Step 3: Implementar la ruta**

El orden de los controles es **el mismo que el de `app/portal/coberturas/asignacion/[id]/page.tsx`** (leer esa pantalla antes de escribir esto): `requireAuth()`, después `resolverEnlaceDeInvitacion`, después `loadMyAssignment`. Cualquier caso que la pantalla manda a `notFound()` acá es un `404` con cuerpo vacío; `SIN_ACCESO` también es `404` — una ruta no dibuja la pantalla de explicación, y decirle «no existe» a quien no tiene acceso no le revela nada.

Un cuarto control: si el estado de la asignación no está en `ASSIGNMENT_LIVE_STATUSES`, `404`. Quien dijo que no puede ir, o a quien cancelaron, no se baja el evento. Es el mismo criterio que la variable `sigueEnElEquipo` de esa pantalla.

El `EventoParaAgendar` se arma resolviendo el horario como manda el diseño: `role.startsAt ?? coverage.startsAt` y `role.endsAt ?? coverage.endsAt`. La institución sale de `enlace.institucion`. El `enlaceAsignacion` se arma con la `appUrl` de los ajustes de la institución (`loadSettings`), igual que lo hace `actions.ts` para el correo de invitación.

Nombre del archivo que se descarga: algo estable y sin datos de nadie, del estilo `cobertura.ics`.

- [ ] **Step 4: Correr las pruebas y ver que pasan**

Run: `cd apps/fotoffice && pnpm test lib/coverages/`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add "apps/fotoffice/app/portal/coberturas/asignacion/[id]/calendario/route.ts" apps/fotoffice/lib/coverages/calendario-con-permiso.test.ts
git commit -m "Coberturas: descargar el evento como archivo de calendario, con el permiso de la pantalla"
```

---

## Task 6: El portal del voluntario

**Files:**
- Create: `apps/fotoffice/components/coberturas/botones-de-calendario.tsx`
- Modify: `apps/fotoffice/app/portal/coberturas/page.tsx`
- Modify: `apps/fotoffice/app/portal/coberturas/asignacion/[id]/page.tsx`
- Test: `apps/fotoffice/lib/coverages/portal-del-voluntario.test.ts` *(nuevo — prueba de barrera)*

**Interfaces:**
- Consumes: `listMyUpcomingAssignments` (Tarea 4), `queEsperarDeLaPostulacion` y `cuantoFalta` (Tarea 3), `enlaceGoogleCalendar` (Tarea 2), `fechaHoraArgentina` / `horaArgentina` de `format.ts`.
- Produces: `<BotonesDeCalendario enlaceGoogle={string} enlaceIcs={string} />`.

- [ ] **Step 1: Escribir las pruebas de barrera que fallan**

```ts
const PORTAL = readFileSync("app/portal/coberturas/page.tsx", "utf8");

it("«Lo que viene» va antes que las invitaciones", () => {
  expect(PORTAL.indexOf("Lo que viene")).toBeGreaterThan(-1);
  expect(PORTAL.indexOf("Lo que viene")).toBeLessThan(PORTAL.indexOf("Tus invitaciones"));
});

it("no dibuja el bloque si no hay nada, como ya hace con las invitaciones", () => {
  expect(bloqueDespuesDe(PORTAL, "Lo que viene")).not.toBe("");
  expect(PORTAL).toContain("proximos.length > 0");
});

it("la invitación muestra el plazo, y no imprime nada si no lo tiene", () => {
  expect(PORTAL).toContain("Contestá antes del");
  expect(PORTAL).toContain("a.respondBy ?");
});

it("la postulación explica qué sigue, en vez de sólo el estado", () => {
  expect(PORTAL).toContain("queEsperarDeLaPostulacion");
});

it("el enlace a la asignación dice a dónde lleva", () => {
  expect(PORTAL).toContain("Ver la dirección y qué llevar");
});

it("a quien no está habilitado lo manda a la institución, no a «la coordinación»", () => {
  expect(PORTAL).toContain("Hablá con la institución");
  expect(PORTAL).not.toContain("Hablá con la coordinación");
});

it("los dos botones de calendario están en las dos pantallas", () => {
  for (const p of ["app/portal/coberturas/page.tsx", "app/portal/coberturas/asignacion/[id]/page.tsx"]) {
    expect(readFileSync(p, "utf8")).toContain("BotonesDeCalendario");
  }
});
```

- [ ] **Step 2: Correr las pruebas y ver que fallan**

Run: `cd apps/fotoffice && pnpm test lib/coverages/portal-del-voluntario.test.ts`
Expected: FAIL.

- [ ] **Step 3: Escribir `BotonesDeCalendario`**

Dos botones al lado del otro, que se apilan en pantallas angostas: «Google Calendar» (un `<a>` al enlace, que abre en una pestaña nueva) y «Mi teléfono» (un `<a download>` a la ruta de la Tarea 5). Clases del proyecto (`fo-btn fo-btn-secondary`), alto de toque. Es un componente de presentación: recibe las dos direcciones armadas y no calcula nada.

- [ ] **Step 4: Armar los cuatro bloques del portal**

En `app/portal/coberturas/page.tsx`: sumar `listMyUpcomingAssignments` al `Promise.all` que ya está, y dibujar «Lo que viene» **antes** de «Tus invitaciones», con la misma condición de no dibujarse vacío.

Cada tarjeta: cuánto falta (con `cuantoFalta` de la Tarea 3), el rol, el título de la cobertura, fecha y horario (el del rol si lo tiene), la dirección, `<BotonesDeCalendario>` y el enlace «Ver la dirección y qué llevar».

En el bloque de invitaciones, reemplazar «Te invitamos a participar y esperamos tu respuesta» por el plazo: «Contestá antes del <fecha y hora>» si está cargado; si ya pasó, «El plazo era el <fecha y hora>. Si todavía podés ir, contestá.»; si es nulo, la frase que estaba. **No se bloquea nada**: `respondBy` no se valida en ningún lado del código y es un plazo blando a propósito.

En el bloque de postulaciones, cambiar `applicationStatusPortalLabel(p.status)` por `queEsperarDeLaPostulacion(p.status, p.createdAt)`.

Cambiar «Hablá con la coordinación si querés sumarte como voluntario» por «Hablá con la institución si querés sumarte como voluntario»: el padrón es de la institución, no de un evento.

- [ ] **Step 5: Agregar los botones a la pantalla de la asignación**

En `app/portal/coberturas/asignacion/[id]/page.tsx`, poner `<BotonesDeCalendario>` debajo de los datos del evento, **sólo cuando `sigueEnElEquipo`** — la variable ya existe en esa pantalla y es la misma regla que la ruta de la Tarea 5.

- [ ] **Step 6: Correr todas las pruebas del módulo y el chequeo de tipos**

Run: `cd apps/fotoffice && pnpm test lib/coverages/ app/\(shell\)/coberturas/`
Expected: PASS.

Después, el chequeo de tipos. **Vitest no chequea tipos**: en esta misma tanda de coberturas, 697 pruebas en verde convivieron con un `TS2304` que rompió el CI. El `tsc` del monorepo completo se queda sin memoria, así que usar la receta del chequeo con Prisma reemplazado (ver `feedback_typecheck_muere_por_memoria_y_devuelve_exito` en memoria) o, si no está a mano, dejar que lo verifique el CI del PR antes de fusionar.

- [ ] **Step 7: Commit**

```bash
git add apps/fotoffice/components/coberturas/botones-de-calendario.tsx apps/fotoffice/app/portal/coberturas apps/fotoffice/lib/coverages/portal-del-voluntario.test.ts
git commit -m "Coberturas: el voluntario ve lo que viene y lo agenda en su calendario"
```

---

## Cómo se cierra

La rama se corta de `origin/main`. El PR lleva en su descripción: qué se arregló (el evento que desaparecía al aceptar), las cinco decisiones del diseño, y **un aviso explícito de que la conversión de hora es lo que hay que mirar con más atención en la revisión** — es el anti-objetivo del diseño y el único error de esta tanda que se le notaría a una persona el día del evento.
