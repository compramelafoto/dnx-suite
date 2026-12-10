# Coberturas: que el voluntario no pierda su evento

**Fecha:** 2026-12-09
**Tamaño:** tanda chica (la primera de cuatro; ver «Lo que viene después»)
**Módulo:** Solicitudes y Coberturas, lado del voluntario (`/portal/coberturas`)

---

## Para qué, y por qué ahora

Hoy, cuando un voluntario acepta una invitación, **el evento desaparece de su portal**.
La lista «Tus invitaciones» consulta sólo las asignaciones en estado `INVITADA`
(`listMyPendingAssignments`, en `lib/coverages/repository.ts`), así que en cuanto contesta
que va, su asignación no figura en ninguna pantalla. El único camino de vuelta a
`/portal/coberturas/asignacion/<id>` es el correo de la invitación: ese enlace no está en
ningún menú ni en ninguna lista.

Y esa pantalla es la que tiene la dirección, el horario, qué hay que llevar y el briefing
privado. **Quien borró el correo no tiene cómo volver a mirar a qué hora era.**

Encima de eso faltaba lo que se había pedido el 09/12 y nunca se construyó: el botón para
agendar la actividad en el calendario del voluntario.

El motivo de urgencia es concreto: las primeras coberturas reales de Foto Positiva son de
este mes, hay 114 voluntarios cargados, y es voluntariado — no hay contrato que sostenga la
asistencia, sólo el recordatorio.

---

## Objetivos

1. Un voluntario que dijo que va **puede volver a su evento desde el portal**, sin el correo.
2. Puede **agendarlo** en Google Calendar o en el calendario de su teléfono.
3. Una invitación **dice hasta cuándo** se espera la respuesta, en la lista y no sólo adentro.
4. Una postulación **dice qué va a pasar después**, no sólo en qué estado está.

## No son objetivos (de esta tanda)

- El tablero del gestor y sus avisos a la ONG: tandas 2 y 3.
- La subida de fotos y la entrega automática: tanda 4, depende de la galería.
- Mostrar el teléfono o el contacto de quien gestiona el evento al voluntario. Es útil, pero
  hay que decidir de dónde sale ese dato (no hay un campo de teléfono del gestor en el
  módulo) y no bloquea nada de lo de acá.
- Los eventos ya pasados. «Lo que viene» mira hacia adelante. El lugar donde el voluntario
  vuelve a un evento que ya ocurrió es donde va a subir sus fotos, y eso es tanda 4.
- Recordatorios automáticos por correo («es mañana»). No se pidieron, y el calendario
  resuelve el olvido sin agregarle correos a nadie.

## Anti-objetivos

Lo que haría fracasar esto aunque funcione:

- **Que el evento caiga en el calendario a una hora equivocada.** Es peor que no tener el
  botón: el voluntario llega tarde confiando en el sistema.
- **Que el `.ics` se pueda bajar con sólo adivinar un id.** El archivo lleva la dirección del
  evento; es la misma información que la pantalla protege.
- **Que el plazo de respuesta trabe a alguien.** Hoy nadie valida `respondBy`, y el correo lo
  pide en tono blando. Mostrarlo como una barrera sería endurecer una regla que el producto
  decidió no tener.
- **Que aparezca una palabra de Foto Positiva en el código.** El módulo es genérico y
  multi-institución.

---

## Condiciones que no se negocian

**Las horas son hora de reloj argentina, sin zona.** `Coverage.startsAt`, `endsAt`,
`CoverageRole.startsAt`, `endsAt` y `CoverageAssignment.respondBy` son `timestamp without
time zone`: guardan los números que una persona tipeó en un `datetime-local`. Se leen y se
escriben con `lib/coverages/hora-local.ts` y se muestran con `fechaArgentina` /
`fechaHoraArgentina` de `format.ts`. **Nunca `new Date(texto)`.**

En cambio `createdAt` y `respondedAt` son instantes que estampa el sistema, en UTC: se
muestran con `fechaDeInstante` / `fechaHoraDeInstante`.

**El portal se usa en el teléfono.** Los bloques se leen en una columna, los botones tienen
alto de toque (`min-h-11`), y nada depende de pasar el mouse por encima.

**El aislamiento por institución lo pone el repositorio.** Toda consulta nueva filtra por
`workspaceId` igual que las que ya están, y `lib/coverages/aislamiento.test.ts` lo verifica.

---

## Los caminos que se consideraron

### Para el orden de las cuatro tandas

- **Portal del voluntario primero, después el tablero** ← *elegido por Daniel*. La tanda más
  chica, no depende de nada, y arregla el agujero que está haciendo daño esta semana.
- **El tablero entero de una.** Es el orden en que se pidió, pero es la tanda más pesada y su
  última columna queda a medias hasta que exista la galería.
