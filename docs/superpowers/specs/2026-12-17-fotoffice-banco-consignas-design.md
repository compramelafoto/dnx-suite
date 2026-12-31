# Banco de consignas, documentos imprimibles y pruebas en papel o en línea — diseño

**Módulo:** registro docente de FOTOFFICE (`registro-docente`).
**Fecha:** 17/12/2026.
**Pedido por:** Daniel. Las ideas vienen de las notas de Belén Saldaña (SOYBELUZ, docente de Historia en secundaria, workspace `ws_belen_docente`).
**Se apoya en:** la planificación (en producción, PR 1404), las cuentas de estudiantes (etapa 1, PR 1399), la entrega de TP (etapa 2, PR 1403) y la corrección automática (etapa 3, PR 1405).

## 1. Para qué

Hoy una docente arma sus pruebas, recuperatorios, guías y cuadernillos en Word. Los imprime y los corrige a mano. Las preguntas se pierden de un año a otro o quedan sueltas en archivos. En FOTOFFICE las consignas solo viven dentro de cada TP.

Belén pidió, con sus palabras:

1. Crear consignas y preguntas, guardarlas y asociarlas a una unidad o clase.
2. Crear TP con varias consignas y criterios de evaluación.
3. Preparar evaluaciones escritas, recuperatorios y actividades de integración.
4. Reutilizar y editar actividades de años anteriores.
5. Generar documentos imprimibles en PDF con formato escolar.
6. Además, algo que le parece fundamental: crear varias versiones de una misma evaluación, por ejemplo A y B, con las preguntas en otro orden.

También pidió que los «recursos pedagógicos» (actividades, TP, evaluaciones y material de estudio) sean una sección propia de cada planificación.

Daniel agregó:
- varias preguntas pueden usar **el mismo material de estudio**, y la corrección automática tiene que tenerlo en cuenta;
- las preguntas pueden ser de **desarrollo**, de **opción múltiple** y de **verdadero/falso**;
- los estudiantes responden **en papel** (y la hoja se fotografía) **y también en línea**.

**Qué es un éxito:** Belén escribe cada pregunta una sola vez. Arma una prueba en pocos minutos e imprime las versiones A y B con formato escolar. Después saca fotos de las hojas o deja que respondan en línea. Recibe las notas propuestas en la planilla sin cargar nada dos veces. Al año siguiente copia la planificación y tiene todo.

## 2. Qué incluye y qué no

**Incluye:**
- Banco de consignas por planificación, asociadas a unidad y, si se quiere, a una clase.
- Tres tipos de pregunta: desarrollo, opción múltiple y verdadero/falso.
- Material de estudio por unidad, compartido entre preguntas.
- Sección «Recursos» de la planificación, ordenada por unidad y por tipo.
- Documentos armados desde el banco: TP, prueba escrita, recuperatorio, integradora, guía y cuadernillo.
- PDF con formato escolar, para estudiantes y con la clave para la docente.
- Versiones A y B (hasta cuatro).
- Llevar un documento a un curso como evaluación con nota.
- Respuesta en papel con foto y respuesta en línea.
- Corrección: opción múltiple y verdadero/falso contra la clave; desarrollo con la corrección automática de la etapa 3.

**No incluye (proyectos aparte, después de este):**
- TP grupales. Ya decidido: grupos por TP, una entrega por grupo, solo nota grupal, sin coevaluación.
- Digitalizador de trabajos sin corrección.
- Otros tipos de pregunta: unir con flechas, completar, ordenar.
- Que la IA invente preguntas.
- Bloqueo del celular o control antitrampa en las pruebas en línea.
- Pasar a este formato los «TP modelo» viejos de la planificación. Siguen funcionando como hoy.

**Lo que haría que esto fracase aunque funcione:**
- Que corregir una pregunta en el banco cambie una prueba ya tomada.
- Que la clave de respuestas llegue al navegador de un estudiante antes de tiempo.
- Que la IA decida el puntaje de una pregunta de opción múltiple o de verdadero/falso. La IA puede **leer** la marca en la foto, pero la comparación con la clave la hace el sistema.
- Que el código de la hoja impresa revele quién es el estudiante.
- Que un estudiante vea la nota antes de que la docente la apruebe.
- Que una prueba de 4 preguntas sobre el mismo cuadernillo mande ese cuadernillo cuatro veces a la IA.

## 3. Restricciones

- **Datos de menores.** Rige lo mismo que en las etapas 1 a 3:
  - a la IA nunca le llegan el nombre, el DNI, la nota privada ni los identificadores del estudiante;
  - los archivos van al bucket privado de R2;
  - los ejemplos usan «[nombre]».
