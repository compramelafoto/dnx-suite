# FOTOFFICE · Registro docente · Planificación clase por clase y biblioteca

Fecha: 15/12/2026. Módulo `registro-docente` de FOTOFFICE. Primera usuaria: Belén Saldaña (SOYBELUZ, workspace `ws_belen_docente`), profesora de Historia de secundaria. Pensado desde el inicio para otros docentes.

## Para qué

El docente tiene que llegar a cada clase con todo armado: qué temas da, con qué material, qué tarea o TP les deja a los alumnos y sus propias notas. Hoy el registro docente sólo guarda de cada clase la fecha, si se dictó o no (paro, feriado, licencia) y la hora de llegada, para la asistencia. No hay planificación ni libro de temas (estaba anotado como «etapa posterior» en `apps/fotoffice/docs/analisis-registro-docente.md`).

Además, como lo van a usar otros docentes, una planificación buena tiene que poder pasar de un docente a otro: copiarla y adaptarla. Daniel pidió que la **biblioteca de planificaciones** esté funcionando cuando el módulo arranque con usuarios, no en una etapa posterior.

## Objetivos

- Planificar por **número de clase** (clase 1, 2, 3…), agrupadas en **unidades**. No por fecha: así un paro o un feriado no obliga a rehacer nada.
- Cada clase planificada tiene: temas, material de estudio, tarea o TP para los alumnos y notas privadas del docente.
- Una planificación se **comparte entre cursos** (Historia 4° en 4° A, 4° B y otra escuela) y cada curso **avanza a su propio ritmo** sobre la misma lista.
- Una planificación se puede **copiar** (versión aparte, independiente).
- El día de clase, al pasar lista, el docente ve la **próxima clase pendiente** de ese curso y marca «se dio completa» o «se dio en parte».
- Lo que se marcó arma solo el **libro de temas**: qué se dio en cada curso y en qué fecha real.
- **Biblioteca**: el docente publica una versión de su planificación; otros docentes la buscan por materia, año y nivel, la ven y la copian a su cuenta.

## No objetivos (por ahora)

- Calendario por fecha o proyección automática de fechas futuras («la clase 20 cae el 14/6»). Sólo se muestra «va por la clase 7 de 32».
- Diseño curricular oficial cargado de antemano (capacidades, NAP, diseños jurisdiccionales).
- Comentarios, valoraciones o ranking en la biblioteca. Se muestra sólo cuántas veces se copió.
- Que los alumnos vean la planificación. Lo que llega a los alumnos sigue siendo el TP (etapa 2) y su portal.
- Planificación sin conexión. La asistencia puede tener su propio manejo; la vista de la clase necesita conexión en esta etapa.

## Anti-objetivos (lo que lo haría un fracaso aunque funcione)

- Que un docente vea cursos, alumnos, notas o avances de otro docente. La biblioteca comparte **contenido didáctico**, nunca datos de alumnos (son menores).
- Que las **notas privadas** del docente aparezcan en la biblioteca o en una copia que se le pasa a otro.
- Que la biblioteca difunda material con derechos de terceros (páginas escaneadas de un manual de editorial).
- Que editar la planificación cambie lo que ya quedó en el libro de temas de un curso.
- Que lo publicado cambie solo mientras el autor sigue editando.

## Enfoques considerados

1. **Biblioteca en vivo**: marcar la planificación como pública; los demás ven siempre la versión actual. Más simple, pero lo que ven los demás cambia sin aviso y los errores a medio editar quedan expuestos.
2. **Biblioteca por versión publicada** — **elegido por Daniel**: «Publicar en la biblioteca» guarda una foto de ese momento («Historia 4° · versión 2027»). El autor sigue editando su planificación sin tocar lo publicado y publica una versión nueva cuando quiere. Quien copia sabe exactamente qué copia.

También se descartó planificar por fecha (Daniel eligió por número de clase, porque aguanta paros y feriados) y una planificación por curso sin compartir (Daniel eligió compartida entre cursos **y** copiable, pensando en otros docentes).

## Diseño

### Planificación

