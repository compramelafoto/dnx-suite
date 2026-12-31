# Proyectos: vista por grupos (Mostrador, Eventos, Diseño y redes) — Etapa 1

Fecha: 03/12/2026 · Estado: borrador para aprobar · Plan general: etapas 0 a 7 aprobadas por Daniel.

## 1. Para qué

Hoy FOTOFFICE tiene 97 proyectos, todos de mostrador (impresiones, para retirar, digitalización,
revelado). Con la migración de Alboom entran 1010 proyectos más (111 abiertos), casi todos de
eventos: coberturas de foto y video, sesiones, fotolibros. El estudio necesita:

- que **Sabi y Cami** (atención al público) sigan viendo sólo lo suyo, sin ruido de eventos;
- que **los eventos** tengan su propio tablero, con las fases que tiene un evento (captura, backup,
  edición, galería, elección, fotolibro, entrega);
- poder ver **todos** los proyectos juntos, filtrar por tipo y saber cuáles están atrasados;
- que los proyectos viejos de Alboom que quedaron abiertos sin cerrar no ensucien nada: van a una
  bandeja **«Para revisar»** hasta que alguien decida qué pasó con cada uno.

Éxito: al abrir Proyectos, cada persona ve primero su grupo; nada vencido queda escondido; y los
números de cada grupo coinciden con la lista completa.

## 2. Cómo funciona hoy (lo que se reutiliza)

- Cada proyecto recorre un **flujo** (`FotofficeCircuit`, clase TRABAJO) con sus **etapas**
  (`FotofficeStage`: nombre, color, orden, días). El avance vive en `FotofficeJourney`.
- **En curso** (`/proyectos/en-curso`) junta todos los flujos en 5 columnas comunes («fases»):
  Recibido · En proceso · En el proveedor · Listo para retirar · Entregado (últimos 7 días). Cada
  etapa cae en una fase por su **color** y, si no tiene, por su nombre
  (`lib/proyectos/en-curso-puro.ts`, `faseDeEtapa`). Hoy no filtra por flujo: muestra todo.
- **Tablero** (`/proyectos`) muestra un flujo elegido con sus etapas reales.
- **Lista** (`/proyectos/lista`) filtra por flujo, etapa, responsable, estado y vencidos.

La idea de «fases comunes» ya existe y funciona; esta etapa la generaliza a tres grupos.

## 3. Los tres grupos

Cada flujo pertenece a un grupo. Los 21 flujos de trabajo de DNX quedan así:

| Grupo | Flujos |
|---|---|
| **Mostrador** | Impresión en laboratorio · Para retirar · Impresiones a laboratorio · Impresión de Fotografías · Digitalización · Revelado de rollos · Pendrive |
| **Eventos y sesiones** | Cobertura y edición de fotografía de evento · Cobertura y edición de Video de evento · Sesión Fotográfica · Fotolibro · Evento Social – 2do fotógrafo · Evento Social – Video final de fiesta · Base 360° · Stand de glitter · Proyección en vivo Selpix · Impresión para números de mesa |
| **Diseño y redes** | Diseño de invitación web · Edición de placa gráfica · Edición de videos para RRSS · Publicar video en RRSS |

- El grupo es un dato nuevo del flujo (`FotofficeCircuit.grupo`: `MOSTRADOR` | `EVENTOS` |
  `DISENO`), editable desde la configuración de flujos con un selector. Un flujo nuevo arranca en
  Mostrador (el caso más común en el local).
- **Fotolibro** va a Eventos: casi siempre nace de una cobertura y lo sigue el editor, no el
  mostrador. Cuando lo retira el cliente, ese paso final se ve en Mostrador (ver §5.4).

## 4. Las fases de cada grupo

Cada grupo tiene sus columnas. Las etapas reales de cada flujo se ubican en una de ellas.

**Mostrador** (las de hoy, sin cambios):
Recibido · En proceso · En el proveedor · Listo para retirar · Entregado

**Eventos y sesiones:**

| Fase | Qué significa | Ejemplos de etapas reales |
|---|---|---|
| Por hacer | Contratado, falta el evento | (antes de «Tomar fotografías») |
| Captura | El día del evento / la sesión | Tomar fotografías · Capturar video · Instalar base 360° |
| Backup y edición | Descarga, copia de seguridad, edición, exportación | Descarga / Backup · Edición · Exportación |
| Galería y elección | Publicado para el cliente, esperando que elija o apruebe | Publicación de galería · Esperar selección · Esperar aprobación · Corregir diseño |
| Producción | Fotolibro o impresión en el proveedor | Diseño de fotolibro · Envío a impresión · Impresión de fotolibro |
| Entrega | Compartir, copiar a pendrive, entregar | Compartir con cliente · Copiar a pendrive · Entregar al cliente |
| Terminado | Últimos 7 días | Finalizado |

**Diseño y redes:**
Pedido y material · Edición · Esperando correcciones · Entregado

### Cómo se ubica cada etapa

