# Conector de FOTOFFICE para Claude, con vigía

Fecha: 27/12/2026. Estado: para aprobar. Espacio: DNX Estudio (`cmv5z6qxwwmmhf0q5gp8qja1j`).

## 1. Para qué

Palabras de Daniel: «se me pasan las consultas de clientes, los mensajes que deja derivados hacia mí el
bot. Necesito que se vayan respondiendo y que me dé recordatorios de las personas que tengo que
contactar, de todo lo que tengo que hacer de lo que se vendió, de tener el control del negocio siempre.
Poder sacar estadísticas. Poder crear cosas nuevas o darlas de baja». Quiere hacerlo con Claude Duet.

**Sale bien si** ningún cliente que espera una respuesta queda sin responsable, Daniel se entera antes
de que venzan las 24 horas de WhatsApp y puede resolverlo con un toque.

### Objetivos
1. Detectar solo los chats que esperan respuesta y avisarle a una persona concreta, con una respuesta redactada.
2. Preguntarle a Claude qué falta y a quién contactar, y ordenarle cambios.
3. Ver lo vendido (eventos, entregas, tareas, saldos) y las estadísticas.

### Lo que no es
- No es para otros espacios ni para otras personas del equipo. Tampoco va al directorio público de Claude.
- El vigía no le contesta solo a ningún cliente, y no hay envíos masivos.
- No mueve dinero: no cobra, no devuelve y no registra pagos.
- No borra nada: las bajas archivan o desactivan.

### Sería un fracaso si
- le llega a un cliente algo que Daniel no aprobó;
- manda tantos avisos que Daniel deja de mirarlos;
- dos personas le contestan lo mismo al mismo cliente.

## 2. Qué pasa hoy (medido el 27/12/2026)

- 134 chats en `HUMANO` tienen al cliente como último en escribir. Unos 53 parecen cierres («gracias»,
  «ok»), según una comparación aproximada de textos.
- 92 de los 134 no tienen responsable. **En 73, la última respuesta salió del celular**; en 19, del bot.
- La causa de los 73: `alEco` pasa el chat a `HUMANO` sin asignar y pausa el bot (`pausaBotHoras`). Si el
  cliente escribe durante la pausa, el bot no contesta. Al vencer, `atiendeElBot` vuelve a dar verdadero,
  pero el bot sólo actúa cuando entra **otro** mensaje. Y como `esperaDe` descarta lo que «atiende el
  bot», la Bandeja no les pone la etiqueta de espera (sólo salen en el filtro «Esperando respuesta», y
  si son de los últimos 7 días). 75 de los 92 están así, con la pausa vencida.
- **Hay unos 64 chats más** en `HUMANO` donde lo último fue un mensaje del bot (48 sin asignar, 9 de Cami,
  4 de la cuenta de dueño, 2 de Sabi, 1 de Eve). Al derivar, el bot primero le escribe al cliente
  («dejame chequearlo») y eso adelanta `ultimoMensajeEn`: el pase queda oculto. No están en los 134.
- **El equipo contesta casi todo desde el celular:** en 30 días, 2.447 mensajes desde el celular y 9 desde
  FOTOFFICE. Asignar un chat en la Bandeja, por sí solo, no hace que alguien se entere.
- 16 chats están asignados a la cuenta de dueño, 14 hace más de una semana, aunque
  Telegram ya avisa la derivación y cada mensaje nuevo: si se pasa, nada vuelve a recordarlo.
- Daniel tiene dos cuentas: id 4 «DNX Owner» (dueño; recibe derivaciones y tiene el Telegram vinculado) e
  id 2 «Daniel Cuart» (administrador; tiene tareas y es el respaldo de «Mi día»).
- Atención al público: Sabi (995) y Cami (997). Ninguna tiene Telegram vinculado.
- Tareas: 284 abiertas, 245 vencidas.

## 3. Caminos considerados

