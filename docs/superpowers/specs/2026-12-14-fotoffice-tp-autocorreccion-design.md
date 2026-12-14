# FOTOFFICE · Registro docente: TP con entrega en línea y autocorrección

Fecha: 14/12/2026 · Pedido de Daniel para Belén Saldaña (espacio `ws_belen_docente`).

## Para qué

Belén da Historia en secundaria (Escuela Juan Chassaing N.° 109, 5 cursos, 185 estudiantes ya
cargados en el Registro docente). Corregir a mano los TP escritos de todos los cursos le lleva
mucho tiempo. Lo que se busca:

- que cada estudiante entregue su TP subiendo fotos de sus hojas escritas a mano;
- que el sistema transcriba y proponga la corrección, y que Belén solo revise y apruebe;
- que cada estudiante tenga su usuario y vea su historial: TP, fechas de entrega, entregas y
  correcciones;
- que Belén tenga un panorama por estudiante y por TP.

Es un **motor general**: forma parte del módulo «Registro docente» y sirve para cualquier docente
o institución de FOTOFFICE que lo encienda. Belén es el primer caso.

## Objetivos

1. Belén crea un TP con consigna, criterios por consigna, cuadernillos y fecha de entrega.
2. Cada TP tiene **un único enlace** (y su QR). El estudiante lo abre, inicia sesión y sube fotos.
3. Al entregar, el sistema transcribe y propone: **nota del 1 al 10, una devolución general y un
   comentario corto por consigna**, citando el cuadernillo cuando corresponde.
4. **Belén aprueba siempre antes** de que el estudiante vea la corrección. Puede cambiar todo.
5. Al aprobar, la nota y la devolución se guardan en el registro (`DocenteNota`): entran al
   promedio del período y a la planilla para Mi Escuela, igual que una nota cargada a mano.
6. Cada estudiante tiene cuenta (correo y contraseña, o Google) y un portal con sus cursos, TP
   pendientes con fecha, entregas y correcciones aprobadas.
7. Panorama: por estudiante (entregó, falta, tarde, notas, temas flojos) y por TP (quién entregó,
   errores que se repiten).

## No-objetivos (por ahora)

- Familias en el portal (sigue en la etapa 4 del análisis del Registro docente).
- TP grupales.
- Corregir dibujos u obras: se puede decir si cumple la consigna, pero la nota la pone la docente.
- Entrega por correo o Gmail: se descartó el 14/12.
- Mensajería entre estudiante y docente.
- Cobrar la autocorrección a otros espacios: se define después; por ahora no hay tope ni cobro.

## Anti-objetivos (sería un fracaso aunque funcione)

- Que una corrección le llegue a un estudiante sin la aprobación de la docente.
- Que un estudiante vea algo de otro, sus fotos, su nota o hasta su nombre completo.
- Que las fotos de trabajos de menores queden en una dirección pública.
- Que la IA invente lo que no pudo leer: lo dudoso se marca como dudoso.
- Que la nota aprobada quede en un lugar distinto del registro y haya que pasarla a mano.

## Restricciones

- Todo dentro del módulo `registro-docente`, en el espacio de la docente. Los datos de menores no
  se mezclan con socios ni con SOYBELUZ.
- Los estudiantes son los `DocenteEstudiante` que ya existen. No se duplica la ficha.
- La regla del proyecto es **no sumar dependencias nuevas** que puedan romper otras apps. La IA se
  llama con `fetch` directo a la API de Anthropic.
- Las fotos van al bucket **privado** `fotoffice-private` (R2). Hay que confirmar que el token de
  Vercel alcanza ese bucket: en octubre quedó sin confirmar.
- Sin entorno de prueba: FOTOFFICE va directo a producción. Las migraciones se aplican a mano, y el
  código tiene que tolerar que las tablas nuevas todavía no existan.
- `DocenteEstudiante.notaPrivada` nunca se muestra en el portal ni se le manda a la IA.
- Hora argentina en todas las fechas de entrega y en el «tarde».
- Todos los textos en español, con lenguaje inclusivo neutro («estudiantes»).

## Formas de construirlo (Approaches)

1. **Estudiantes como socios del espacio** (padrón, invitaciones y portal de socios existentes).
   Es lo más rápido, pero mezcla menores con un sistema pensado para cuotas y carnet, y deja dos
   fichas por estudiante que se pueden desincronizar.