- **La galería primero.** Lo más prolijo y lo más lejano: el tablero no aparecería en semanas.

### Para el archivo de calendario

- **Reusar `lib/turnos/ics.ts` tal cual.** Descartado: convierte con `toISOString()`, que
  trata los números del `Date` como si ya fueran UTC. Un evento de las 9:00 caería en el
  calendario a las 6:00. Es exactamente el anti-objetivo de arriba.
- **Emitir hora flotante** (`DTSTART:20261214T090000`, sin `Z` y sin `TZID`). El calendario la
  interpreta en la zona del dispositivo. Correcto mientras todos estén en Argentina, pero el
  voluntario que viaja con el teléfono en otro huso ve la hora mal, y el error es silencioso.
- **Emitir `TZID` con un bloque `VTIMEZONE`.** Exacto, pero son quince líneas más de un
  formato que algunos clientes rechazan si el bloque no está perfecto.
- **Convertir a UTC sumando el huso argentino** ← *elegido*. Argentina está fija en −03:00 y
  no usa horario de verano desde 2009, así que hora de reloj + 3 h = UTC, exacto. Se emite
  `DTSTART:20261214T120000Z`: lo entienden todos los clientes y se ve bien desde cualquier
  huso. El precio es que el −03:00 queda escrito en el código; va en una constante con su
  comentario, para que el día que Argentina vuelva al horario de verano haya un solo lugar
  que cambiar.

---

## Lo que se construye

### 1. Un bloque nuevo, primero en la pantalla: «Lo que viene»

`app/portal/coberturas/page.tsx` pasa a tener cuatro bloques, en este orden:

1. **Lo que viene** (nuevo) — los eventos a los que el voluntario dijo que va.
2. **Tus invitaciones** — con su plazo a la vista.
3. **Convocatorias abiertas** — sin cambios.
4. **Tus postulaciones** — con qué esperar.

Va primero porque es lo único de la pantalla con una obligación tomada: el voluntario se
comprometió, y lo que necesita es la hora y la dirección. Como «Tus invitaciones», **no se
muestra si está vacío**.

Lo trae una consulta nueva, `listMyUpcomingAssignments`, hermana de
`listMyPendingAssignments`:

- asignaciones del voluntario en estado **`ACEPTADA` o `CONFIRMADA`** (dijo que sí; los dos
  son momentos distintos del mismo vínculo, ver el comentario de `ASSIGNMENT_STATUSES`),
- cuya **cobertura todavía no terminó** (`coverage.endsAt >= ahora`),
- ordenadas por fecha de la cobertura, la más próxima primero,
- filtrada por `workspaceId` de la misma forma que `listMyPendingAssignments`, para que
  `aislamiento.test.ts` siga pasando.

Trae además lo que hace falta para el calendario y para la tarjeta: título de la cobertura,
`startsAt`, `endsAt`, ciudad, dirección, nombre del rol y el horario propio del rol
(`role.startsAt` / `role.endsAt`, que existen desde la tanda del horario por rol).

Cada tarjeta muestra: cuánto falta («en 5 días»), el rol, el título de la cobertura, la fecha
y el horario, la dirección, los dos botones de calendario, y un enlace a
`/portal/coberturas/asignacion/<id>` con el texto **«Ver la dirección y qué llevar»** — que
dice a dónde lleva, en vez de «Ver detalles».

### 2. El calendario: dos botones

Van en la tarjeta de «Lo que viene» **y también** en la pantalla de la asignación, que es
donde cae quien abre el correo.

**Qué evento se agenda:** el horario propio del rol si lo tiene cargado, y si no el de la
cobertura. El voluntario va por su rol, no por el tramo completo del evento.

**Un módulo puro nuevo, `lib/coverages/calendario.ts`**, con dos funciones y sin Prisma:

- `enlaceGoogleCalendar(evento)` → la dirección de
  `calendar.google.com/calendar/render?action=TEMPLATE&…`, con las fechas en UTC.
- `armarIcsDeCobertura(evento)` → el texto del `.ics`, con las fechas en UTC.

El `.ics` lleva:

- `SUMMARY`: `<título de la cobertura> — <nombre de la institución>`. La institución va en el
  título porque en un calendario lleno «Maratón solidaria» sola no dice de dónde salió.
- `LOCATION`: la dirección, y la ciudad si no está incluida.
- `DESCRIPTION`: el rol, el horario, qué hay que llevar, y el enlace a la pantalla de la
  asignación.
- `UID`: estable por asignación (`cobertura-<assignmentId>@<host>`), para que bajarlo dos
  veces **actualice** el evento en vez de duplicarlo.
- `SEQUENCE: 0`. Mantener la secuencia al día cuando el gestor mueve la fecha es un problema
  aparte y no entra acá.