- **Base de datos.** Las migraciones se escriben a mano y se aplican antes del deploy, con `migrate resolve`. Se prueban solo en ramas temporales de Neon y después se borran. No se inventan estudiantes en el workspace real de Belén.
- **Dependencias.** `apps/fotoffice` ya trae `pdf-lib` y `qrcode`. Para leer el QR desde una foto hace falta una librería de lectura. Si se agrega una, va solo en `apps/fotoffice`, y hay que comprobar que el lockfile no rompa la construcción de las otras apps.
- **Costo.** Rige el tope de US$ 0,50 por entrega de la etapa 3. Responder en línea las de opción múltiple y verdadero/falso no usa IA.
- **Base del código.** Se construye sobre la rama de la etapa 3 (`feat/registro-docente-tp-ia`), mezclada con `main`. Antes de publicar esto tienen que estar en producción las etapas 1, 2 y 3.
- **Textos de pantalla.** En español rioplatense, claros para una persona que no es programadora.

## 4. Enfoques considerados

- **A. Un sistema de pruebas nuevo y aparte del TP.** Más simple al principio. Pero duplica la entrega, la bandeja, la corrección automática, la devolución y el pase de notas a la planilla. **Descartado.**
- **B. Las pruebas apuntan a las preguntas vivas del banco.** Si se corrige una pregunta en marzo, cambia la prueba que se tomó en noviembre, que ya tiene notas. **Descartado.**
- **C. El banco es el molde y cada documento llevado a un curso guarda su propia copia (elegido por Daniel).** Mientras el documento está en la planificación, apunta al banco. Cuando se lleva a un curso, se congela una copia: preguntas, puntajes, clave y material. Esa copia se monta sobre el TP de las etapas 2 y 3, que suma tipo de documento, tipo de pregunta, versiones y forma de responder. Así se reutilizan la entrega, la bandeja, la corrección automática, la devolución y la nota en la planilla.

## 5. Cómo funciona

### 5.1 Banco de consignas

**Dónde vive.** Cada consigna pertenece a una **planificación** y a una **unidad** de esa planificación. Opcionalmente también a una **clase** de esa unidad.

**Cómo se reutiliza:**
- «Hacer una copia» de la planificación copia sus consignas, con materiales y clave.
- Publicar en la biblioteca incluye las consignas. Copiar desde la biblioteca las trae.
- «Traer de otra planificación» copia consignas sueltas de otra planificación propia. Es una copia independiente, no un enlace.

**Datos de cada consigna:**
- **Tipo:** desarrollo, opción múltiple o verdadero/falso.
- **Enunciado:** texto con párrafos. Por ahora sin imágenes dentro del enunciado. Si hace falta una imagen, va como material.
- **Opción múltiple:** de 2 a 6 opciones de texto y exactamente **una correcta**.
- **Verdadero/falso:** una afirmación y si es verdadera o falsa. Opcionalmente, «pedir que justifique si es falsa», con su propio puntaje y su respuesta esperada. Por ejemplo: 1 punto la marca y 1 la justificación.
- **Desarrollo:** respuesta esperada (opcional) y cantidad de renglones para responder en papel (6 por defecto).
- **Puntaje sugerido** en puntos (por ejemplo 2). Se puede cambiar en cada documento.
- **Temas:** texto libre corto, para buscar.
- **Material:** cero, uno o varios materiales de la planificación (ver 5.2). Cada enlace puede llevar «dónde está la respuesta», en texto libre («págs. 40-42», «el cuadro del punto 3»).
- **Archivada:** deja de aparecer al armar documentos, pero los documentos que ya la usan no cambian.

**Pantalla del banco** (dentro de la planificación):
- lista de consignas agrupadas por unidad, con filtro por tipo, por clase y por texto;
- botón «Nueva consigna»;
- cada fila muestra tipo, comienzo del enunciado, puntaje y cuántos documentos la usan.

### 5.2 Material compartido y sección «Recursos»

**Material por unidad.** Hoy cada material pertenece a una clase (`DocentePlanMaterial`). Ahora un material también puede pertenecer **solo a la unidad**, sin clase. Ejemplos: el cuadernillo de la unidad o el capítulo del manual. Los tipos son los mismos de hoy: archivo, enlace o referencia.

**Varias consignas, un mismo material.** Una consigna **apunta** a materiales que ya existen, de su unidad o de cualquier clase de su planificación. No guarda una copia propia. Cuatro preguntas pueden apuntar al mismo cuadernillo.