| Camino | A favor | En contra |
|---|---|---|
| Sólo el conector | Más rápido de hacer | Si Claude no mira a tiempo, vencen las 24 horas |
| **Conector con vigía (lo eligió Daniel)** | Funciona aunque Claude no esté mirando | Más trabajo: tarea programada, avisos y aprobación |
| Que el bot conteste todo | Nadie interviene | Son justo los chats que no supo o no debía resolver |

## 4. Cómo se usa

Aviso por Telegram a Daniel:

```
Mariana López espera hace 1 h 10 min
Quiere saber si queda lugar para un XV el 14/03.
La ventana de WhatsApp cierra mañana a las 11:20.

Respuesta propuesta:
«Hola Mariana, ¿cómo estás? Te confirmo la fecha…»

[Enviar]  [Corregir]  [No hace falta]  [Pasar a…]
```

En Claude: «¿qué tengo pendiente hoy?», «¿a quién tengo que llamar?», «recordame el martes escribirle a
Mariana», «¿cuánto vendimos en diciembre comparado con noviembre?».

## 5. El vigía

Tarea programada propia (`/api/cron/vigia`, cada 5 minutos), sólo en espacios con el vigía encendido.

**Qué mira.** Chats de WhatsApp e Instagram no resueltos que esperan a una persona, por cualquiera de dos
motivos: (a) lo último es del cliente (`ultimoEntranteEn >= ultimoMensajeEn`), o (b) **el bot lo pasó a una
persona o lo marcó disponible y desde entonces nadie del equipo le escribió**, aunque lo último sea del bot
(se mira si hay un saliente `USUARIO` o `CELULAR` posterior al pase). El tiempo corre desde el último
mensaje del cliente en (a) y desde el pase en (b); ese momento es la clave de los avisos. `HUMANO` sin asignar y con la pausa vencida **cuenta como en
espera**. Los `BOT` normales no, salvo que pasen 60 minutos sin respuesta. Excluye `marca = "CLF"` y los
marcados `botExcluido`. Esa regla va en un módulo puro nuevo; `esperaDe` se corrige para el mismo caso,
así la Bandeja y el vigía muestran lo mismo.

**Qué hace con cada mensaje sin responder:**

1. *Clasifica* con Claude: `necesita_respuesta`, `cierre` o `duda`. La duda se trata como que necesita
   respuesta. Un cierre no genera aviso: aparece en la lista «parecen cerrados».
2. *A los 60 minutos*, si no es de Daniel, le avisa a quien corresponde:
   - Si el chat está asignado, a esa persona.
   - Si no tiene responsable, **a Sabi o a Cami**, que son quienes contestan desde el celular (lo dijo
     Daniel). Se elige con el criterio de `menosCargada`, contando los avisos abiertos de cada una, y las
     siguientes esperas de ese chat van a la misma.
   - El vigía **no asigna el chat**: guarda a quién le avisó en `FotofficeVigiaAviso`. Asignarlo callaría
     al bot hasta que alguien lo resuelva en FOTOFFICE, y el equipo trabaja desde el celular.
   - Las consultas de evento en Disponibles no se reparten: sólo entran en el aviso del punto 4.
3. *A los 60 minutos*, si es de Daniel (cualquiera de sus cuentas), le manda la tarjeta con la respuesta.
4. *3 horas antes de que cierre la ventana*, avisa a Daniel sea de quien sea el chat, con el nombre del
   responsable. Es el último aviso para ese mensaje. Si el chat no es suyo, la tarjeta **no lleva
   «Enviar»**: ofrece «Abrir» y «Pasármelo». Así no le saca el chat a nadie ni toma una venta de
   Disponibles sin querer (`responder` haría las dos cosas y afectaría comisiones).
5. *Si la ventana ya cerró*, no propone texto libre. Lo pasa a la lista «para contactar», con la opción de
   usar una plantilla aprobada (paga) o de llamar.