- Pertenece al **docente (workspace)**, no al curso. Datos: título («Historia 4° — 2027»), materia, año, nivel (primario / secundario / terciario), descripción opcional.
- Tiene **unidades** ordenadas (título, descripción opcional: contenidos, objetivos).
- Cada unidad tiene **clases** ordenadas. El número de clase es correlativo en toda la planificación (la clase 1 de la unidad 2 es, por ejemplo, la clase 9) y se recalcula al reordenar.
- Cada clase tiene:
  - **título** corto y **temas** (texto libre);
  - **material**: varios ítems, cada uno de tipo *archivo* (PDF o imagen, en el bucket privado R2 que ya usa el TP), *enlace* (URL) o *referencia* (texto: «Manual Kapelusz 4°, págs. 92-93»);
  - **para los alumnos**: tarea en texto libre y, opcionalmente, un **TP modelo** (título, consignas con su % de peso, sumando 100, igual que el TP de la etapa 2);
  - **notas privadas** del docente.
- El docente puede reordenar, agregar, duplicar y borrar clases y unidades.

### Copiar

- «Hacer una copia» crea una planificación nueva e independiente en la misma cuenta, con unidades, clases, temas, material (los archivos se duplican), tareas, TP modelo y notas privadas. No lleva cursos enganchados ni avance. Queda registrado de qué planificación salió.

### Cursos enganchados y avance

- Cada curso puede tener **una** planificación enganchada (opcional). Varias cursos pueden usar la misma.
- El avance es **por curso**: para cada clase planificada, el curso tiene un estado *pendiente*, *dada en parte*, *dada* o *salteada*.
- **Próxima clase** de un curso = la primera clase, en orden, que no esté *dada* ni *salteada*.
- Al pasar lista un día **dictado**, la pantalla muestra la próxima clase con sus temas, material, tarea y notas. Al terminar el docente marca:
  - **Se dio completa** → esa clase queda *dada* en esa fecha.
  - **Se dio en parte** → queda *dada en parte*, con una nota opcional de qué faltó; la próxima vez vuelve a aparecer.
  - Puede marcar más de una clase el mismo día (avanzó más rápido) o **saltear** una.
- Un día **sin clase** (paro, feriado, licencia) no mueve nada.
- Cada marca queda ligada a la clase con fecha (`DocenteClase`) y guarda una **copia del texto** de título y temas en ese momento. Así el libro de temas no cambia si después se edita la planificación.
- Se puede deshacer una marca (por si se tocó mal).

### Libro de temas

- Por curso: lista por fecha de lo que se dio (número de clase, título, temas, «completa» o «en parte» y la nota). Incluye los días sin clase con su motivo.
- Avance: «va por la clase 7 de 32», por unidad.
- Exportable para imprimir o PDF (lo que piden directivos y supervisores). El formato exacto queda al constructor, con aspecto de planilla escolar.

### TP desde la planificación

- Si la clase tiene TP modelo, desde la vista de la clase en un curso hay un botón «Crear el TP para este curso». Crea un TP de la etapa 2 (con sus consignas y pesos) para ese curso, que el docente revisa, le pone fecha de entrega y publica.
- El TP creado queda ligado a la clase planificada (para mostrar «TP creado» en vez del botón).
- El material de la clase queda disponible para la corrección con IA (etapa 3), que toma las respuestas del material.

### Biblioteca

- **Publicar**: desde su planificación el docente toca «Publicar en la biblioteca». Se guarda una **versión** (número correlativo por planificación) con una foto del contenido: unidades, clases, temas, tareas, TP modelo y el material publicable. Nunca las notas privadas.
- **Material publicable**: al publicar, para cada archivo el docente confirma si es propio o de uso libre. Si no lo confirma, el archivo no se publica y queda sólo su nombre como referencia. Los enlaces y referencias de texto se publican siempre. Los archivos publicados se **copian** a una ubicación propia de la biblioteca, para que borrar el original no rompa la versión publicada.
- **Visibilidad** de cada versión: *pública* (aparece en la biblioteca) o *sólo por enlace* (no aparece en la búsqueda; la ve quien tenga el enlace). El enlace sirve para el caso «se la paso a una colega».
- **Quién ve la biblioteca**: cualquier docente con el módulo registro docente activo en FOTOFFICE, con su sesión iniciada. No es una página abierta a internet.
- **Autor visible**: el nombre que el docente elige al publicar (puede ser su nombre o un seudónimo). Nunca correo, teléfono ni escuela.
- **Buscar**: por materia, año, nivel y texto libre. Cada ficha muestra título, autor, versión, fecha, cantidad de clases y unidades, y cuántas veces se copió.
- **Ver**: el contenido completo de la versión, en sólo lectura, antes de copiar.
- **Copiar a mi cuenta**: crea en el workspace del docente una planificación nueva, independiente, con todo el contenido de la versión (los archivos se duplican a su espacio). Registra de qué versión salió y suma uno al contador.
- **Retirar**: el autor puede retirar una versión; deja de aparecer y el enlace deja de funcionar. Las copias que otros ya hicieron no se tocan. Un superadministrador de DNX también puede retirar una versión.
- **Versión nueva**: si el autor publica otra versión, la anterior se retira de la búsqueda automáticamente (la última es la que se ve), salvo que el autor elija dejar ambas.

