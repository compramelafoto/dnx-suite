# FOTOFFICE · Registro docente · Tareas de fotografía con corrección por IA

Fecha: 16/12/2026. Módulo `registro-docente` de FOTOFFICE. Primer usuario: Daniel Cuart (workspace **DNX Estudio**), que da cursos y talleres de fotografía en Arte en Foco y en los talleres de oficio de la municipalidad.

## Para qué

Daniel da cursos de fotografía para adultos en varias instituciones. Cada institución inscribe y cobra; él sólo da clases. Necesita:

- tener armadas sus planificaciones, que son cursos suyos y le sirven para cualquier institución;
- que cada clase deje una **tarea**, que el alumno **entrega por el sistema** (fotos);
- que la **IA proponga la nota del 1 al 10** y una devolución, y que **él la apruebe** antes de que el alumno vea nada.

El registro docente ya tiene casi todo, hecho para Belén (Historia, secundaria): planificaciones (en producción, PR 1404), cuentas de estudiantes (PR 1399), TP con entrega en línea (PR 1403) y corrección automática (PR 1405). Los tres últimos están abiertos, en cadena, sin fusionar. Pero la corrección automática está pensada para **hojas escritas a mano**: la IA transcribe la letra y compara las respuestas con el apunte. Además, al preparar las fotos borra los metadatos, y en fotografía los **datos de toma** (tiempo, diafragma, ISO…) son justamente lo que hay que revisar.

## Objetivos

- Un TP puede ser de tipo **«Escrito»** (lo de hoy) o **«Fotografía»**.
- En un TP de fotografía:
  - el alumno sube sus fotos (JPEG, PNG o WebP; las de cámara y las exportadas de Lightroom son JPEG);
  - cada foto conserva sus **datos de toma**, que se muestran al docente y se le pasan a la IA;
  - si una foto no trae datos de toma (por ejemplo, porque pasó por WhatsApp), el alumno ve el aviso al subirla y puede escribirlos a mano;
  - el alumno puede escribir un **epígrafe** por foto («foto 1: 1/1000 s»), opcional;
  - la IA mira cada foto con sus datos, la consigna y sus pesos, y propone puntaje y comentario por consigna, la nota sugerida del 1 al 10 y una devolución general;
  - el docente revisa, ajusta y aprueba en la misma pantalla de corrección que ya existe.
- Las fotos pesadas no frenan la entrega: el límite de 8 MB por foto no puede ser un obstáculo para un fotógrafo.
- El **TP modelo** de una clase planificada también lleva el tipo, y **«Crear el TP para este curso»** desde la clase (la tarea 10 del plan de planificaciones, que esperaba a la etapa 2) funciona, copiando el tipo.

## No objetivos (por ahora)

- Entregar archivos RAW (NEF, CR3, ARW…) o HEIC sin convertir.
- Que la IA edite o retoque fotos.
- Concursos, votaciones entre alumnos o galería pública de las entregas.
- Comparar con fotos de otros alumnos o detectar plagio.
- Que la IA lea los datos de toma de una foto escrita en la imagen (marca de agua, captura de pantalla).

## Anti-objetivos (lo que lo haría un fracaso aunque funcione)

- Que el alumno vea la propuesta de la IA antes de que el docente la apruebe.
- Que llegue a la IA el nombre del alumno, su correo, la **ubicación GPS** de la foto o el número de serie de la cámara.
- Que se rompa o cambie la corrección de los TP escritos de Belén.
- Una devolución genérica o dura que no sirva para aprender. La devolución tiene que ser concreta («el fondo quedó nítido porque usaste f/11; para separarlo probá f/2,8 o alejarlo»), en tono de profesor de taller de adultos.
- Que la IA ponga nota baja porque una foto no trae datos de toma cuando la consigna no los pedía.

## Enfoques considerados

1. **Agregar un modo fotografía a la corrección que ya existe** — **elegido por Daniel**. Reusa la cola, los reintentos, el tope de costo por entrega, la pantalla de aprobación, «Volver a corregir» y el aprendizaje de las correcciones del docente. Cambia lo que se le manda a la IA y cómo se le pide que corrija.
2. **Un sistema aparte de entregas de fotos.** Descartado: duplica todo lo de las etapas 2 y 3 y quedarían dos cosas para mantener.
3. **Empezar sin IA**, con nota a mano. Descartado como plan principal (Daniel pidió IA); queda como respaldo si la IA se demora, porque la etapa 2 ya permite corregir a mano.

## Diseño

### Tipo de TP

- Campo nuevo en el TP (y en el TP modelo de la planificación): `tipo` = `ESCRITO` (por defecto, todo lo que existe) o `FOTOGRAFIA`.
- Se elige al crear el TP. No se cambia una vez que hay entregas.
- Cuando el workspace tiene materia «Fotografía» u otra cosa: no se deduce nada; el docente elige. El valor por defecto de un TP nuevo es el último tipo que usó ese docente.