2. **Cuentas propias del Registro docente (elegido por Daniel).** Se vincula cada
   `DocenteEstudiante` a un `User`, con invitaciones propias que copian el patrón seguro de
   `MemberInvitation` y un portal del estudiante dentro del portal existente. Es más trabajo, pero
   queda una sola ficha, la nota cae directo en el registro y sirve para cualquier docente.
3. (Descartada antes) **Sin cuentas, con código personal**: Daniel quiere usuario y contraseña con
   historial.

## Lo que decidió Daniel

- Aprobación de la docente antes de que el estudiante vea la corrección.
- Usuario y contraseña por estudiante, con historial.
- **Las dos formas de alta** a principio de año:
  - **Invitación por correo**: la docente carga el correo del estudiante y el sistema le manda
    una invitación personal.
  - **QR o código del curso**: el estudiante se registra con su propio correo y queda
    **pendiente** hasta que la docente lo confirma, eligiéndolo de su lista.
- Corrección con nota del 1 al 10, una devolución general y un comentario por consigna. La docente
  escribe qué espera en cada consigna, o el sistema se lo sugiere desde los cuadernillos y ella lo
  ajusta.
- Camino 2.
- **Autorización:** Belén tiene autorización para que los trabajos de sus estudiantes se corrijan con IA y para que los estudiantes creen su cuenta (Daniel, 14/12). No hace falta una marca de autorización por estudiante.
- Dominio **profebelen.com.ar** para el espacio de Belén. Hay que confirmar si está comprado.

## Diseño

### Datos (tablas nuevas, SQL a mano)

- **Vínculo estudiante ↔ cuenta**: `DocenteEstudianteCuenta` (estudianteId único, userId,
  vinculadoAt, origen INVITACION|CODIGO) o columnas en `DocenteEstudiante` (`userId`, `email`).
  Un mismo `User` puede estar vinculado a varios `DocenteEstudiante` (otro curso u otro año del
  mismo estudiante): el portal los agrupa.
- **Correo del estudiante**: `DocenteEstudiante.email` (opcional).
- **Invitación**: `DocenteInvitacion`, con el mismo patrón que `MemberInvitation`:
  - token con hash SHA-256 y de uso único;
  - vence a los 14 días;
  - el correo autenticado tiene que coincidir con el invitado;
  - `sentAt` y `sendFailedAt` para reenviar.
- **Código del curso**: `DocenteCursoCodigo` (cursoId, código corto, activo, venceAt) y
  `DocenteSolicitudAlta` (cursoId, userId, nombre declarado, estado PENDIENTE|CONFIRMADA|RECHAZADA,
  estudianteId al confirmar).
- **TP**: se extiende `DocenteEvaluacion` de tipo `tp` con una tabla 1:1, `DocenteTp`:
  - `consigna`, `entregaHasta` y `abierto`;
  - `slug` o token del enlace;
  - `publicadoAt`, porque los estudiantes no lo ven hasta que se publica.
- **Consignas del TP**: `DocenteTpConsigna` (tpId, orden, texto, criterio esperado, peso opcional).
- **Material de referencia**: `DocenteMaterial` (cursoId o tpId, título, archivo PDF en R2 privado,
  texto extraído para darle a la IA).
- **Entrega**: `DocenteEntrega`:
  - `tpId`, `estudianteId` y `entregadaAt`;
  - `tarde`, calculado con la hora argentina;
  - estado BORRADOR|ENTREGADA|CORRIGIENDO|PROPUESTA|APROBADA|REENTREGA_HABILITADA|ERROR.
- **Fotos de la entrega**: `DocenteEntregaArchivo` (entregaId, clave R2 privada, orden, ancho y
  alto).
- **Corrección**: `DocenteCorreccion`:
  - transcripción con las palabras dudosas marcadas;
  - por consigna: estado bien/incompleta/mal, comentario y cita del cuadernillo;
  - nota sugerida, devolución sugerida, modelo usado y costo estimado;
  - y lo que aprobó la docente: nota, devolución, comentarios, `aprobadaAt` y `aprobadaPor`.
  Al aprobar se hace un upsert en `DocenteNota` (valor, devolucion, entregaTarde).