**Sección «Recursos» de la planificación.** Es una pestaña nueva que junta todo por unidad:
- **Material de estudio:** los de la unidad y los de sus clases.
- **Actividades y consignas:** las del banco.
- **Trabajos prácticos.**
- **Evaluaciones:** pruebas, recuperatorios e integradoras.
- **Guías y cuadernillos.**

Desde ahí se crea cualquiera de esas cosas.

### 5.3 Documentos

**Qué es.** Un documento se arma en la planificación, dentro de una unidad, o «de toda la planificación» si es una integradora que abarca varias. Tiene:
- **tipo:** TP, prueba escrita, recuperatorio, integradora, guía o cuadernillo;
- **título;**
- **instrucciones generales** (opcional);
- la **lista ordenada de consignas elegidas del banco**, con su puntaje en este documento;
- en guías y cuadernillos, además, **bloques de texto libre** entre consignas. Por ejemplo, una introducción o un fragmento para leer.

**Cómo se arma.** Se eligen consignas del banco con filtros, se ordenan arrastrando y se ajusta el puntaje. Desde el armado también se puede escribir una consigna nueva: queda guardada en el banco.

**Mientras está en la planificación,** el documento apunta al banco: si se mejora una consigna, el documento la muestra mejorada.

**Guías y cuadernillos** no llevan nota: se imprimen desde la planificación y listo.

**TP, pruebas, recuperatorios e integradoras** se pueden imprimir desde la planificación en versión «en blanco», o **llevar a un curso** (5.5).

**Material del documento.** Es la unión, **sin repetir**, de los materiales de todas sus consignas. Se muestra en el armado con el tamaño total.

### 5.4 PDF con formato escolar

Se genera en el servidor con `pdf-lib`, en hoja A4.

**Encabezado** (en la primera hoja):
- escuela y número;
- curso y división;
- materia;
- docente;
- fecha;
- tipo de documento y título;
- «Nombre y apellido» con renglón, o el nombre impreso si la hoja es personalizada;
- versión («Versión B»);
- un recuadro para la nota.

Si la escuela tiene logo, va en el encabezado. Hoy `DocenteEscuela` no guarda logo: se agrega un campo opcional y la carga en la ficha de la escuela.

**Cuerpo:**
- consignas numeradas, con el puntaje al lado («(2 puntos)»);
- opción múltiple: opciones con letra (a, b, c…) y un círculo para marcar;
- verdadero/falso: «V» y «F» con un círculo cada uno, y renglones si pide justificar;
- desarrollo: los renglones indicados.

**Pie:** «Hoja 1 de 3» y, en las hojas para corregir automáticamente, el código de la hoja (5.6).

**Clave para la docente:** un PDF aparte, por versión, con las respuestas correctas marcadas y las respuestas esperadas de desarrollo.

**Guías y cuadernillos:** sin recuadro de nota, sin código y sin versiones. Se pueden imprimir con o sin respuestas.

### 5.5 Llevar un documento a un curso

**«Usar en un curso»** (TP, prueba, recuperatorio o integradora) crea:
- la `DocenteEvaluacion` del curso, con el tipo que corresponda: `tp` para TP, `escrito` para prueba, recuperatorio e integradora; en el recuperatorio, `recuperaAId` apunta a la evaluación que recupera;
- su `DocenteTp`, con una **copia congelada** de:
  - las consignas (enunciado, tipo, opciones, cuál es correcta, respuesta esperada, renglones, puntaje);
  - la ubicación de la respuesta en el material;
  - el material sin repetir, copiado a `DocenteMaterial` del TP con el mismo tope de 14 MB de la etapa 3. Si se pasa, la pantalla pide sacar material antes de continuar.

**Antes de publicar, la docente revisa:**
- período;
- fecha;
- **cantidad de versiones** (1 a 4; 2 si elige «A y B»);
- **forma de responder:** en papel, en línea o las dos;
- si se corrige con IA (como en la etapa 3).

Desde ese momento, editar el banco **no toca** esta copia. Mientras nadie haya entregado, la copia se puede editar en el curso como cualquier TP de la etapa 2.

**Puntaje y nota.** Los documentos nuevos se puntúan **en puntos**. La nota sugerida es:

> puntos obtenidos ÷ puntos totales × nota máxima de la evaluación

Los TP de la etapa 2 que reparten porcentajes que suman 100 siguen funcionando igual. El sistema tiene que admitir los dos modos.

### 5.6 Versiones A, B…

**Cómo se arman:**
- La versión A tiene el orden del documento.
- Las demás se generan mezclando el orden de las consignas y el de las opciones de cada pregunta de opción múltiple. Verdadero/falso no se mezcla.
- La mezcla usa una semilla guardada, así cada versión sale siempre igual.
- La docente puede regenerar la mezcla mientras nadie haya entregado.