### Lo que sube el alumno

- Hasta 12 fotos por entrega (como hoy).
- Se aceptan JPEG, PNG y WebP. Si el alumno elige un archivo RAW o HEIC, se le explica en una línea que lo exporte a JPEG.
- **Tamaño:** antes de subir, el navegador achica las fotos grandes (lado mayor 3000 px, JPEG de buena calidad) para que queden bajo el límite. Requisito: **los datos de toma tienen que sobrevivir** al achicado. Cómo se logra queda al constructor (leer el EXIF en el navegador antes de achicar y mandarlo aparte, o copiar el bloque EXIF al archivo nuevo).
- **Datos de toma** que se leen solos de los metadatos de cada foto y se guardan (pedido de Daniel del 16/12: «toda la información sobre la captura, no sólo parámetros sino dispositivo y características de la cámara»):
  - **La toma:** tiempo de exposición, diafragma, ISO, distancia focal y su equivalente en 35 mm, compensación de exposición, programa o modo de exposición, modo de medición, flash (si disparó y en qué modo), balance de blancos, modo de enfoque y distancia al sujeto si la cámara la anota, zoom digital, tipo de escena, fecha y hora de la toma.
  - **El dispositivo:** marca y modelo de la cámara o del celular, objetivo (marca, modelo y rango focal y de diafragma), programa con el que se editó o exportó, ancho y alto originales en píxeles, orientación y espacio de color.
  - Nunca GPS ni números de serie (del cuerpo o del objetivo) ni el nombre del dueño de la cámara: quedan fuera por privacidad, aunque vengan en el archivo.
- Si una foto no trae datos: aviso «Esta foto no tiene los datos de toma. Si la consigna los pide, escribilos» con campos para tiempo, diafragma e ISO. Lo escrito a mano queda marcado como «escrito por el alumno».
- Epígrafe opcional por foto (hasta 200 caracteres).

### Lo que ve el docente

- En la entrega y en la pantalla de corrección, cada foto se muestra grande con su ficha de datos de toma y el epígrafe.
- La propuesta de la IA (puntaje y comentario por consigna, nota sugerida, devolución general) viene precargada y editable, igual que hoy.

### La corrección con IA en modo fotografía

- Se manda: el material de la clase (si hay), la consigna general, las consignas con sus pesos, los criterios del TP, las reglas del docente, los ejemplos aprendidos y **cada foto con su número, su epígrafe y sus datos de toma** en texto.
- Las fotos se mandan achicadas como hoy (1568 px) y vueltas a codificar, sin metadatos. Los datos de toma van en texto, con los campos de la lista de arriba.
- Se le pide a la IA:
  - por cada consigna, si se cumplió, con un puntaje según su peso y un comentario concreto que cite la foto («foto 3»);
  - verificar los datos de toma cuando la consigna los pide (por ejemplo, que la serie tenga 1/1000, 1/250, 1/60 y 1/15 s) y decir si se nota el efecto buscado;
  - juzgar la técnica (exposición, foco, nitidez, movimiento) y la composición sólo según los criterios prendidos;
  - una devolución general breve, con un logro y una cosa para mejorar;
  - la nota sugerida, entera del 1 al 10, que se calcula igual que hoy a partir de los puntajes y los pesos;
  - marcar como «dudosa» una consigna que no se puede evaluar con lo entregado (por ejemplo, faltan los datos de toma y la consigna los exige).
- No hay transcripción: en modo fotografía la propuesta no lleva texto transcripto.

### Criterios del modo fotografía

Reemplazan a los del modo escrito (ortografía, vocabulario, prolijidad, fuentes externas…) cuando el TP es de fotografía. Cada uno se prende o se apaga por TP:

- ¿Cuenta la exposición y el foco? (prendido por defecto)
- ¿Cuenta la composición? (prendido)
- ¿Se exige que se vean los datos de toma pedidos? (prendido)
- ¿Cuenta la edición o el revelado? (apagado)
- ¿Cuenta la creatividad o la mirada propia? (apagado)

Los criterios generales por defecto del modo fotografía son un texto propio, que Daniel revisa, en el mismo lugar donde Belén tiene los suyos («Corrección automática»).

### Planificación y «Crear el TP para este curso»

- El TP modelo de una clase planificada lleva el tipo.
- Desde la clase, en un curso con esa planificación, el botón «Crear el TP para este curso» crea el TP en borrador con el tipo, las consignas y los pesos del modelo. El docente revisa fecha de entrega y período y publica. Es la tarea 10 del plan de planificaciones (`docs/superpowers/plans/` del 15/12), que esperaba a que la etapa 2 estuviera en `main`.
- Las copias y la biblioteca llevan el tipo del TP modelo.