- Dato nuevo en la etapa: `FotofficeStage.fase` (texto, opcional). Si está puesto, manda.
- Si no está puesto, se adivina como hoy: por color y luego por nombre, con reglas por grupo
  (ej.: «backup|descarga|edici|export» → Backup y edición; «galer|selecci|aprob» → Galería y
  elección; «tomar|capturar|instalar» → Captura).
- En la configuración del flujo, al lado de cada etapa aparece la fase en la que cae, con un
  selector para corregirla. Así una etapa rara nunca queda mal ubicada para siempre.
- Al poner en marcha esta etapa, dejamos cargada la fase de las 82 etapas de DNX a mano (revisadas
  una por una), para no depender de adivinar.
- **La fase es sólo para ver.** No cambia ninguna regla: el candado de saldo, el aviso «tu
  trabajo está listo» y qué cuenta como entregado siguen decidiéndose exactamente como hoy
  (`esEtapaDeEntrega` y su lógica actual). Así, ubicar una etapa en otra columna nunca traba un
  cobro ni le manda un mensaje al cliente. Si hace falta, se separa la función de reglas de la de
  vista para que no se mezclen. *Decisión del diseño.*

### Etapas que existen en un flujo y en otros no

La columna es la **fase**, no la etapa. Cada tarjeta muestra, chiquito, la etapa real y el
avance dentro de su flujo: «Edición · paso 3 de 7». Un flujo que no tiene «Galería y elección»
(por ejemplo, 2do fotógrafo) simplemente salta esa columna. Para ver las etapas exactas de un
flujo sigue estando el **Tablero por flujo**.

## 5. Pantallas

### 5.1 Pestañas de Proyectos

```
Proyectos
[ Mostrador (12) ] [ Eventos (34) ] [ Diseño y redes (3) ] [ Todos ] [ Por flujo ] [ Para revisar (78) ]
```

- **Mostrador** = el actual «En curso», filtrado a flujos del grupo Mostrador. Mismo tablero,
  mismo arrastrar, cobrar y entregar. Sabi y Cami no notan ningún cambio salvo que ya no aparecen
  eventos.
- **Eventos** y **Diseño y redes** = el mismo tablero de fases, con las columnas de su grupo.
- **Todos** = la lista actual, con un filtro nuevo «Grupo» y una columna «Fase».
- **Por flujo** = el tablero actual por flujo (hoy se llama «Tablero»).
- **Para revisar** = la bandeja de §5.5. Sólo aparece si tiene algo.
- El número de cada pestaña cuenta los abiertos; si hay vencidos, el número va en rojo.
- **Pestaña de entrada:** cada persona entra a la última pestaña que usó. La primera vez, todos
  entran a Mostrador (no hay un rol de «mostrador» en el sistema; Daniel o el editor eligen
  Eventos una vez y queda recordado). *Decisión del diseño.*

### 5.2 Tarjeta de un evento

```
┌──────────────────────────────────────┐
│ ● XV Valentina Pinela        15/05   │  ← semáforo + nombre + fecha del evento
│   Cobertura foto · Edición 3 de 7    │  ← flujo · etapa real · avance
│   Daniel        vence en 2 días      │  ← responsable · plazo de la etapa
└──────────────────────────────────────┘
```

**Semáforo** (el mismo para los tres grupos):
- rojo, vencido: se pasó el plazo de la etapa o la entrega prometida;
- amarillo, vence hoy o en 2 días;
- verde, en tiempo;
- gris, sin fecha.

El plazo de la etapa ya existe (`days` de la etapa contado desde que entró). Para eventos, la
fecha del evento se muestra siempre.

### 5.3 Vista Todos

Una tabla que se puede ordenar, con estas columnas:
- semáforo;
- cliente y proyecto;
- grupo;
- flujo;
- etapa real;
- fase;
- responsable;
- fecha del evento;
- entrega prometida.

Filtros: grupo, flujo, fase, responsable, estado (abiertos, terminados, cancelados, todos) y
«sólo vencidos». Arriba, tres contadores por grupo (abiertos y vencidos) que funcionan como filtro
rápido. Desde acá se ven los 1010 de Alboom más los nuevos, abiertos y cerrados.

### 5.4 Cruce Eventos → Mostrador

Cuando un proyecto de Eventos llega a una etapa de fase «Entrega» en la que **retira el cliente
en el local**, también aparece en la columna «Listo para retirar» de Mostrador, con una marca de
evento. Un ejemplo es un fotolibro en la etapa «Entregar al cliente». Así Sabi y Cami saben que
alguien viene a buscarlo. Es la misma tarjeta, no una copia: se entrega desde cualquiera de los
dos tableros.

Qué etapas cuentan como «retira en el local» se marca con una casilla en la etapa. Arranca
marcada en «Entregar al cliente» de Fotolibro y de Pendrive.

### 5.5 Bandeja «Para revisar»

- **Qué entra:**
  - los proyectos migrados de Alboom que siguen abiertos (No empezado, En proceso o Suspendido)
    y que tienen la fecha del evento vencida hace más de 60 días (son 78);
  - los abiertos sin fecha y sin movimiento hace más de 60 días.