**Qué versión le toca a cada estudiante.** Se reparten en el orden del padrón: A, B, A, B… Así dos compañeros que se sientan cerca suelen tener versiones distintas. La docente puede cambiar la versión de cada uno antes de imprimir.

**Cada entrega guarda su versión.** La corrección usa el orden y la clave de esa versión. La devolución al estudiante muestra las consignas en su orden.

### 5.7 Responder en papel

**Hojas personalizadas (lo normal).** «Imprimir para el curso» genera un solo PDF con las hojas de cada estudiante, una tras otra. Cada hoja lleva:
- el nombre impreso;
- su versión;
- un **QR chico con un código opaco** (más el mismo código en texto corto), que identifica la entrega (TP + estudiante + versión) y el número de hoja.

El código no contiene ni deja deducir el nombre, el DNI ni el id. Se genera al azar y se guarda en la base.

**El nombre impreso nunca llega a la IA.** El nombre va solo en un recuadro fijo del encabezado de la primera hoja. Antes de mandar la foto a la corrección, el servidor tapa ese recuadro con `sharp` (ya está en `apps/fotoffice`). Ubica el recuadro gracias a la posición del QR y a marcas en las esquinas de la hoja. Si no puede ubicarlo con seguridad, la foto **no** se manda a la IA: queda para que la docente la revise. Si el estudiante escribe su nombre a mano en otro lugar, rige la regla de la etapa 3: la IA no lo transcribe y escribe «[nombre]».

**Quiénes rinden.** Antes de imprimir, la docente marca quiénes rinden. Por defecto rinde todo el padrón, salvo en el recuperatorio, donde quedan marcados los que no aprobaron la evaluación de `recuperaAId` según las reglas del curso. La docente puede agregar o sacar estudiantes. Solo los que rinden tienen entrega, hoja y versión: las versiones se alternan dentro de ese grupo. Los demás no tienen entrega y no aparecen como «falta entregar». La docente puede sumar a alguien más tarde, por ejemplo a un ausente que rinde otro día.

**Qué ve el estudiante en su cuenta.** En una prueba en papel, las consignas **no** se muestran en la cuenta antes de rendir. Si la docente permite que cada estudiante suba su propia foto, la cuenta muestra solo «Subí las fotos de tu hoja», desde que la docente abre la recepción. Las consignas aparecen recién con la devolución aprobada. En un TP sigue como en la etapa 2: se ven al publicarlo.

**Hojas en blanco por versión** (opción). Sirven si se suma un estudiante o se pierde una hoja: llevan un código por versión y no por estudiante, y la docente elige a quién pertenece al subirla.

**Subir las fotos.** En la pantalla de entregas del TP hay un botón «Subir hojas del curso». La docente saca fotos de todas las hojas, en cualquier orden, y las sube juntas. Por cada foto el sistema:
1. Lee el QR. Si no puede, la foto queda en «Sin asignar» y la docente elige el estudiante y la hoja.
2. Junta las hojas del mismo estudiante en su entrega, en orden.
3. Cuando la entrega tiene todas sus hojas, la marca como entregada (con `entregadaAt`) y la manda a corregir.

**El estudiante también puede subir su propia foto** desde su cuenta, como en la etapa 2. El QR igual identifica la versión.

**Lectura de las marcas.** Para opción múltiple y verdadero/falso, la IA **solo transcribe** qué opción aparece marcada en cada pregunta, en el mismo pedido en que transcribe el desarrollo. Una marca dudosa, doble o en blanco se informa como tal y **no suma**: queda señalada para que la docente la revise. La comparación con la clave la hace el sistema, nunca la IA. A la IA no se le manda la clave de las de opción múltiple ni de verdadero/falso.

### 5.8 Responder en línea

**Apertura y cierre.** La docente abre la prueba a mano, o le pone un horario de apertura y uno de cierre (fecha y hora, en hora argentina). Fuera de ese horario no se puede responder.

**Cómo responde el estudiante.** Desde su cuenta (etapa 1) ve las consignas **en el orden de su versión**:
- opción múltiple y verdadero/falso: toca la opción;
- desarrollo: escribe en un cuadro de texto o, si la docente lo permite, sube una foto de su hoja.

Todo se guarda solo, mientras responde. «Entregar» cierra la entrega. Si se cumple el horario de cierre, se entrega lo que haya.