### Cursos de adultos

- Un curso de taller no tiene división. Donde hoy se pide «curso y división» (alta del alumno por código, pantallas del alumno), la división se muestra sólo si el curso la tiene.
- La planificación suma un nivel **«Cursos y talleres»** además de primario, secundario y terciario.
- Un curso de taller se carga con la institución como escuela (Arte en Foco, Municipalidad), el ciclo lectivo y como «año» el nombre del nivel («Nivel inicial», «Nivel 1»). Las reglas de esa escuela: escala 1–10, sin destino «Mi Escuela» y **un solo período, «Curso completo»**. Si hoy las reglas no admiten un período único, se agrega esa opción (sin cambiar las reglas de Belén).
- Las tareas del curso profesionalizante que son documentos (planilla, texto, presupuesto) se cargan como TP **«Escrito»** y el alumno entrega capturas o fotos del documento, que la corrección escrita ya lee. Aceptar PDF en la entrega queda para más adelante.

## Decisiones tomadas después de la revisión del constructor (criterio de Claude)

1. **Dos PR.** Primero el modo fotografía, apilado sobre el PR 1405. Después, en otro PR desde `main` cuando la cadena 1399 → 1403 → 1405 esté fusionada: el tipo en el TP modelo, el nivel «Cursos y talleres» y «Crear el TP para este curso».
2. **GPS y número de serie fuera también del archivo guardado.** Al confirmar la subida, el servidor lee el original, guarda sólo los datos de toma de la lista y reemplaza el archivo por una copia sin metadatos, a la misma resolución. El navegador achica sólo si la foto pasa el límite de tamaño, así el docente ve la resolución real para juzgar foco y nitidez. Los datos de toma se leen siempre en el servidor (de una sola forma); si eso exige sumar `exifr` a FOTOFFICE, se suma revisando que no cambie otras apps. Para las fotos que el navegador achicó, el navegador lee el EXIF antes y lo manda aparte.
3. **Aprendizaje en modo fotografía.** Un ejemplo lleva consigna, epígrafe, datos de toma, puntaje y comentario del docente, sin imagen. Los ejemplos y las reglas de un TP de fotografía se buscan por docente (workspace) y tipo `FOTOGRAFIA`, sin importar el texto de la materia. Los TP escritos siguen como hoy.
5. **Lector de metadatos propio, sin `exifr`.** Sumar un paquete a una app regenera el `pnpm-lock.yaml` de todo el monorepo y ya rompió otras apps una vez. Leer los campos de la lista es leer la estructura EXIF (TIFF) de un JPEG; se escribe un lector propio y se comprueba contra `exifr` (que está instalado en el monorepo) con fotos reales de cámara y de celular.
4. **Preferencias separadas por tipo.** Los criterios y los criterios generales del modo fotografía se guardan aparte de los del modo escrito; lo de Belén no cambia.

## Restricciones

- App `apps/fotoffice`: leer `node_modules/next/dist/docs/` antes de escribir código.
- Se apoya en los PR 1399 → 1403 → 1405 (en ese orden) y en las planificaciones (en `main`). Esta construcción va **apilada sobre el PR 1405** y se fusiona después de él.
- Las migraciones se aplican a mano en producción y se registran en `_prisma_migrations`, antes del despliegue. Sólo agregan cosas (columnas con valor por defecto), para que los TP de Belén no cambien.
- Nada de dependencias nuevas sin revisar que no rompan otras apps del monorepo; `sharp` ya lo usa FOTOFFICE; `exifr` lo usan compramelafoto, fotorank y clickaton, pero no FOTOFFICE (sumarlo es una dependencia nueva para esta app).
- Pruebas con datos inventados en ramas temporales de Neon, nunca en los workspaces reales de Daniel ni de Belén.
- Todos los textos de pantalla en español rioplatense, claros para alguien que no es técnico. «Tiempo de exposición», nunca «velocidad».

## Lo que decidió Daniel

- Cada institución inscribe y cobra; se usa el registro docente, no el módulo de venta de cursos.
- La IA propone la nota y la devolución; él aprueba.
- Agregar un modo fotografía a la corrección existente.
- Las planificaciones son cursos suyos, independientes de la institución, y tiene que poder usarlas en cualquiera (ya funciona: la planificación es del docente, se engancha a cursos de distintas escuelas y se puede copiar).

## Lo que queda al constructor

- Nombres de campos y tablas, y cómo guardar los datos de toma (columnas o JSON por archivo).
- Cómo conservar el EXIF al achicar en el navegador.
- Texto exacto de las instrucciones a la IA y de los criterios generales por defecto (Daniel los revisa).
- Cómo se ve la ficha de datos de toma.
