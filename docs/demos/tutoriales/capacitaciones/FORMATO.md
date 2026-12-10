# Cursos de Capacitaciones: formato

Cada curso es una carpeta `docs/demos/tutoriales/capacitaciones/<slug>/` con tres archivos. Se arma con:

```
python3 docs/demos/tutoriales/capacitaciones/armar.py docs/demos/tutoriales/capacitaciones/<slug>
python3 docs/demos/tutoriales/capacitaciones/mezclar.py docs/demos/tutoriales/capacitaciones/<slug>/practica.json
```

`armar.py` escribe `cuaderno.html` (para mirar) e `index.html` (para subir a FOTOFFICE → Capacitaciones).
`mezclar.py` reparte la respuesta correcta de las evaluaciones en posiciones distintas: se corre SIEMPRE
después de escribir o cambiar `practica.json` (es estable: correrlo de nuevo no cambia nada).

El modelo a imitar es el curso de closer: `docs/demos/tutoriales/ventas/curso.md` y `ventas/practica.json`.

## Para quién y con qué tono

- Lo estudian las chicas del local de **DNX Estudio** (Rosario): atienden el mostrador, el WhatsApp del estudio y
  trabajan con **FOTOFFICE**, el sistema del estudio. No son programadoras.
- Castellano rioplatense con voseo («vos tenés», «fijate»), cercano y concreto. Frases cortas.
- Se dice **«dinero»**, nunca «plata». Montos en pesos, con punto de miles (12.000 pesos o $ 12.000).
- Hora y fechas argentinas.
- Los nombres y montos de los ejemplos son **inventados** (decilo en el mapa del curso). No inventes precios
  reales de DNX: si hace falta un número, que sea un ejemplo redondo y presentado como ejemplo.
- No inventes funciones de FOTOFFICE: si nombrás una pantalla o un botón, que exista (buscalo en
  `apps/fotoffice/`, por ejemplo en `components/shell/shell-nav.tsx`, `lib/modules/registry.ts` o los textos de
  las pantallas). Si no estás seguro, describilo sin nombrar el botón.

## curso.md

```
# <Título del curso>

## Mapa del curso
Un párrafo y una tabla | Módulo | Clases | Qué te llevás |. (No se muestra en el cuaderno: va en "saltear".)

## Módulo 1 · <Nombre>

Una o dos frases que dicen de qué trata el módulo.

### AT01 · <Título de la clase>

*Duración: 4 minutos.*

**[Placa: «La idea clave en pocas palabras»]** Párrafo que la explica, con un ejemplo del local.

**[Escena: una clienta llega con un pendrive]** Párrafo que cuenta la situación.

**[Chat: una consulta por WhatsApp]**

- **Cliente (Marta):** Hola, ¿hacen fotos carnet?
- **Vendedora:** ¡Hola Marta! Sí, ...
- *Voz: por qué esta respuesta funciona.*

**[Pantalla: Caja]** Párrafo que explica qué se hace en esa pantalla de FOTOFFICE.

- Listas con guion o numeradas.

| Tablas | también |
| --- | --- |
```

Reglas:
- Módulos `## Módulo N · Nombre` (N = 1, 2, 3…). Cada módulo: de 3 a 5 clases. Un curso: de 5 a 7 módulos.
- Clases `### <PREFIJO><NN> · Título`, con un prefijo de dos letras propio del curso y numeración corrida
  (AT01, AT02… sin repetir). Cada clase se lee en 3 a 5 minutos: entre 250 y 450 palabras.
- Cada párrafo empieza con una acotación en negrita entre corchetes: `**[Placa: «…»]**` (la frase entre comillas
  se ve resaltada como título de la idea), `**[Escena: …]**`, `**[Chat: …]**` (seguido de la lista de mensajes) o
  `**[Pantalla: …]**`. Así se lee como material de estudio y se puede grabar en video después.
- En los chats, quien atiende se escribe **Vendedora** (sale del lado derecho, en verde); el cliente,
  **Cliente (Nombre)**. Las líneas `- *Voz: …*` explican el porqué.
- Una clase por módulo puede terminar con `**[Placa: «Tarea»]**` que anticipe lo que se practica.
- Sin emojis salvo dentro de los chats.

