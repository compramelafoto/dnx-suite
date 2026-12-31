# Punto de digitalización de Lavalle 525 (Eve)

Fecha: 07/12/2026. Pedido de Daniel en la charla del 07/12. Las decisiones de Daniel están marcadas
«(Daniel)»; las mías, «(mía)».

## Para qué

DNX Estudio suma un segundo lugar para digitalizar VHS, DVD y CD: la casa de Eve, en Lavalle 525,
Rosario. Eve se sumó al equipo para ventas y **digitaliza ella misma**: el cliente le deja el
material y vuelve a retirarlo ahí (Daniel). Atiende de 8 a 19 h, siempre con cita previa (Daniel).

El WhatsApp sigue siendo uno solo (341 341-9869, lo atiende el bot). Lo que se busca es que el bot
coordine el día y el horario con el cliente, se lo consulte a Eve por Telegram y le confirme al
cliente sin que nadie tenga que intervenir: «que quede todo aceitado» (Daniel).

## Objetivos

1. El bot sabe que hay dos lugares para digitalizar VHS, DVD y CD: el estudio (San José 1672) y
   Lavalle 525. **El cliente elige** (Daniel). Al estudio se puede ir sin turno, como hoy; a Lavalle,
   sólo con cita previa de 8 a 19 h.
2. En los dos lugares el material se puede llevar en persona o mandarlo por Uber, con el viaje a
   cargo del cliente (Daniel).
3. Si elige Lavalle, el bot pregunta qué día y a qué hora quiere ir, se lo consulta a Eve en un
   **grupo de Telegram de Lavalle** (Daniel, Eve y el bot) y le confirma al cliente sólo cuando
   alguien del grupo dice que sí.
4. El retiro del trabajo terminado se coordina igual: se retira en Lavalle, con cita previa.
5. Los trabajos de Lavalle quedan a cargo de Eve de punta a punta, en su propio flujo.

## Lo que no entra

- Casetes de audio, rollos y demás medios: siguen siendo sólo del estudio. Lavalle recibe nada más
  VHS, DVD y CD (Daniel).
- Que cada persona conecte su propio Telegram: se eligió el grupo (Daniel).
- Comisión o liquidación a Eve: no se habló; queda fuera.
- El perfil de Google Business del punto: lo hizo otra sesión (creado el 07/12, sin verificar).
- Grabar CD o DVD nuevos: la guía hoy dice que no. Daniel contó que Lavalle «va a ser un punto de
  grabación de CDs y DVDs»; lo leo como digitalizar CD y DVD. **Pregunta abierta (ver al final).**

## Lo que sería un fracaso aunque funcione

- Que el bot le confirme a un cliente un día u horario que nadie del grupo aceptó.
- Que Eve vea en el grupo las cotizaciones de XV o bodas: esas siguen yendo sólo al chat privado de
  Daniel.
- Que un cliente quede esperando la confirmación sin que nadie se entere.

## Cómo está hoy (lo que se toca)

- **Bot:** guía en `lib/bandeja/bot/guia.ts` (sección TRABAJOS CON MATERIAL FÍSICO) y herramientas
  en `lib/bandeja/bot/herramientas.ts` (`datos_del_estudio`, `armar_pedido`, `pasar_a_persona`…).
- **Telegram:** un solo bot por negocio (`FotofficeTelegramConexion`, único por workspace) con un
  solo chat privado (el de Daniel), vinculado con `/start <código>`. El webhook
  (`app/api/webhooks/telegram/[conexionId]/route.ts`) ya entiende botones (`BOTON`) y respuestas
  citando un mensaje del bot (`RESPUESTA`). Hoy `START` sólo vincula chats privados.
- **Trabajos:** cada renglón de un pedido del bot abre un trabajo (`FotofficeProyecto`) en el flujo
  que indica la regla del producto. Cada etapa del flujo puede tener responsable
  (`FotofficeStage.responsableUserId`, etapa 3 de Proyectos) y la persona recibe el aviso «Te
  pasaron un trabajo» y el resumen del día.
- **Eve:** usuario 1123 («Eve», STAFF de DNX Estudio desde el 02/12). Le falta el rol con
  `digitalizacion:MANAGE` para usar la grabadora (`/digitalizacion/grabar`) desde su casa.

## Formas de resolverlo que se miraron