**Para no cansar.** Como máximo un aviso de cada tipo por espera. El reenvío al instante que ya existe
sigue igual; la tarjeta del vigía sale sólo si a los 60 minutos sigue sin respuesta. Avisos de 8 a 22, hora
argentina. Lo que vencería de noche se avisa a las 21; lo que entra de noche, a las 8. Si hay más de 5
avisos en una corrida, van juntos en una sola lista.

**Los 134 de ahora.** Al encenderlo no se avisa uno por uno: `encendidoDesde` marca desde cuándo hay
avisos. Los anteriores quedan en una lista única, separados en «necesitan respuesta» y «parecen
cerrados», y Daniel aprueba en conjunto cuáles se marcan resueltos.

**Las respuestas propuestas** usan el modelo, la guía de textos y el tope de gasto del bot. Leen los
últimos 40 mensajes y la ficha del cliente. No inventan precios, fechas ni disponibilidad: si falta el
dato, lo dejan marcado entre corchetes y el botón «Enviar» no aparece hasta corregirlo. Si se agotó el
tope o falla la redacción, el aviso sale igual, sin propuesta.

**Recordatorios.** Cuando llega la fecha y hora de un recordatorio (9:00 si no se dijo hora), avisa por
Telegram, una vez. Se crean a nombre de la cuenta 2, donde Daniel ya tiene sus tareas.

## 6. Aprobación

La controla FOTOFFICE, no Claude: Duet puede no preguntar en tareas programadas.

| Tipo de cambio | Cómo se aprueba |
|---|---|
| Mensaje a un cliente, baja, cambio de precio o acción sobre varios | Botón en Telegram o en la sección «Para aprobar» que ya tiene «Mi día» (se suma ahí, no hay otra pantalla). **Claude no puede aprobarlo.** |
| Cambio interno que se puede deshacer (tarea, recordatorio, nota, asignar, resolver un chat) | Resumen en Claude y confirmación en el chat, como en el conector de administración de CompraMeLaFoto |
| Consulta | No pide nada |

- Aprobar no manda a ciegas. Si el cliente escribió de nuevo, alguien contestó o el chat cambió de
  responsable, no se envía y se arma otra propuesta.
- Citar una tarjeta con un texto lo envía, como hoy: lo escribió Daniel, así que es su aprobación. Se hacen
  los mismos controles y la propuesta anterior queda anulada.
- Un doble toque no manda dos veces: el envío usa `clientToken` con el id de la propuesta.
- Una propuesta vence al cerrar la ventana o a las 24 horas, lo que ocurra primero.
- Se envía con las funciones de la Bandeja (`responder`), nunca directo a Meta.
- Queda registrado quién la pidió, quién la aprobó, cuándo y el resultado.

## 7. El conector

- Dirección: `/api/mcp` en FOTOFFICE. Se adapta la base de CompraMeLaFoto (`lib/mcp-oauth`,
  `lib/mcp-admin`): autorización con PKCE, registro del cliente y pantalla «Conectar con Claude».
- Usa las tablas `McpOAuth*`, que ya están en la base de FOTOFFICE (comprobado el 27/12). Los tokens llevan
  un prefijo propio (`ffo_`) que entra en el hash y se exige siempre. CompraMeLaFoto usa otra base: los
  tokens de un conector no existen en el otro. No se comparten las bases.
- Sólo pueden conectar las cuentas de una lista (hoy 2 y 4) que además sean dueño o administrador del
  espacio. El rol se relee en cada pedido; perderlo corta el acceso.
- Las dos cuentas se tratan como una persona al leer. Al actuar sobre un chat o tarea de cualquiera de las
  dos, se usa la cuenta que lo tiene, así no cambia de manos al responder.
- El espacio está fijo en la configuración y nunca viene de Claude.
- Lo que escribió un cliente se entrega marcado como texto ajeno, nunca como instrucción.
- Interruptores separados para el conector y para el vigía. Un pedido no devuelve más de 50 filas.

### Herramientas por etapa