### Flujo de la docente (panel, `/registro-docente/...`)

1. **Estudiantes del curso**: carga o pega correos, «Invitar» (de a uno o todo el curso, con tope
   por tanda como en socios), estado de cada invitación, «Reenviar».
2. **Código del curso**: activarlo, ver el QR para proyectar en clase, desactivarlo. Bandeja de
   **solicitudes pendientes**: para cada una, elige a qué estudiante de la lista corresponde, o
   rechaza.
3. **TP nuevo** (es una evaluación de tipo TP): título, período, fecha de entrega, consigna,
   consignas numeradas con su criterio y materiales. Botón «Sugerir criterios» desde los
   cuadernillos. «Publicar» deja el enlace y el QR listos para compartir.
4. **Bandeja del TP**: quién entregó, quién falta y quién entregó tarde. Cada entrega muestra las
   fotos al lado de la transcripción y la propuesta editable. «Aprobar», «Aprobar y siguiente»,
   «Volver a corregir», «Habilitar reentrega».
5. **Panorama**: del TP (errores que se repiten, distribución de notas) y del estudiante (todas
   sus entregas, sus notas y los temas que le cuestan).

### Flujo del estudiante

1. Recibe la invitación por correo, o escanea el QR del curso en clase.
2. Crea su cuenta (correo y contraseña, o Google) con las pantallas de login existentes.
3. Por invitación queda vinculado al instante. Por código, ve «Esperando que tu docente confirme».
4. **Enlace del TP**: si no tiene sesión, lo manda a iniciar sesión y vuelve. Si su cuenta no está
   vinculada a un estudiante del curso de ese TP, ve «Este TP no es de tu curso». Si está vinculada,
   ve la consigna, la fecha de entrega, el botón «Subir fotos» (varias, desde la cámara o la
   galería, reordenables) y «Entregar».
5. Mientras la corrección no esté aprobada, puede reemplazar fotos (se vuelve a corregir). Después,
   solo con una reentrega habilitada.
6. **Portal** (`/portal`, nueva sección «Mis cursos»): cursos, TP pendientes con fecha, entregados,
   corrección aprobada (nota, devolución, comentario por consigna) e historial del año.

### La corrección automática

- Arranca sola al entregar, en segundo plano (`after()` o una cola simple en base con reintento).
  Si falla, queda en ERROR con reintento automático y el botón «Volver a corregir».
- Un pedido a Claude con visión que incluye:
  - las fotos;
  - la consigna, las consignas con sus criterios y el texto de los materiales;
  - las instrucciones de devolver JSON estricto: transcripción por consigna, palabras dudosas,
    estado, comentario, cita, nota sugerida y devolución.
- No se envían nombre, DNI ni nota privada. La IA solo recibe el contenido del TP.
- El modelo y la clave (`ANTHROPIC_API_KEY`) van como variables de entorno. Se guarda el costo
  estimado de cada corrección para ver el gasto por espacio.

### Seguridad

- Las fotos y los PDF van a R2 privado y se sirven con URL firmada de corta duración, solo a la
  docente del espacio o al estudiante dueño de la entrega.
- Cada consulta del portal filtra por el `userId` de la sesión a través del vínculo. Nunca se toma
  el estudiante de un parámetro de la URL.
- Invitaciones: hash, uso único, vencimiento y coincidencia de correo (igual que en socios).
- El código del curso no da acceso a nada por sí solo: deja una solicitud pendiente.
- La lista de nombres del curso nunca se muestra al estudiante.

### Dominio

`profebelen.com.ar` se conecta con `FotofficeWorkspaceDomain` al espacio `ws_belen_docente`, igual
que soybeluz.com. Estudiantes y docente entran por ahí.

### Decisiones tomadas en la revisión (a criterio de quien diseñó; Daniel puede cambiarlas)

- **La nota vigente está en `DocenteNota`.** `DocenteCorreccion` guarda la propuesta y lo que se
  aprobó como historia. El portal muestra la nota de `DocenteNota`: si la docente la cambia después
  en la planilla, el estudiante ve la nueva. Si al aprobar ya hay una nota cargada a mano, la
  pantalla avisa y pide confirmación antes de pisarla.