**La clave nunca va al navegador.** La corrección de opción múltiple y verdadero/falso se hace en el servidor al entregar y es gratis. El desarrollo en texto va a la corrección automática de la etapa 3, que con texto en lugar de fotos sale más barata.

**«Las dos formas».** El mismo TP acepta las dos: unos responden en línea y otros en papel. Cada estudiante tiene una sola entrega. Si ya entregó por una vía, la otra queda cerrada salvo que la docente habilite una reentrega.

### 5.9 Corrección y nota

**Por tipo de pregunta:**
- **Opción múltiple y verdadero/falso:** puntaje completo si coincide con la clave; 0 si no coincide, está en blanco o es dudosa. La docente puede cambiar cualquier puntaje.
- **Justificación de un falso:** tiene su propio puntaje, configurado en la consigna y ajustable en el documento. La marca se corrige contra la clave. La justificación se corrige como desarrollo. El sistema suma las dos partes. Si marcó bien «F» pero no justificó, suma solo la marca. Si marcó mal, la justificación vale 0.
- **Desarrollo:** la corrección automática de la etapa 3 propone un puntaje con la respuesta esperada (si la hay), el material del TP y la ubicación de la respuesta. Si la docente escribió respuesta esperada, esa manda sobre el material.

**Una sola entrega, una sola corrección.** Cada entrega pasa por la misma bandeja, propuesta, aprobación y devolución de las etapas 2 y 3. La nota queda en la planilla solo cuando la docente aprueba.

**Costo.** La IA recibe el material del TP **una sola vez por entrega**, aunque varias consignas lo usen.

## 6. Orden de construcción

Todo va a producción, en tres entregas que se publican por separado:

1. **Banco y documentos.**
   - Banco de consignas, material por unidad y pestaña «Recursos».
   - Documentos y PDF imprimible: en blanco por versión, clave para la docente, guías y cuadernillos.
   - Copiar la planificación y la biblioteca con consignas y documentos.
   - Ya sirve sola: Belén arma, imprime y corrige a mano.
2. **Papel con corrección.**
   - «Usar en un curso», con la copia congelada.
   - Versiones por estudiante.
   - Hojas personalizadas con QR y subida en lote.
   - Corrección automática de opción múltiple y verdadero/falso, más desarrollo con la etapa 3.
   - Nota en puntos.
3. **En línea.** Responder desde la cuenta del estudiante, con apertura, cierre y corrección inmediata.

## 7. Decisiones que tomé (Daniel puede cambiarlas)

- Las consignas viven en una planificación (unidad y, si se quiere, clase), no en un banco suelto de la cuenta. Así se respeta lo que pidió Belén («dentro de cada planificación») y la copia y la biblioteca ya funcionan.
- En la biblioteca **se publican también las claves y las respuestas esperadas**. La biblioteca solo la ven docentes, y la clave es lo que más le sirve a otro docente. Las notas privadas siguen sin publicarse.
- Opción múltiple con **una sola** respuesta correcta.
- Hasta **4 versiones**; A y B es el uso normal.
- Las versiones se reparten A, B, A, B… según el padrón.
- Los documentos nuevos se puntúan **en puntos**. Los TP viejos siguen en porcentajes.
- Hoja **A4**.
- La IA lee las marcas en papel, pero **no** recibe la clave. Una marca dudosa vale 0 y queda señalada.
- En papel, el estudiante marca la respuesta al lado de cada pregunta, no en una grilla aparte. Es más natural, y la lectura la hace la IA.
- Los TP modelo viejos de la planificación no se convierten.
- El nombre impreso se tapa en el servidor antes de mandar la foto a la IA. Si no se puede ubicar el recuadro, la hoja no va a la IA.
- Quiénes rinden lo elige la docente. En el recuperatorio, por defecto, los que no aprobaron.
- En una prueba en papel, el enunciado no se ve en la cuenta del estudiante hasta la devolución.
- La justificación del verdadero/falso tiene puntaje propio, y el sistema suma las dos partes.

## 8. Lo que queda para quien lo construya

- La forma exacta de las tablas. Por ejemplo, si las versiones se guardan como JSON en el TP o en una tabla propia, y si los enlaces consigna-material son una tabla intermedia.
- El diseño visual de cada pantalla y del PDF, siempre con aspecto de hoja escolar.
- La librería para leer el QR (con el cuidado de dependencias de §3) y su tolerancia a fotos torcidas.
- Cómo pedirle a la IA la lectura de marcas dentro del pedido actual de la etapa 3, sin pasar el tope de costo.
- El guardado automático en línea y el comportamiento si se corta internet.
- Los límites razonables: consignas por documento, opciones por pregunta (2 a 6), fotos por lote.