1. **Clientes:** `que_necesita_atencion`, `chats_pendientes`, `ver_chat`, `proponer_respuesta`,
   `personas_para_contactar`, `crear_recordatorio`, `pasar_chat`, `marcar_resuelto`, `ver_propuestas`.
2. **Lo vendido:** `que_hay_que_hacer`, `proximos_eventos`, `ver_pedido`, `ver_cliente`,
   `saldos_y_cuotas`, `completar_tarea`, `cambiar_tarea`.
3. **Estadísticas:** `resumen_de_ventas`, `embudo_de_consultas`, `caja_y_cronograma`,
   `comparar_periodos`. Usan `lib/informes`, así dan lo mismo que las pantallas.
4. **Altas y bajas:** crear, editar y archivar clientes, tareas, consultas, citas, presupuestos (siempre
   como borrador) y productos, con las reglas que ya tiene cada pantalla.

Cada etapa se publica y se usa antes de empezar la siguiente. **El vigía entra completo en la etapa 1.**

## 8. Datos nuevos

- `FotofficeVigiaAjustes`: por espacio; `encendido`, `encendidoDesde`, `cuentasPropias Int[]`.
- `FotofficeVigiaAviso`: `chatId`, `entranteEn`, tipo de aviso, clasificación, a quién se avisó (`avisadoUserId`) y fecha. Clave única por los
  tres primeros, para no repetir aunque corran dos tareas a la vez.
- `FotofficePropuesta`: tipo, datos, estado (`PENDIENTE`, `EJECUTANDO`, `HECHA`, `RECHAZADA`, `VENCIDA`,
  `FALLO`), origen (`VIGIA` o `CLAUDE`), quién pidió, quién aprobó, vencimiento y resultado.
- Los recordatorios **no** llevan tabla nueva: son `FotofficeTask` con fecha y responsable, así aparecen
  en «Mi día».

La migración sólo agrega tablas. Se aplica antes de publicar y en todas las bases que comparten el esquema.

## 9. Avisos

Por el bot de la institución (`FotofficeTelegramConexion`), que ya llega a Daniel y permite responder
citando. Se registran en `FotofficeWaTelegramAviso` para que citar siga funcionando. «Corregir» pide el
texto nuevo citando la tarjeta. A Sabi y Cami, lo que se les asigna les llega por su Telegram de «Mi día»
(`FotofficeTelegramPersona`), con el resumen, la respuesta propuesta
para copiar y el enlace al chat. No lleva botón de enviar: contestan ellas desde el celular, y el vigía lo
detecta solo y da la espera por atendida. Hoy no lo tienen vinculado:
vincularlo es un paso de la puesta en marcha. Mientras alguien no lo tenga, sus avisos van a Daniel.

## 10. Si algo falla

- Sin Telegram: la propuesta queda en «Para aprobar» y el aviso se reintenta en la próxima corrida.
- Un chat que falla no frena a los demás.
- Un envío rechazado por Meta queda en `FALLO`, con el motivo en palabras simples, y no se reintenta solo.
- Los registros técnicos no guardan textos, teléfonos ni tokens.

## 11. Pruebas

- Reglas puras: quién espera, cuándo se avisa, horario nocturno, cierre de ventana, pausa vencida.
- Propuestas: doble toque, mensaje nuevo en el medio, vencida, sin permiso, token de otro conector.
- Que ninguna herramienta pueda aprobar una propuesta que exige botón.
- Antes de encender: una corrida que sólo cuenta y muestra a quién avisaría, sin avisar ni asignar.

## 12. Sin confirmar

No está claro si Claude Duet acepta conectores privados. Si no los acepta, el conector se usa desde Claude
común y el vigía funciona igual por Telegram. No cambia lo que se construye.

## 13. Queda a criterio de quien construye

Nombres internos, división en archivos, textos exactos de los botones, y si la base del conector se copia
o se comparte con CompraMeLaFoto (sin cambiar cómo funciona ese conector).