- **Cómo se marca:** con un dato nuevo, `FotofficeProyecto.revisarDesde` (fecha). Mientras lo
  tenga, el proyecto no aparece en ningún tablero ni cuenta como vencido. Sí aparece en Todos,
  con la marca «Para revisar».
- **Qué muestra:** una lista agrupada por flujo, con cliente, fecha del evento, la última etapa
  en Alboom y la fecha de ese último movimiento.
- **Qué se puede hacer con cada uno, o con varios a la vez:**
  - «Ya se entregó»: se cierra como terminado con la fecha de hoy. Si se conoce, se puede poner
    otra fecha.
  - «Sigue pendiente»: sale de la bandeja y pasa a su tablero en la etapa en que estaba.
  - «Se canceló»: se cierra como cancelado.
- **Avisos:** ninguna de estas acciones avisa al cliente.
- El criterio se aplica **una sola vez, en la carga de Alboom**: no hay una tarea que mande solos
  a la bandeja proyectos creados en FOTOFFICE. Para esos hay un botón manual «Mandar a revisar»
  en la ficha. *Decisión del diseño.*
- **Suspendidos:** un suspendido de Alboom viejo (mismo criterio de 60 días) entra a la bandeja;
  «Sigue pendiente» le saca la suspensión y lo pone en su tablero. Un suspendido reciente sigue
  como hoy: fuera de los tableros, visible en Todos con el filtro de estado «Suspendidos».
  *Decisión del diseño.*

### 5.6 Plazos de lo migrado

Los proyectos de Alboom que quedan abiertos fuera de la bandeja cuentan el plazo de su etapa
**desde el día de la carga**, igual que ya hace el motor con las importaciones (los vencimientos
se cuentan desde ahora para no aparecer vencidos de entrada). La fecha histórica de entrada a la
etapa se guarda igual, para el historial. *Decisión del diseño.*

## 6. Lo que queda fuera de esta etapa

- Ficha del cliente 360 → etapa 2.
- Responsables por paso y avisos al equipo → etapa 3. En esta etapa se muestra el responsable
  que ya existe (dueño o delegado del proyecto).
- Avance automático desde FotoFlux, galería, YouTube o Drive → etapa 4.
- Cuestionarios de XV y bodas → etapa 5.
- No se cambian ni se renombran los flujos ni sus etapas. Sólo se agregan el grupo, la fase y la
  marca de «retira en el local».

### Anti-objetivos

Esta etapa sale mal, aunque funcione, si pasa cualquiera de estas cosas:
- el tablero de Mostrador se vuelve más lento o más cargado que hoy;
- un proyecto abierto no aparece en ningún tablero ni en la bandeja, o sea que se pierde;
- un proyecto de Alboom viejo aparece vencido en rojo en el tablero del día a día.

## 7. Datos nuevos (resumen)

| Dónde | Campo | Para qué |
|---|---|---|
| `FotofficeCircuit` | `grupo` (MOSTRADOR / EVENTOS / DISENO), default MOSTRADOR | A qué pestaña va el flujo |
| `FotofficeStage` | `fase` (texto, opcional) | En qué columna cae la etapa; si falta, se adivina |
| `FotofficeStage` | `retiraEnLocal` (sí/no) | Cruce a «Listo para retirar» de Mostrador |
| `FotofficeProyecto` | `revisarDesde` (fecha, opcional) | Bandeja «Para revisar» |

Migración SQL a mano, como las anteriores de FOTOFFICE: columnas nuevas opcionales o con valor por
defecto, sin romper nada de lo que corre hoy. Después, un script deja cargados el grupo de los 21
flujos y la fase de las 82 etapas de DNX.

## 8. Orden con la migración (etapa 0)

1. Construir y publicar esta etapa: grupos, fases y bandeja.
2. Cargar el grupo y la fase de los flujos de DNX.
3. Recién entonces cargar los proyectos de Alboom. La carga marca `revisarDesde` en los abiertos
   viejos, con el criterio de §5.5.

Así, el día que entran los 1010 proyectos, el tablero de Mostrador no cambia y los eventos aparecen
ya ordenados.

## 9. Enfoques considerados

- **A. Grupos de flujos con fases por grupo (elegido).** Reutiliza el tablero y la lógica de fases
  que ya funcionan en «En curso». Separa el mostrador sin tocarlo. Cada grupo tiene columnas que
  tienen sentido para su trabajo.
- **B. Una sola lista de fases para todos.** Más simple, pero obliga a nombres genéricos que no le
  sirven a nadie: el mostrador no tiene «Captura» y un evento no tiene «En el proveedor» como paso
  central.
- **C. Sólo filtros en la lista, sin tableros nuevos.** Lo más barato, pero los eventos quedarían
  sin vista de avance y habría que entrar flujo por flujo.

## 10. Lo que decide quien lo construya

- Las reglas exactas para adivinar la fase por nombre (§4), siempre que las 82 etapas de DNX queden
  cargadas a mano.
- Cómo se recuerda la última pestaña usada (preferencia del usuario o cookie).
- Detalles visuales de la tarjeta y la tabla, siguiendo el estilo actual de FOTOFFICE.