| Forma | A favor | En contra |
|---|---|---|
| **A. Grupo de Telegram por punto (elegida, Daniel)** | Eve se entera al instante; Daniel ve todo y puede contestar si ella no puede; poco código: un chat más vinculado al mismo bot | Cada punto nuevo es un grupo nuevo |
| B. Telegram propio de cada persona | Sirve también para Cami y Sabina | Más código (vincular cada persona); Daniel no ve lo de Lavalle |
| C. Sin Telegram: Eve mira la Bandeja | Nada nuevo | Eve tendría que estar mirando; no cumple «que quede aceitado» |

## Qué se construye

### 1. El punto de recepción (dato configurable)

Tabla nueva `FotofficePuntoRecepcion` (mía): workspace, nombre («Lavalle 525»), dirección y
localidad, horario (desde 8, hasta 19, días de la semana; texto para el bot), medios que recibe
(VHS, DVD, CD), cita previa (sí), responsable (usuario), flujo de trabajos (circuito), chat de
Telegram del grupo y su código de vínculo, activo.

En Configuración → WhatsApp (o Telegram), una sección corta «Puntos de recepción» para darlo de
alta, editarlo y vincular el grupo (mía). El estudio principal no se carga acá: sigue siendo el de
`datos_del_estudio`.

### 2. Vincular el grupo de Telegram

Botón «Vincular grupo de Telegram» en el punto: genera un código y muestra el enlace
`t.me/<bot>?startgroup=<código>`. Daniel lo abre, elige el grupo (o lo crea con Eve) y Telegram
agrega el bot y manda `/start <código>` en el grupo. El webhook acepta ese `START` en un chat que
no es privado sólo si el código coincide con un punto, y guarda el chat del grupo en el punto
(mía). El vínculo del chat privado de Daniel no cambia.

### 3. El bot ofrece los dos lugares

- `datos_del_estudio` devuelve también los puntos activos (dirección, horario, medios, cita previa).
- Guía: cuando alguien quiere digitalizar VHS, DVD o CD, el bot le cuenta en una línea que puede
  llevarlo al estudio o a Lavalle 525 (con cita previa de 8 a 19 h), y que también lo puede mandar
  por Uber a su cargo. Pregunta cuál le queda mejor. Con casetes de audio o rollos, sólo el estudio.
- El precio es el mismo en los dos lugares (mía; Daniel no dijo lo contrario).

### 4. Coordinar el día: herramienta `coordinar_visita_punto`

El bot la usa cuando el cliente eligió Lavalle y dijo día y hora. Datos: tipo (ENTREGA o RETIRO),
fecha, hora, nombre del cliente, qué trae (cantidad de VHS, DVD, CD). El servidor:

- Controla que el día y la hora estén dentro del horario del punto y en el futuro; si no, le dice al
  bot qué horario ofrecer.
- Guarda la coordinación (tabla nueva `FotofficeCoordinacionPunto`, mía): punto, chat de WhatsApp,
  tipo, fecha y hora pedidas, detalle, estado PENDIENTE, mensaje de Telegram, quién contestó.
- Manda al grupo:

  ```
  📼 Entrega en Lavalle 525
  María Gómez · 3 VHS y 1 DVD
  Quiere ir el jueves 10/12 a las 17 h
  [ Sí, puede ]  [ Otro horario ]  [ Ese día no ]
  ```

- Le devuelve al bot «decile que se lo confirmamos en un rato». El bot nunca confirma por su cuenta.
- **Envío por Uber** (mía): si el cliente lo manda por Uber a Lavalle, también se coordina con el
  grupo (tipo ENVIO_UBER), porque alguien tiene que estar para recibirlo. Lo mismo para devolverlo
  por Uber (tipo RETIRO con «por Uber»).
- **Siempre hay pedido** (mía): antes de coordinar una ENTREGA, el bot arma el pedido con
  `armar_pedido` y el punto (cantidad de VHS, DVD y CD × precio), aunque el cliente todavía no pague.
  Así el trabajo de Eve existe desde el primer día y el RETIRO lo encuentra. La coordinación guarda
  el pedido.

### 5. Lo que pasa con cada botón

- **Sí, puede:** la coordinación pasa a CONFIRMADA y el cliente recibe por WhatsApp «¡Listo! Te
  esperamos el jueves 10/12 a las 17 h en Lavalle 525, Rosario.». En el grupo queda «Confirmado por
  Eve».
- **Otro horario:** el bot pide en el grupo «¿Qué horario le proponemos?». La respuesta citando ese
  mensaje se le pasa al bot, que se la ofrece al cliente con sus palabras; si el cliente acepta, se
  vuelve a consultar al grupo (mía: siempre pasa por el grupo).
