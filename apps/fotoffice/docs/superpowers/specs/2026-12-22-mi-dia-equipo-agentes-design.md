# «Mi día»: qué tiene que hacer cada persona del equipo, y quién aprueba a los agentes

Fecha: 22/12/2026 · Espacio: DNX Estudio (`cmv5z6qxwwmmhf0q5gp8qja1j`) · Estado: APROBADO por Daniel el 22/12/2026 (el anexo A sigue siendo borrador)

## Intención

Daniel quiere que cada persona de DNX Estudio sepa, todos los días y sin que él se lo explique, qué
tiene que hacer: **ejecutar sus tareas** y **aprobar lo que preparan los agentes**. Hoy las
tareas existen en FOTOFFICE (circuitos por producto, etapas, tareas modelo) pero nadie las mira:
había 860 abiertas y se cerraron en lote 613 anteriores a abril de 2026 y 43 trabajos viejos
(22/12). Los agentes (Periodista, Buscador, Vendedor) le consultan todo a Daniel por Telegram.

Las tareas nacen de pedidos, contratos, de lo que hay que hacer antes y después de cada evento,
de cobros (cuotas), de redes y de saludos de aniversario. Cada producto tiene su flujo con
vencimientos por tarea.

Además, quien entra nueva tiene que **aprender sola**, y todas tienen que hacer cada tarea **con el
mismo método**.

## Qué es éxito

- Cada persona abre FOTOFFICE (o lee el Telegram de la mañana) y sabe qué hacer hoy, qué está
  atrasado y qué tiene para aprobar.
- Nada que vence en el día queda sin hacer porque la responsable no estaba: le llega a quien está.
- Daniel deja de ser el embudo de todas las aprobaciones: solo ve lo atrasado.
- Una persona nueva hace su trabajo siguiendo el «¿Cómo se hace?» de cada tarea, y sus primeras
  tareas se revisan sobre trabajo real.

## No es objetivo

- Reemplazar la Bandeja (consultas de WhatsApp) ni Disponibles: «Mi día» las muestra y enlaza.
- Cambiar cómo se cobra o se registra un pago (Caja y Pedidos quedan igual).
- Construir agentes nuevos más allá del de Saludos (etapa 3).
- Otros espacios de trabajo: se construye general por espacio, pero se configura y se prueba solo
  en DNX Estudio.

## Lo que haría que fracase aunque funcione

- **Ruido**: avisos por cada cosa nueva. Se decidió un resumen por turno y avisos solo para lo
  urgente del día.
- **Algo sale al cliente sin aprobación** (saludo, publicación, mensaje): nunca.
- **Cargar dos veces** lo mismo (cuotas en el pedido y además como tarea a mano).
- **Tareas que se duplican** cuando el cliente contrató foto y video del mismo evento.
- Una pantalla que nadie abre porque está llena de tareas viejas sin sentido.

## Restricciones

- Monorepo dnx-suite, app `apps/fotoffice` (Next.js con cambios de versión: leer
  `node_modules/next/dist/docs/` antes de escribir código), Prisma en
  `packages/db/prisma/schema.prisma` (cinco bases comparten el esquema: conjuntos cerrados como
  TEXT con CHECK en el SQL, no enums nuevos), vitest.
- Sin staging: va directo a producción, cada etapa detrás de un interruptor apagado por omisión.
- Las migraciones se aplican a mano antes del deploy.
- Todo texto de pantalla y de Telegram en español rioplatense, claro, sin jerga.
- Horas siempre en hora de Argentina.

## Enfoques considerados

- **A. Sobre los circuitos existentes, en 4 etapas que funcionan solas (ELEGIDO por Daniel).**
  Reusa circuitos, tareas modelo (`FotofficeStageTaskTemplate`), tareas (`FotofficeTask`),
  cuotas del pedido (`FotofficePedidoCuota`), horarios del módulo Equipo, el punto de recepción
  Lavalle y el bot de Telegram de agentes. El equipo ve su día desde la primera etapa.
- B. Lo mismo en una sola entrega: completo de una vez, pero mucho para probar junto y el equipo
  espera semanas sin nada. Descartado.