**Una decisión de privacidad: el briefing privado no va en ninguno de los dos.** El
`privateBriefing` tiene el teléfono de emergencia y el contacto del día — datos de terceros
que el propio módulo define como «lo ve solamente quien está en el equipo», y que hoy se
muestran en una sola pantalla y en ningún otro lado. Un evento de calendario no es ese lugar:
en cuanto el voluntario lo importa a un calendario de Google o de iCloud, el texto queda en
los servidores de esa empresa, así que el argumento de «el `.ics` sale de nuestro servidor» no
se sostiene una vez importado. En su lugar va el enlace a la pantalla de la asignación, que
está a un toque y sí controla quién mira.

Lo que sí difiere entre los dos botones: el `.ics` lleva el rol, el horario y qué hay que
llevar, para que la entrada del calendario sirva sin conexión; el enlace de Google lleva sólo
título, fechas y dirección, porque todo lo que va en sus parámetros viaja a Google al apretar.
Y es siempre el voluntario el que aprieta: no se le pide nada a Google sin que haya hecho clic.

**La ruta del archivo:** `app/portal/coberturas/asignacion/[id]/calendario/route.ts`, que
devuelve `text/calendar` con `Content-Disposition: attachment`. **Usa exactamente el mismo
control de acceso que la pantalla de la asignación** (`lib/coverages/acceso-por-enlace-server.ts`).
Sin eso, un id de asignación sería suficiente para bajarse la dirección de una actividad
ajena.

### 3. El plazo de la invitación, a la vista

En la lista «Tus invitaciones», donde hoy dice «Te invitamos a participar y esperamos tu
respuesta», va el plazo: **«Contestá antes del jue 11, 20:00»**.

Si el plazo ya pasó, **no se bloquea nada** —nadie valida `respondBy` y el producto decidió
que fuera blando— pero el texto lo dice sin prometer de más: **«El plazo era el jue 11 a las
20:00. Si todavía podés ir, contestá.»** No dice «todavía sirve», porque puede que el equipo
ya esté completo y eso no lo sabe esta pantalla.

El plazo es hora de reloj: se muestra con `fechaHoraArgentina`.

### 4. «Tus postulaciones» dice qué esperar

Un módulo puro nuevo, `lib/coverages/que-esperar.ts`, con una función
`queEsperarDeLaPostulacion(status, anotadaEl)` que devuelve la frase. Va aparte de `states.ts`
porque `states.ts` tiene etiquetas —palabras cortas para una lista— y esto son explicaciones.

- `RECIBIDA`, `EN_REVISION`: «Te anotaste el 9 dic. Cuando se arme el equipo te avisamos por
  correo.»
- `PRESELECCIONADA`: «Te tienen en cuenta. Cuando se arme el equipo te avisamos por correo.»
- `SELECCIONADA`: «Quedaste. Los detalles están arriba, en «Lo que viene».»
- `NO_SELECCIONADA`: se deja la frase que ya existe en `APPLICATION_STATUS_PORTAL_LABELS`
  («Esta vez no hizo falta. Gracias por anotarte.»), que está bien escrita y ya tiene prueba.
- `RETIRADA`: «Te bajaste de esta convocatoria.»
- `VENCIDA`: «La convocatoria se cerró sin que se armara el equipo.»

La fecha en que se anotó sale de `createdAt`, que es un **instante**: se muestra con
`fechaDeInstante`, no con `fechaArgentina`.

### 5. Una palabra que cambia

El mensaje de quien no tiene perfil habilitado dice «Hablá con la coordinación si querés
sumarte como voluntario». Desde el 09/12 esa persona se llama **gestor del evento**, pero
este caso no es de un evento: es el padrón de la institución. Queda **«Hablá con la
institución si querés sumarte como voluntario»**, que es de quien depende el padrón.

---

## Cómo se prueba

- **Los dos módulos puros**, con pruebas unitarias: que las 9:00 argentinas salgan
  `120000Z`; que un evento sin hora de fin use el horario de la cobertura; que el enlace de
  Google **no** contenga el briefing privado; que cada estado de postulación tenga su frase.
- **Pruebas de barrera sobre el código fuente**, como el resto del módulo: que la ruta del
  `.ics` llame al control de acceso; que «Lo que viene» se dibuje antes de «Tus
  invitaciones»; que la consulta nueva filtre por institución.
- `aislamiento.test.ts` tiene que seguir pasando sin subirle el contador de excepciones: la
  consulta nueva filtra por institución como su hermana.

---

## Lo que queda a criterio de quien lo construya

- Cómo se escribe «en 5 días» / «mañana» / «hoy» (si ya hay un helper en el módulo, se usa
  ése antes de escribir otro).
- El orden exacto de las líneas dentro de la tarjeta, mientras el rol y el horario queden
  arriba y la dirección legible.