## Restricciones

- App `apps/fotoffice` (Next.js de versión nueva: leer `node_modules/next/dist/docs/` antes de escribir código). Esquema en `packages/db/prisma/schema.prisma`; las migraciones se aplican a mano en producción y se registran en `_prisma_migrations`.
- Archivos en el bucket privado R2 `fotoffice-private`, con URLs firmadas, como el TP de la etapa 2 (`lib/registro-docente/tp-almacen.ts`).
- Todos los textos de pantalla en español rioplatense, claros para alguien que no es técnico.
- Pruebas con datos inventados en ramas temporales de Neon, nunca en el workspace real de Belén.
- Se apoya en la etapa 2 del TP (rama `feat/registro-docente-tp-entrega`, todavía sin fusionar) para el botón «Crear el TP para este curso». Si esta construcción se adelanta, ese botón espera a que la etapa 2 esté en `main`.

## Lo que decidió Daniel

- Por número de clase, no por fecha.
- Compartida entre cursos y además copiable.
- Compartir con otros docentes por enlace que crea una copia en su cuenta, sin ver los datos del otro.
- La biblioteca entra desde el arranque del módulo.
- Biblioteca por versión publicada.

## Lo que queda al constructor

- Nombres de tablas y campos, pantallas y navegación, siguiendo lo que ya existe en `app/(shell)/registro-docente/`.
- Cómo se muestra la clase dentro de la pantalla de asistencia (panel, pestaña o pantalla aparte).
- Formato exacto del libro de temas imprimible.
- Límites de tamaño de archivos de material (proponer en el plan, en línea con los del TP).

## Decisiones tomadas en la revisión (criterio de Claude, a confirmar por Daniel)

1. **Quién ve la biblioteca**: usuarios con el módulo `registro-docente` encendido en su workspace y nivel de edición (MANAGE). Las consultas de la biblioteca nunca leen tablas de cursos, alumnos ni avance; sólo las versiones publicadas.
2. **Enlace «sólo por enlace»**: exige sesión iniciada como docente (mismo control que la biblioteca). No es una página abierta.
3. **TP desde la planificación**: crea una `DocenteEvaluacion` de tipo `tp`, con el período en curso según las reglas del curso, nota máxima 10, y su `DocenteTp` con las consignas y pesos del modelo, en borrador. El docente revisa período, fecha de entrega y consignas antes de publicar.
4. **Bucket**: `fotoffice-private` ya existe en producción (`R2_PRIVATE_BUCKET` configurado; lo usan las galerías y el TP). El material admite PDF, JPEG, PNG y WebP; claves propias bajo `registro-docente/plan/<planificacionId>/…` y `registro-docente/biblioteca/<versionId>/…`.
5. **Enganche planificación–curso**: no se exige que materia y año coincidan; se sugieren primero las que coinciden. Si el curso se archiva, su avance queda como historia (sólo lectura).
6. **Avance**: tabla aparte por (curso, clase planificada), con la marca ligada a la `DocenteClase` del día. Sólo se marca en días DICTADA. Si un día marcado se quiere cambiar a SIN_CLASE, se avisa y hay que deshacer las marcas primero.
7. **Clase borrada con avance**: se puede borrar; las marcas conservan la copia de texto (número, título y temas de ese momento). El libro de temas muestra siempre el número y el texto del momento en que se dio.
8. **Derechos del material**: se registra quién confirmó «propio o de uso libre» y cuándo. Si un superadministrador retira una versión por derechos de terceros, las copias ya hechas en otras cuentas no se tocan automáticamente; se resuelve a mano caso por caso.
9. **Espacio**: sin tope por docente al inicio. Por archivo: 20 MB para PDF, 8 MB para imágenes (como el TP). Se revisa el consumo con los primeros docentes.