- Herramienta externa (Trello, Notion): pierde la conexión con pedidos, cuotas, Bandeja y agentes.
  Descartado.
- Sistema de tareas nuevo aparte de los circuitos: duplica el motor y deja las 247 tareas abiertas
  en otro lado. Descartado.

## Lo que ya existe y se reusa

| Pieza | Dónde | Uso en este diseño |
|---|---|---|
| Circuitos, etapas, tareas modelo, tareas | `lib/circuitos`, `FotofficeCircuit/Stage/StageTaskTemplate/Task/Journey` | fuente de las tareas |
| Cuotas del pedido con vencimiento | `FotofficePedidoCuota.dueDate`; recordatorio al cliente ya prendido (1 día antes) | cobros como pendientes de postventa |
| Horarios, sábados alternados, cambios puntuales (vacaciones, cambio de turno), jornada por turno de caja | `lib/equipo` (`horario.ts`, `jornada.ts`), `FotofficeEquipoFicha/Franja/Cambio` | quién está en horario |
| Punto de recepción Lavalle 525: Eve responsable, horario, chat de Telegram, circuito «Digitalización Lavalle» | `FotofficePuntoRecepcion` | lo de Lavalle va a Eve |
| Bot de Telegram de agentes, vínculo por código, botones | `lib/agentes/canal*.ts`, `lib/telegram/*`, `/api/webhooks/telegram-agentes` | resumen, avisos y aprobaciones por persona |
| Propuestas de agentes con correcciones | `FotofficeAgentePropuesta` | aprobaciones por responsable |
| Instructivos (53 guías de pantallas) y Capacitaciones con práctica y evaluación | `lib/instructivos`, `lib/capacitaciones` | aprendizaje |
| Disponibles y comisión del 10 % | `lib/bandeja`, `lib/comisiones` | consultas sin dueño; comisión de la venta adicional |

Datos de DNX hoy: Sabi (user 995) lunes a viernes 8–13 y Cami (997) 14–19, ambas sábados
alternados 9–13 (cargado en Equipo). Eve (1123) **no tiene ficha en Equipo**. Lavalle figura
8–19 de lunes a sábado. Los circuitos Cobertura de foto, Cobertura de video, Sesión fotográfica y
los embudos de venta **no tienen tareas modelo**.

## Decisiones de Daniel

### Personas, lugares y horarios

| Lugar | Quién | Horario |
|---|---|---|
| Estudio | Sabi | lunes a viernes 8 a 13 |
| Estudio | Cami | lunes a viernes 14 a 19 |
| Estudio | Sabi o Cami, se alternan | sábado por la mañana |
| Lavalle (casa de Eve) | Eve | lunes a viernes 8 a 19; sábado 9 a 14 |

- En Lavalle **solo se reciben y entregan casetes**: lo físico de Lavalle es solo de Eve, y
  solo del circuito «Digitalización Lavalle».
- Lo que se hace desde cualquier lado (consultas, mensajes, seguimientos, aprobaciones) puede ir
  también a Eve.

### Quién hace qué

- **Vendedora** (quien cerró la venta): hasta la reserva, que es enviar el contrato y registrar
  la seña.
- **Postventa = Cami**: desde la seña y el contrato, todo lo del cliente, en eventos, sesiones y
  demás. Incluye coordinación previa, cobro de cuotas, entrega, reseñas, saludos y ofrecer
  productos adicionales.
- **Venta adicional** (fotolibro, impresiones, cuadros después del evento): la tarea es de Cami;
  Sabi también puede ofrecerlo. **Cobra comisión quien cierra.**
- **Cuotas**: se cobran como dicen el contrato y el pedido (muchas vencen meses antes del evento).
  No se inventan fechas: salen de `FotofficePedidoCuota`.
- **Aprobaciones de agentes**: directo a la persona responsable del agente. Publicaciones en redes
  → **Sabi**. Saludos de aniversario y cumpleaños de clientes → **Cami**. Si vencen sin aprobar,
  le llegan a Daniel como atrasadas. Nada sale sin aprobación.