## practica.json

Un objeto con una clave por módulo (`m1`, `m2`… igual que los números de módulo de curso.md):

```json
{
  "m1": {
    "titulo": "Módulo 1 · <Nombre>",
    "tareas": [
      { "id": "at-m1-t1", "tipo": "texto", "consigna": "…", "ayuda": "opcional" },
      { "id": "at-m1-t2", "tipo": "opcion", "consigna": "…", "opciones": ["…", "…", "…"] }
    ],
    "evaluacion": [
      { "pregunta": "…", "opciones": ["…", "…", "…", "…"], "correcta": 0, "explicacion": "Por qué, citando la clase (AT02)." }
    ]
  }
}
```

- **Tareas** (las corrige Daniel): de 2 a 4 por módulo. `id` único en todo el curso, en minúsculas con guiones,
  empieza con el prefijo del curso. `texto` cuando hay que escribir (un mensaje, un guion, una lista, contar algo
  que pasó en el local); `opcion` cuando se elige entre opciones sin respuesta correcta (autoevaluación,
  «¿cuál te cuesta más?»). Que sean prácticas y del trabajo real: escribir el mensaje que mandarían, revisar algo
  del local, practicar con una compañera, buscar algo en FOTOFFICE.
- **Mini evaluación** (se corrige sola): de 5 a 6 preguntas de opción múltiple por módulo, 3 o 4 opciones,
  una sola correcta (`correcta` = índice desde 0). Que la incorrecta sea creíble, no un chiste. Cada
  `explicacion` dice por qué y cita la clase. Que se pueda responder habiendo leído el módulo.

## meta.json

```json
{
  "slug": "atencion-al-publico",
  "titulo": "Atención al público en el local",
  "titulo_html": "Atención al <mark>público</mark>",
  "kicker": "DNX Estudio · Cuaderno de estudio",
  "bajada": "Una o dos frases que dicen qué vas a aprender.",
  "descripcion": "Una línea para la lista de Capacitaciones (qué es y cuántas clases).",
  "categoria": "Ventas y clientes",
  "etiquetas": ["Atención", "Mostrador", "WhatsApp"],
  "saltear": ["Mapa del curso"],
  "corrige": "Daniel",
  "como_estudiar": ["Párrafo: cómo está organizado, cuánto dura cada clase, que al final de cada módulo hay tareas y una mini evaluación."],
  "recorrido": [{"t": "Paso", "s": "detalle corto"}, {"t": "Paso clave", "s": "…", "hl": true}],
  "recorrido_pie": "Qué muestra el recorrido.",
  "plan": {"columnas": ["Semana", "Qué estudiás", "Qué practicás en el local"], "filas": [["1", "Módulos 1 y 2", "…"]]},
  "glosario": [["Palabra", "Qué quiere decir en el local."]],
  "recordar": {"m1": ["Tres frases para recordar del módulo 1."], "m2": ["…"]},
  "figuras": {}
}
```

`figuras` es opcional: código de clase → HTML de un gráfico que se muestra debajo del título (mirá las clases de
`ventas/diagramas.py` para las clases CSS disponibles: `fig`, `cols3`, `card on`, `flow`, `stairs`…). Si no
estás seguro, dejalo vacío.

## Categorías, etiquetas e índice

En FOTOFFICE → Capacitaciones los cursos se muestran agrupados por `categoria` y se pueden filtrar por
`etiquetas`. Categorías en uso, en este orden: **Primeros pasos**, **Ventas y clientes**, **Productos**,
**Fotografía**, **Gestión del local** (otra categoría se muestra después; sin categoría va a «Otros»).
Etiquetas: de 2 a 4, **solo de esta lista** (para que el filtro junte cursos y no se llene de botones):
Atención, Mostrador, WhatsApp, Ventas, Eventos, Instagram, Caja, Impresión, Fotografía, FOTOFFICE, Equipo,
Seguridad. Para sumar una etiqueta nueva, primero agregala acá.

El `indice.json` que lee FOTOFFICE se arma con `python3 indice.py <salida.json>` a partir de todos los
`meta.json` (el curso de closer va fijo dentro del script). Si sumás un curso, agregá su slug a `ORDEN`.