- **La reentrega reemplaza la nota.** Si la docente quiere un recuperatorio formal (que promedia o
  se queda con la mejor), usa los recuperatorios que el registro ya tiene: una evaluación aparte
  con `recuperaAId`. Hay una sola entrega por TP y estudiante; las fotos anteriores se conservan
  como versiones.
- **«No entregó» no se carga solo.** Se puede entregar tarde mientras la docente no cierre el TP.
  Al cerrarlo, un botón «Marcar “no entregó” a quienes faltan» carga `NO_ENTREGO` (confirmando
  antes). Si alguien entrega después de habilitársele, la aprobación pisa ese valor.
- **Portal:** el estudiante del registro es un tipo nuevo de persona para `resolvePortalViewer`
  (junto a socio y alumno de cursos), con su propio menú «Mis cursos» y los colores del espacio
  de la docente. Si está vinculado en espacios de varias docentes, elige como hoy se elige la
  institución.
- **Estudiantes sin correo:** por ahora no se hacen cuentas creadas por la docente (usuario sin correo y contraseña inicial). Las dos formas de alta usan el correo del estudiante, que puede ser uno de Google creado en el momento. Si en la práctica muchos no pueden, se suma después como tercera forma.
- **Escala:** la IA propone sobre la `notaMaxima` de la evaluación (10 por defecto).

## Pedido de Belén (audio del 14/12/2026)

Confirma el diseño y suma o precisa lo siguiente:

- **Datos del estudiante:** cuenta con correo y contraseña, y como únicos datos personales nombre,
  apellido, curso y división. No se pide nada más (ni teléfono, ni DNI, ni fecha de nacimiento, ni
  foto, ni perfil). En el alta por código, el formulario pide apellido y nombre por separado; el
  curso y la división salen del código.
- **El TP también lleva** las *expectativas de aprendizaje* (a nivel del TP) y la *respuesta
  esperada* de cada consigna. La corrección se basa en ellas y en los cuadernillos.
- **Criterios de corrección (secundaria de Santa Fe):** escala del 1 al 10 con aprobación desde 7,
  tomada de las reglas del curso. La corrección no suma puntos sueltos ni busca palabras clave:
  valora la comprensión de los contenidos, la relación entre causas y consecuencias, el uso del
  vocabulario histórico, el aprovechamiento del cuadernillo y el proceso de aprendizaje. Estos
  criterios generales son configurables por docente o materia (Historia es el primer caso).
- **Todo lo que propone la IA es un borrador interno** (nota, devolución y comentarios). Nada se
  manda ni se muestra al estudiante sin que la docente lo revise, edite y apruebe.
- **Alertas:** cualquier propuesta con problemas de lectura o de interpretación queda marcada como
  alerta, para revisarla antes de evaluar (además de las palabras dudosas).
- **Estados visibles por TP:** quién entregó, quién falta, cuántas entregas hay, cuáles están
  pendientes de corrección y cuáles ya están revisadas y **cerradas**.
- **Organización por año y división**, según los cursos de la docente (ya lo da el Registro).
- **Resumen del curso:** dificultades que se repiten y qué contenidos conviene retomar en la clase
  siguiente (etapa 4).
- **Ir de a poco**, por etapas.

## Etapas sugeridas

1. Cuentas: correo del estudiante, invitaciones, código del curso con solicitudes, vínculo, y la
   sección «Mis cursos» del portal (vacía de TP).
2. TP y entrega: crear y publicar el TP, enlace y QR, subida de fotos a R2 privado, bandeja de la
   docente con aprobación manual sin IA (la docente escribe la nota). Esto ya sirve solo.
3. Autocorrección: materiales en PDF, la IA, la propuesta editable y «Sugerir criterios».
4. Panorama por TP y por estudiante.

## Lo que queda a criterio de quien construye

- Nombres exactos de tablas, columnas y rutas.
- Si el vínculo va en columnas de `DocenteEstudiante` o en una tabla aparte.
- El mecanismo de segundo plano (`after()`, tarea programada o cola), siempre con reintento.
- La compresión de las fotos antes de subirlas y el tamaño máximo.
- La extracción de texto de los PDF y su recorte si son muy largos.
- El diseño de las pantallas, siguiendo el estilo actual del Registro docente.
