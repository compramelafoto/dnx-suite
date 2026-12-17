# FOTOFFICE — «Materiales para traer», aviso en el panel del alumno y cuadernillo en PDF

Fecha: 17/12/2026 · Pedido de Daniel para Belén (registro docente, planificación clase por clase).

## Intención

Belén planifica clase por clase. Quiere dos cosas para sus estudiantes:

1. **Saber con tiempo qué llevar a clase.** En cada clase del plan, además del material de estudio, se agrega «Materiales para traer a clase» (cartulina, tijera, el manual…). El estudiante lo ve como **aviso en su panel** desde la clase anterior.
2. **Descargar el material de estudio** clase por clase o **todo el curso de una**, para leerlo en el celular o imprimirse el cuadernillo completo.

Para quién: los estudiantes de Belén, menores de secundaria, casi siempre con celular.

## Objetivos

- Un campo de texto nuevo en cada clase del plan: «Materiales para traer a clase».
- Un aviso automático en el panel del estudiante: «Para la próxima clase traé: …».
- Un PDF «cuadernillo» por clase y otro con el curso completo, que se descargan desde el panel del estudiante y también desde el panel de Belén.
- Cada archivo también se puede bajar suelto.

## Fuera de alcance

- Mandar el aviso a mano, por correo o por WhatsApp. Daniel: «alcanza con ese aviso».
- Un ZIP. Se descartó porque en el celular es incómodo y no sirve para imprimir de una.
- Fechas en las clases del plan. Siguen sin fecha.

## Lo que no puede pasar

- Que un estudiante vea las notas privadas de la docente (`notasPrivadas`), las notas privadas de otros estudiantes o el material de un curso que no es el suyo.
- Que el cuadernillo se corte o falle entero porque un archivo viene roto.
- Que el estudiante vea «crear mi negocio» o el panel docente. Esto ya lo garantiza la etapa de cuentas (PR 1399).

## Cómo funciona hoy

- `DocentePlanClase` tiene `titulo`, `temas`, `tarea`, `tpModelo`, `notasPrivadas` y `materiales`.
- `DocentePlanMaterial` es de tipo ARCHIVO (PDF de hasta 20 MB; JPG, PNG o WEBP de hasta 8 MB, en el R2 privado), ENLACE o REFERENCIA. Hay hasta 20 por clase.
- Un curso sigue una planificación (`DocenteCurso.planificacionId`). Cuando Belén registra una clase, anota qué clase del plan dio (`DocenteAvance`: COMPLETA, PARCIAL o SALTEADA).
- `proximaClase(clases, avances)` en `lib/registro-docente/planificacion.ts` ya calcula la primera clase que no se dio completa ni se salteó.
- El panel del estudiante es `/portal/mis-cursos` y **no está en producción**. Vive en la pila de PR 1399 (cuentas) → 1403 (TP) → 1405 (IA) → 1422 (TP de fotografía). Lista los cursos de la cuenta con `tpsDeLaCuenta(userId)`.
- La app ya tiene `pdf-lib` y `sharp`.

## Enfoques considerados

- **A) Un solo PDF «cuadernillo» (elegido por Daniel).** Portada, índice y después, clase por clase, una hoja con los datos de la clase seguida de sus PDF e imágenes. Se lee en el celular y se imprime de una. Contra: si los archivos pesan mucho, el PDF también.
- **B) ZIP con una carpeta por clase.** Descartado: en el celular cuesta abrirlo y para imprimir hay que abrir archivo por archivo.

## Diseño

### 1. Campo «Materiales para traer a clase»

- Columna nueva `DocentePlanClase.paraTraer String?`. La migración es aditiva y se aplica a mano antes del despliegue, como siempre en FOTOFFICE.
- En el editor de clase va debajo de «Tarea», con un texto de ayuda: «Lo que cada estudiante tiene que llevar (se les avisa en su panel desde la clase anterior)». Se guarda con el autoguardado de siempre.
- **Sí** se copia al copiar la planificación y al publicarla en la biblioteca. A diferencia de las notas privadas, es para los estudiantes.

### 2. Aviso en el panel del estudiante

- Por cada curso del estudiante que tenga planificación:
  - se toma `proximaClase` del curso;
  - si esa clase tiene `paraTraer`, arriba de la tarjeta del curso aparece un aviso destacado: «📌 Para la próxima clase (Clase N · título) traé: …».
- Se actualiza solo. Cuando Belén registra la clase N como COMPLETA o SALTEADA, el aviso pasa a la clase siguiente. Si la marca PARCIAL, sigue mostrando la misma clase, porque esa clase continúa.
- Antes de la primera clase, el aviso muestra lo de la Clase 1. Es útil y no molesta.
- Lo ven sólo los estudiantes vinculados a ese curso, y sólo mientras el curso no esté archivado.

### 3. Material de estudio en el panel del estudiante

- Cada curso del panel tiene un enlace «Material de estudio» que lleva a una pantalla del curso con:
  - arriba, el botón **«Descargar cuadernillo completo (PDF)»**;
  - después, las unidades y sus clases. Cada clase muestra título, temas, tarea, «para traer», sus materiales (cada archivo se baja suelto, los enlaces se abren y las referencias se leen) y el botón **«Descargar esta clase (PDF)»**.