- **Ese día no:** el cliente recibe «Ese día no podemos, ¿qué otro día te queda bien?» y el bot
  sigue la charla.
- Queda registrado quién tocó cada botón.
- **Quién puede contestar** (mía): cualquier persona del grupo vinculado. El grupo es privado y lo
  arma Daniel. Se guarda el nombre de Telegram de quien tocó el botón; no hace falta atar usuarios de
  Telegram con usuarios de FOTOFFICE. Hoy el código sólo acepta botones del chat privado de Daniel
  (`deId === conexion.chatId`): hay que aceptar también los del chat del grupo de un punto, y sólo
  para coordinaciones de ese punto.

### 6. Si nadie contesta

Si la coordinación sigue PENDIENTE 60 minutos dentro del horario del punto, el bot la vuelve a
mandar al grupo con «⏰ Sigue esperando respuesta» (una sola vez, mía). Pedidos fuera de horario
esperan al día siguiente a las 8. Al cliente no se le dice nada más hasta que haya respuesta.

### 7. Los trabajos quedan con Eve

- Flujo nuevo «Digitalización Lavalle» (mía), con todas sus etapas a cargo de Eve. El punto apunta a
  ese flujo. Las etapas tienen que llevar los mismos nombres que usa el avance automático de
  digitalización (`lib/digitalizacion/etapas-automaticas.ts`: «grabad…», «subido»/«nube», «listo para
  retirar»).
- Sin `retiraEnLocal` en ese flujo (mía): si no, los trabajos de Lavalle aparecerían en «Listo para
  retirar» del Mostrador del estudio.
- El texto de `armar_pedido` hoy le dice al bot «recordale que lo trae al estudio»: con punto, tiene
  que decir Lavalle 525 y la cita previa.
- Cuando el bot arma el pedido de digitalización de un cliente que eligió Lavalle, `armar_pedido`
  recibe el punto: los trabajos de esos renglones se abren en el flujo del punto, el pedido guarda el
  punto y se retira ahí (mía).
- A Eve le llega el resumen del día como al resto del equipo. El aviso «Te pasaron un trabajo»
  (`avisarTrabajoRecibido`, correo) hoy NO sale cuando el bot abre un trabajo
  (`crearPedidoDeCatalogoDesdeWhatsapp`): hay que agregarlo al alta desde WhatsApp cuando la primera
  etapa tiene responsable. Además, en el grupo de Telegram sale «📼 Nuevo trabajo: María Gómez, 3 VHS
  y 1 DVD» (mía).
- A Eve se le da el rol con `digitalizacion:MANAGE` para grabar desde su casa (Daniel lo confirma
  al aprobar este diseño).

### 8. El retiro

Cuando Eve termina, avisa al cliente con el botón que ya existe («avisar que está listo»). Si el
cliente pide pasar a buscarlo, el bot usa `coordinar_visita_punto` con tipo RETIRO y todo sigue
igual que la entrega.

## Lo que queda para quien lo construya

- Nombre exacto de tablas, campos y pantallas; migración aplicada a mano y registrada, como siempre
  en FOTOFFICE.
- Cómo se pasa el texto de «Otro horario» al bot (mensaje de sistema en el chat).
- Mensaje al cliente si pasaron más de 24 h desde su último mensaje: no se puede mandar texto libre;
  en ese caso se avisa en el grupo para que lo contacten a mano (mía).

## Preguntas que estaban abiertas (todas respondidas)

1. ~~Cobro en Lavalle~~ **Respondida (Daniel, 07/12):** se cobra por transferencia, con los mismos
   datos de DNX que da hoy `armar_pedido`. Eve no cobra en efectivo; el bot pide el comprobante por
   WhatsApp como siempre y el saldo se transfiere antes de retirar (mía: así Eve entrega sin tener
   que controlar pagos).
2. ~~Plazo~~ **Respondida (Daniel, 07/12):** los mismos plazos que en el estudio. Hoy eso es VHS en
   hasta 7 días y, para DVD y CD, sin plazo prometido.
4. ~~Días~~ **Respondida (Daniel, 07/12):** de lunes a sábado, de 8 a 19 h. Domingos no. Feriados:
   tampoco (mía, si hay lista de feriados a mano; si no, el grupo contesta «Ese día no»).
3. ~~Grabar discos~~ **Respondida (Daniel, 07/12):** no se graban discos nuevos. De los CD y DVD se
   pasa la información a pendrive o a una carpeta de Drive. La regla actual de la guía queda igual.