### Cómo se enteran

- **Resumen por Telegram al empezar el horario de cada una**, desde un bot con nombre «DNX
  Estudio»: Sabi y Eve a las 8, Cami a las 14, el sábado a la que le toca y a Eve a las 9. Daniel
  pidió «a las 8»: es la hora del primer turno, y cada una lo recibe al empezar el suyo.
- **Aviso urgente** solo cuando algo vence hoy y la responsable no está en turno: le llega a quien
  sí está.
- «**En turno**» = dentro de su horario **y** conectada en ese momento.
- Las aprobaciones también se pueden resolver desde Telegram con botones, como hoy Daniel.

### Arranque (decidido el 22/12, después de la revisión)

- **Cuotas viejas.** En «Mi día» aparecen solo las cuotas que vencen desde el día en que se
  enciende la función. Al 22/12 hay 196 vencidas sin pago registrado, y 173 de ellas vencieron hace
  más de 90 días. Esas van a una lista aparte, «Cuotas para revisar», en la pantalla de Daniel.
- **Trabajos ya vendidos.** A los trabajos abiertos con evento futuro se les agregan las tareas
  nuevas, pero solo las que todavía no vencieron. Antes de agregarlas se revisa la clave compartida
  y las tareas de etapa que ya existen, para no duplicar.
- **Aniversarios.** Se generan para todos los eventos con fecha cargada, cada uno cuando le toca su
  día.
- **Cuotas de Lavalle.** Las cuotas de los pedidos del circuito «Digitalización Lavalle» las cobra
  Eve (rol `PUNTO_LAVALLE`). Todas las demás, Cami (`POSTVENTA`).

### Tareas fijas que se repiten (pedido de Daniel, 22/12)

Algunas tareas no salen de ningún trabajo, sino del calendario. La primera es esta:
- **«Pagarle los saldos a Eve»**: todos los viernes a las 15 a Cami (rol `POSTVENTA`). Es la
  deuda del estudio hacia Eve por comisiones y cobros (ver cuentas corrientes de Equipo). Arranca
  el **viernes 08/01/2027**, que es el primer viernes después de los 15 días que pidió Daniel.

Hace falta una tarea modelo suelta, sin circuito, con frecuencia semanal (día y hora), una fecha
de inicio y un rol. Cada semana se crea una tarea nueva. Si la de la semana anterior quedó sin
hacer, queda atrasada y no se pisa con la nueva. Va en la etapa 1.

### Lo nuevo durante el día

- **Del estudio** (consulta nueva, cliente que escribe, tarea sin dueña): a quien esté en turno y
  conectada. Si están dos, les aparece a las dos y la toma la primera, como en Disponibles.
- **De una persona** (su venta, su cliente, su circuito): queda con ella aunque no esté.
- **Nadie conectado dentro del horario**: Telegram a quien tiene el horario («entró algo nuevo y no
  estás conectada»). Si es urgente y en 30 minutos nadie lo abre, aviso a Daniel.
- **Fuera de todo horario**: espera al próximo turno. El bot de WhatsApp sigue respondiendo.

### Aprendizaje

- Objetivo: que una persona nueva aprenda sola y que todas sigan el mismo método.
- Cada tarea modelo trae su «¿Cómo se hace?»: pasos, un mensaje modelo completado con los datos
  del cliente, y el enlace al instructivo de la pantalla.
- Las tareas delicadas tienen **pasos obligatorios** que hay que tildar para marcarlas hechas.
- **Modo aprendiz**: las primeras 3 veces que una persona hace cada tipo de tarea, pasa a revisión.
  **Revisa quien hace ese trabajo, y también Daniel**: aprueba cualquiera de los dos. Con 3
  aprobadas, esa tarea deja de revisarse para ella.
- Capacitación del primer día: los módulos de «Primeros pasos» con su evaluación aparecen en «Mi
  día» antes que las tareas.
- Un solo método: Claude escribe los «¿Cómo se hace?» con las tareas de los circuitos y Daniel los
  corrige. Si alguien propone una mejora desde la tarea, la aprueba Daniel.