- Si los dos botones de calendario van lado a lado o uno debajo del otro en pantallas muy
  angostas.

---

## Lo que viene después (decidido, no de esta tanda)

Para que la próxima sesión no vuelva a discutirlo:

**Tanda 2 — El tablero del gestor.** Seis columnas: Nuevas · En evaluación · Buscando
voluntarios · Equipo confirmado · Hecha, falta entregar · Entregada. Una tarjeta por
solicitud, que viaja de punta a punta. «Esperando un dato» y «venció sin equipo» son **marcas
en la tarjeta**, no columnas. Rechazadas, canceladas y cerradas van en una **franja de
archivo**, no en columna (son 65 de 67 pedidos). El color dice sólo una cosa: el tiempo —rojo
si la fecha se viene encima, ámbar si algo espera desde hace días. Arrastre con `@dnd-kit`,
que ya es dependencia; el patrón a copiar es `components/admin/soporte/TableroReclamos.tsx`
de CLF (mueve al instante, vuelve si el servidor rechaza, `TouchSensor` con retardo para el
teléfono). **Tres columnas no pueden ser arrastre silencioso**: «buscando voluntarios» obliga
a generar la cobertura, «no la tomamos» a escribir el motivo, «entregada» a saber dónde están
las fotos. Falta construir las etapas `REALIZADA` y `ENTREGADA`: las transiciones existen en
`transitions.ts` pero **ninguna pantalla las dispara hoy**.

Dos pedidos de Daniel del 09/12 para esa tanda:

- **El clic en una tarjeta abre el detalle en un panel lateral**, sin salir del tablero. **No
  se construye una ventana nueva:** se reusa `components/ficha/panel-deslizante.tsx`, que ya
  está en producción en Consultas, Proyectos y Pedidos desde el 04/12 (PR 1252 y 1254) y se
  escribió justamente para esto — su propio comentario dice «sin salir del tablero» y «tocar
  otra tarjeta cambia el panel». Trae gratis: Esc y «Cerrar» vuelven con los filtros puestos,
  «Abrir completa» va a la página de siempre, ↑/↓ pasan a la tarjeta anterior o siguiente, y
  en el teléfono ocupa la pantalla entera. Funciona con `?ver=<id>` y la misma página dibujada
  con `?vista=panel`. **Lo único que falta** es dar de alta la entidad `cobertura` en
  `lib/entidades/colores.ts` (hoy están cliente, consulta, cotización, pedido, contrato,
  proyecto, galería, agenda, cobrado y por cobrar) con su variable de color en `globals.css`.
  Ojo: el panel hoy se activa desde el motor `lib/listado`; el tablero no es una tabla de ese
  motor, así que usa el componente directo.
- **La estética de las columnas tiene que estar a la altura**, y todo entendible sin que
  nadie lo explique. Eso se diseña con mockups antes de construir, como el resto de la mejora
  de UX/UI de FOTOFFICE (ver `project_fotoffice_panel_lateral_tablero` en memoria: «cada
  pantalla con diseño corto aprobado antes de construir»).

**Tanda 3 — Los avisos a la ONG.** Tres correos, no cinco: la tomamos / ya hay voluntarios
confirmados (con nombres, datos y el teléfono de quien gestiona) / fotos entregadas. El
rechazo sigue con su correo aparte. Y la pantalla de seguimiento (`/sc/[token]`), que hoy
muestra una sola palabra de estado, pasa a mostrar **las cinco etapas con la actual marcada**,
para que la ONG pueda mirar cuando quiera sin esperar un correo. La tarjeta del tablero le
dice al gestor qué etapa está viendo la ONG.

**Tanda 4 — La entrega.** La ficha **no se arrastra a «Entregada»: avanza sola** cuando la
galería del evento queda lista, y ahí sale el correo a la ONG. El disparador es **«lista para
la ONG» _o_ «aprobada»**, las dos: en el diseño de SmugMug el voluntario elige si publica
directo o pide el visto bueno, y un disparador que exigiera sólo la aprobación dejaría
colgados para siempre los eventos de los que publican solos. Con varios voluntarios en un
mismo evento, se entrega **cuando terminaron todos** (decisión de Daniel), con la salida de
que el gestor pueda forzar la entrega a mano cuando alguien nunca sube. Mientras la galería no
exista, la última columna acepta pegar un enlace a mano — y eso no es un parche temporal: 179
eventos del histórico no tienen álbum, y siempre va a haber una ONG a la que las fotos le
llegan por Drive. El enganche ya está en el modelo: `CoverageDeliverable` de tipo `GALERIA`
tiene `status`, `url`, `approvedByUserId`, `approvedAt` y `reviewNotes`, y **todavía no lo usa
ninguna línea de código**.