- Se ven **todas** las clases, también las que todavía no se dieron.
- Nunca se muestran `notasPrivadas` ni `tpModelo` (el TP se entrega por su propia pantalla).
- Para ver o bajar un archivo suelto hay una ruta del estudiante que comprueba que el material pertenece a la planificación de un curso al que la cuenta está vinculada. Después firma el enlace, igual que la ruta de la docente.

### 4. El cuadernillo en PDF

Se arma en el servidor con `pdf-lib`.

- **Portada:** materia, año y división del curso, escuela, «Prof. …» (el nombre comercial del espacio) y ciclo lectivo.
- **Índice:** unidades y clases, con su página.
- **Por clase:**
  - una hoja de título con el número y el título, los temas, la tarea y «Materiales para traer»;
  - después, cada material en orden:
    - un PDF se agrega con todas sus páginas;
    - una imagen va en una página A4, ajustada sin deformarse (WEBP se convierte a JPG con `sharp`);
    - un enlace o una referencia se lista como texto en la hoja de título.
- **Archivo roto:** si un PDF no se puede leer (dañado o con clave), en su lugar va una página que dice «Este archivo no se pudo agregar al cuadernillo: bajalo aparte desde la clase», con su nombre. El resto del cuadernillo sigue igual.
- **Letra:** Helvetica de `pdf-lib`. Los caracteres que esa letra no tiene, como los emojis, se quitan del texto.
- **Por qué no se devuelve directo:** Vercel no deja que una respuesta pese más de 4,5 MB. Por eso el PDF terminado se sube al R2 privado y el estudiante va a un enlace firmado.
- **Caché:** se guarda con una huella de todo lo que entra (ids y `updatedAt` de la planificación, de las clases y de los materiales). Si ya existe, no se vuelve a armar. Cuando Belén cambia algo, la huella cambia y el próximo pedido lo arma de nuevo.
- **Tope:** si los archivos del cuadernillo completo suman más de 150 MB, no se arma y aparece este mensaje: «El cuadernillo completo es demasiado grande; bajalo clase por clase». *Decisión mía*, para no pasarnos de la memoria y del tiempo de la función. Se revisa con datos reales.
- La docente tiene los mismos dos botones en la pantalla de la planificación, que le sirven para revisar o imprimir. Ella genera el PDF de la planificación; el estudiante, el del curso. Cambia sólo la portada.

## Entrega en dos partes (decisión mía)

1. **Parte 1, desde `main`:** el campo `paraTraer`, la migración y el generador del cuadernillo (lib + ruta + botones para la docente). Puede salir ya. Belén carga lo que hay que traer y prueba el cuadernillo.
2. **Parte 2, sobre la punta de la pila del panel del estudiante (rama del PR 1422):** el aviso, la pantalla «Material de estudio» del estudiante y sus rutas de descarga. Sale cuando se fusione esa pila. Va sobre la punta, y no sobre el PR 1399, porque los PR del medio también cambian `mis-cursos/page.tsx` y si no habría conflictos.

## Lo que queda a criterio de quien construye

- El diseño visual del aviso y de la pantalla de material (seguir el estilo `fo-card` del panel).
- Los nombres de los archivos descargados (sugerido: `Cuadernillo - Historia 4.º B.pdf`, `Clase 3 - El peronismo.pdf`).
- La clave de R2 del caché (bajo el prefijo de materiales del espacio).

## Respuestas a la revisión previa (decisiones mías)

- **R2 privado:** existe en producción. Es el bucket `fotoffice-private`, con `clienteR2Privado` / `bucketR2Privado` en `lib/ficha/adjuntos-r2.ts`, y lo usa `lib/registro-docente/plan-almacen.ts`. Hay 4 adjuntos de ficha subidos desde el 20/10. El caché va ahí, con la misma forma de firmar enlaces.
- **Generación:** es síncrona. El botón muestra «Armando el cuadernillo…» mientras la ruta trabaja, con `maxDuration = 300`. Los archivos se leen de a uno, no todos juntos en memoria, y el tope de 150 MB se controla **antes** de bajar nada (sumando `tamano`). Si falla, aparece un mensaje claro y el botón deja volver a intentar.
- **Vínculo del estudiante (Parte 2):** `DocenteEstudiante.userId` (rama del PR 1399), con `bajaAt` nulo y el curso sin archivar. Un material es visible si su clase pertenece a la `planificacionId` de alguno de esos cursos. El generador de la Parte 1 recibe ya resueltos los datos de la portada y la lista de clases, para no depender de quién lo pide.
- **Aviso:** sale sólo de `proximaClase`. Si esa clase no tiene «para traer», no hay aviso, aunque la siguiente sí tenga. Es lo esperado: se avisa lo de la próxima clase y nada más.
- **Caché:** la clave incluye la portada. Para el estudiante va **por curso** (curso + huella del contenido); para la docente, por planificación. Dos cursos con la misma planificación no comparten el PDF.