## Diseño

### Conceptos nuevos

1. **Ancla del plazo de una tarea modelo.** Hoy toda tarea vence a N días de que el trabajo entra
   a la etapa. Se suman dos anclas:
   - **EVENTO** (días antes o después de la fecha del evento, negativo = antes);
   - **AL_CREAR** (cuando nace el trabajo, por ejemplo al reservar).

   Las ancladas al evento pertenecen al recorrido completo, no a una etapa. Si la fecha del evento
   cambia, se recalculan solas las que siguen abiertas.
2. **Responsable por rol**, no solo por persona fija:
   - `VENDEDORA`: quien cerró la venta;
   - `POSTVENTA`: hoy Cami;
   - `ESTUDIO_EN_TURNO`: quien esté en turno en el estudio;
   - `PUNTO_LAVALLE`: el responsable del punto de recepción;
   - `PERSONA`: una persona fija, por ejemplo Daniel para fotografía y edición.

   Cada rol se asigna a una persona en Equipo. Si cambia la persona, lo pendiente pasa a la nueva.
3. **Clave para no duplicar.** Una tarea modelo puede tener una clave compartida, por ejemplo
   `pre-evento:confirmar-horarios`. Si el mismo pedido o evento ya tiene una tarea abierta con esa
   clave (porque se contrató foto y video), no se crea otra.
4. **Estar en turno** = el horario del día, según `lib/equipo/horario.ts` con los cambios
   puntuales, más estar conectada. Conectada quiere decir actividad en FOTOFFICE en los últimos 15
   minutos, o un turno de caja abierto por ella. Eve usa su ficha de Equipo, que hay que crear.
5. **Pendiente** = lo que aparece en «Mi día». Puede ser una tarea (`FotofficeTask`), una cuota
   por vencer o vencida sin pagar, una aprobación de agente, una consulta de Disponibles o un
   módulo de capacitación. Las cuotas y las consultas se leen de su tabla: no se copian como
   tareas.

### Etapa 1: «Mi día» y tareas desde la fecha del evento

- **Pantalla «Mi día»** para cada persona del equipo, que también es la página de inicio de las
  empleadas. Tiene estas secciones:
  - **Atrasadas**;
  - **Para aprobar** (vacía hasta la etapa 3);
  - **Para hacer hoy**;
  - **Lo nuevo**, con lo que no tiene dueña;
  - una columna con **lo que viene en la semana** y **mis ventas del mes** con la comisión.

  Marcar una tarea como hecha cierra la tarea, igual que hoy. Se toman los bocetos ya mostrados
  (artifact «Mi día — FOTOFFICE»).
- **Anclas y roles en las tareas modelo**, editables en la configuración del circuito.
- **Carga de las tareas de los 3 circuitos** (anexo A), una vez que Daniel apruebe el borrador.
- **Cuotas en «Mi día»**:
  - el día que vence una cuota sin pagar, aparece a `POSTVENTA` con el texto «Cuota 2 de 3 de
    <cliente>, $<monto>, vence hoy»;
  - a los 3 días sin pago pasa a atrasadas y a la vista de Daniel.
- **Telegram por persona**:
  - cada una conecta su chat una sola vez desde «Mi día» («Conectar Telegram»), con el mismo
    vínculo por código que ya usa el canal de agentes;
  - el resumen sale al empezar su horario: «Buen día Sabi: hoy tenés 3 para aprobar y 6 tareas, 2
    atrasadas», con el enlace;
  - es un solo mensaje por persona y por día, y no sale si no tiene nada.
- **Datos**: crear la ficha de Eve en Equipo (lunes a viernes 8–19, sábado 9–14) y corregir el
  sábado de Lavalle a 9–14. Las dos cosas con el visto bueno de Daniel en la pantalla.

### Etapa 2: turnos y derivación

- Registro de la actividad, para saber quién está conectada, y un punto verde en Equipo.
- Lo nuevo del estudio va a quien está en turno y conectada. Si no hay nadie conectado, Telegram a
  quien tiene el horario. Si es urgente y en 30 minutos nadie lo abrió, aviso a Daniel.
- **Aviso urgente**: algo vence hoy, su responsable no está en turno y otra sí lo está. Le llega a
  la que está («Pendiente de Sabi que vence hoy»). La tarea sigue siendo de su responsable y queda
  registrado quién la terminó. Un aviso por pendiente y por día.
- Lo físico respeta el lugar: lo del estudio solo a Sabi o Cami, lo de Lavalle solo a Eve.
- Pantalla **«El equipo hoy»** para Daniel:
  - un aviso con lo atrasado;
  - una tarjeta por persona con hechas, atrasadas, por aprobar y si está conectada;
  - una tarjeta por agente con su responsable y lo que tiene pendiente.

### Etapa 3: agentes con responsable

- En Equipo se elige el responsable de cada agente. Por omisión: Periodista y publicaciones en
  redes → Sabi; Saludos → Cami; el resto → Daniel hasta que se asigne.
- Las propuestas le llegan a su responsable: en «Mi día» y por Telegram, con Aprobar, Corregir y
  Descartar. La corrección queda como aprendizaje del agente, igual que hoy.
- Cada agente tiene un plazo para su aprobación; el saludo, por ejemplo, vence ese mismo día.
  Vencido, pasa a Daniel como atrasado.
- **Agente de Saludos** (nuevo): por cada trabajo de evento cerrado, cada año en la fecha del
  evento prepara el saludo de aniversario (bodas) o de cumpleaños (XV) y lo pasa a Cami. Hasta que
  exista, la etapa 1 deja una tarea anual a mano «Saludar por el aniversario».
- Daniel deja de recibir las aprobaciones de rutina por Telegram.

### Etapa 4: aprendizaje

- «¿Cómo se hace?» en cada tarea modelo:
  - pasos;
  - mensaje modelo con variables (cliente, fecha, salón, monto, enlace de la galería), con botones
    para copiar o enviar por la Bandeja;
  - enlace a un instructivo existente.
- Pasos obligatorios por tarea modelo: sin tildarlos no se puede marcar como hecha.
- Modo aprendiz con las reglas de arriba, y revisión desde «Mi día» de quien revisa.
- Capacitación del primer día en «Mi día» para quien tiene menos de N días en Equipo.
- Propuesta de mejora al método desde la tarea, que aprueba Daniel.

## Anexo A: borrador de tareas (pendiente de la aprobación de Daniel)

Notación: E = día del evento; E−7 = 7 días antes. Responsables por rol (ver arriba).

**Cobertura de fotografía de evento (XV y bodas).** Las tareas de antes del evento llevan clave
compartida con video.

| Cuándo | Tarea | Rol |
|---|---|---|
| Al crear | Enviar contrato y registrar la seña | VENDEDORA |
| Al crear | Agendar en el calendario y asignar fotógrafo | PERSONA (Daniel) |
| E−30 | Reunión previa: cronograma, lugares, personas clave | POSTVENTA (+ Daniel) |
| (cuotas) | Las cuotas del pedido, en su fecha | POSTVENTA |
| E−7 | Confirmar horarios, dirección y cronograma con la familia | POSTVENTA |
| E−2 | Pasar la ficha del evento al fotógrafo | POSTVENTA |
| E−1 | Preparar el equipo | PERSONA (fotógrafo) |
| E | Tomar fotografías (etapa existente) | PERSONA (fotógrafo) |
| E+1 | Descargar y hacer copia en dos discos (pasos obligatorios) | PERSONA (fotógrafo) |
| E+1 | Mensaje de agradecimiento | POSTVENTA |
| E+3 | Elegir 10 a 20 fotos de adelanto para redes | PERSONA (Daniel) |
| E+4 | Publicar el adelanto (agente → aprueba Sabi) | etapa 3 |
| E+3 a E+13 | Edición (etapa existente) | PERSONA (Daniel / editor) |
| E+14 | Publicar galería de prueba y Drive | PERSONA (Daniel) |
| E+15 | Compartir con el cliente | POSTVENTA |
| E+20 | Ofrecer fotolibro, impresiones o cuadros | POSTVENTA |
| E+21 | Pedir reseña en Google | POSTVENTA |
| Cada año | Saludo de aniversario o cumpleaños | POSTVENTA (etapa 3: agente) |

**Cobertura de video de evento.** Lleva las mismas tareas de antes del evento, sin duplicarlas, y
además:

| Cuándo | Tarea | Rol |
|---|---|---|
| E−15 | Pedir las canciones para el video | POSTVENTA |
| E+1 | Descargar y hacer copia de seguridad | PERSONA (videógrafo) |
| E+5 | Reel corto para redes; E+6 publicarlo (aprueba Sabi) | PERSONA (editor) |
| E+5 a E+20 | Edición del video final | PERSONA (editor) |
| E+21 | Subir al Drive y compartir | POSTVENTA |
| E+28 | Preguntar si quiere cambios y cerrar | POSTVENTA |

**Sesión fotográfica (pre-XV, embarazo, familia).**

| Cuándo | Tarea | Rol |
|---|---|---|
| Al crear | Registrar la seña y agendar | VENDEDORA |
| E−7 | Enviar guía de vestuario y lugar | POSTVENTA |
| E−2 | Confirmar hora y lugar; pronóstico si es en exterior | POSTVENTA |
| (cuotas) | Las cuotas del pedido, en su fecha | POSTVENTA |
| E+1 | Descargar y hacer copia de seguridad | PERSONA (fotógrafo) |
| E+2 a E+4 | Edición y exportación | PERSONA (Daniel / editor) |
| E+5 | Publicar galería de pruebas; elegir fotos para redes | PERSONA (Daniel) |
| E+12 | Si no eligió, recordarle | POSTVENTA |
| Al elegir +3 | Entrega final | POSTVENTA |
| E+20 | Ofrecer impresiones o cuadro | POSTVENTA |
| Si es pre-XV | Pasar fotos para la pantalla o gigantografía del XV | PERSONA (Daniel) |

## Decisiones de Claude al revisar el diseño (Daniel puede corregirlas)

- **Fotógrafo, videógrafo y editor de cada trabajo.** Salen de los participantes del proyecto
  (`FotofficeProyectoParticipante`, con su rol). Si no hay ninguno con usuario (por ejemplo, un
  externo sin cuenta), la tarea va a Daniel. El rol `PERSONA` queda solo para lo que de verdad es
  fijo.
- **Más anclas.** Se suman tres:
  - **HECHO**: días después de un hecho del recorrido que ya existe, como `SELECCION_ENVIADA`
    («al elegir +3»);
  - **SI_NO_HECHO**: aparece solo si el hecho no ocurrió a la fecha («E+12 si no eligió»);
  - **ANUAL**: se repite cada año en la fecha del evento, aunque el trabajo esté cerrado.
- **Tareas que dependen de una condición** (pre-XV, sesión en exterior). No hay condiciones
  automáticas: la tarea aparece y la persona la marca «No aplica». Eso queda registrado y no cuenta
  como atrasada.
- **Tareas de trabajos cerrados.** La reseña, el saludo y el ofrecimiento se ven en «Mi día»
  aunque el recorrido esté cerrado. Hoy `misTareas` solo muestra recorridos abiertos.
- **Lavalle los sábados.** El punto tiene un solo horario para todos los días. Se le suma el
  horario del sábado.

## Lo que queda para quien construye

- Dónde y cómo se guarda el ancla, la clave compartida y el rol en las tareas modelo (columnas o
  tabla nueva), respetando que las cinco bases comparten el esquema.
- Cómo se programa el resumen al inicio de cada horario: hay 37 tareas programadas en
  `apps/fotoffice/vercel.json`, y el resumen podría ir en una que corra cada 15 minutos.
- Cómo se registra la actividad para saber quién está conectada, sin escribir en la base en cada
  clic.
- Qué pasa con las 247 tareas abiertas que vienen de antes: se muestran como atrasadas. Conviene
  un botón «cerrar todas las atrasadas anteriores a…» en «El equipo hoy».
