# Galería de pruebas y portal del cliente de FOTOFFICE — diseño

Fecha: 01/12/2026. Diseño conversado con Daniel con maquetas en el navegador (portadas, grillas, selección, entrega y portal).

## 1. Intención

Daniel quiere una plataforma de galerías como **Alboom Proof**, pero conectada con FOTOFFICE, para que **todo lo del cliente quede ordenado en un solo lugar**: su pedido, su contrato, sus pagos, sus galerías y el avance de cada trabajo a medida que se cumplen las etapas.

Lo que el cliente tiene que poder hacer:
- ver sus trabajos;
- elegir las fotos para el álbum;
- aprobar el álbum;
- tener sus fotos de respaldo para descargar en baja.

Lo que necesita el estudio (el usuario de Daniel, DNX Estudio): guardar también los originales en alta.

La presentación es prioridad. En sus palabras: «una excelente y moderna presentación de la galería, no quiero nada así nomás», con una experiencia «excelente y muy simple».

## 2. Estado actual (verificado el 01/12/2026 en `origin/main` y en la base de producción)

**La galería ya está construida**, entre el 10 y el 11/10/2026, siguiendo el modelo de Alboom Proof:
- Código: `lib/galerias/*`, `app/(shell)/galerias/*`, `app/w/[workspaceSlug]/galeria/[token]/*` y `components/galeria-publica/*`.
- Tablas: `FotofficeGaleria*`, con cinco migraciones aplicadas en la base de FOTOFFICE (rama Neon `development`) entre el 11 y el 20/10.

Qué hace hoy:
- **Tres tipos de galería** (`kind`): SELECCION, ENTREGA y ALBUM.
- **Selección:** libre o por cantidad, con comentarios por foto, revisión y envío, «Finalizar» y «Reactivar». Exporta la selección para Lightroom y como CSV.
- **Venta de fotos extra** con Mercado Pago, que se acredita en la Caja.
- **Entrega** de fotos y videos, con descarga de la vista y ZIP por correo en partes de 1 GB.
- **Álbum por rondas**, con comentarios con pin sobre la lámina y «Aprobado» o «Pedir cambios».
- Pedido de copias impresas.
- Publicación desde DNX FLUX.

Cómo funciona por dentro:
- **Acceso:** un enlace personal por cliente, `FotofficeGaleriaCliente.tokenHash`, con un tope de 30 clientes por galería. No hay contraseña ni PIN.
- **Archivos:** van al bucket privado `fotoffice-private` (R2). Hay tres versiones de cada foto: el **original**, que siempre se guarda; la **vista** de 2048 px, que es la única que el cliente descarga; y la **miniatura** de 480 px. No hay borrado automático. La subida privada funciona en producción: `FotofficeArchivoTrabajo` tiene 154 filas, la última del 30/11.
- **Presentación:** pobre. La galería va dentro del marco del sitio público, con una portada de ancho completo de hasta 55vh y una grilla cuadrada. No tiene temas, modo oscuro, presentación de diapositivas, secciones ni marca de agua.
- **Uso:** **0 galerías creadas en producción.** Nadie la usó con un cliente real.

**No existe un portal del cliente.** Cada cosa tiene su propio enlace con token: `pedido/[token]`, `contrato/[token]`, `presupuesto/[token]`, `recibo/[token]`, `archivos/[token]`, `videos/[token]` y `galeria/[token]`. `Client.userId` existe, reservado para «el portal del cliente», pero no lo lee nadie. `/portal/*` es el portal del **socio** de una asociación, que es otra cosa.

**Alboom Proof:** la cuenta de DNX tiene unas 700 galerías y 334 GB (`docs/alboom/10-alboom-proof-cuenta-dnx.md`). El 10/10 se decidió no migrarlas; **el 01/12 Daniel revocó esa decisión** (§10.1 y §12). `/proof/*` redirige a `dnxfotografia.alboompro.com` mientras Alboom exista (`lib/website/redirecciones-reglas.ts`).

Referencias de mercado: el análisis de Alboom está en `docs/alboom/06` y `07`. Pixieset y SmugMug se investigaron en esta sesión y se resumen en el §5.

## 3. Objetivos, no objetivos y antiobjetivos

**Objetivos**
1. Que la galería se vea como un producto de primera línea, al nivel de Pixieset o mejor, en la computadora y en el celular.
2. Que estén disponibles **todas** las opciones de presentación: el fotógrafo elige una predeterminada y la puede cambiar en cada galería.
3. Que la selección para el álbum funcione con listas con tope, plazo y recordatorios.
4. Que el cliente tenga su respaldo en baja y el estudio su archivo de originales en alta.
5. Un **portal del cliente** que junte trabajos y su avance, galerías, pagos y documentos, con una sola acción destacada: «Te toca a vos».
6. Traer las ~700 galerías de Alboom Proof, ordenadas por cliente, y avisarle a cada cliente (§12).
7. Que el cliente pueda entrar de todas las formas que ofrece Alboom (enlace, contraseña o cuenta), con el enlace como opción predeterminada.

**No objetivos (por ahora)**
- Rediseñar las galerías de CompraMeLaFoto. Daniel lo quiere más adelante, en una tarea aparte.
- Aplicación nativa, reconocimiento facial y complemento (plugin) de Lightroom.
- Tienda nueva. La venta de fotos extra y las copias impresas que ya existen se conservan como están.

**Antiobjetivos (sería un fracaso aunque funcione)**
- Que se vea «así nomás»: botones redondeados grandes, botones naranja, el estilo actual de CompraMeLaFoto.
- Que el cliente se pierda o tenga que llamar al estudio para entender qué hacer.
- Pantallas llenas de opciones. Lo que casi nunca se toca va escondido.
- Romper lo que ya funciona: cobro, rondas del álbum, ZIP, enlaces existentes.

## 4. Restricciones

- **Sin staging:** se publica directo a producción. Cada migración SQL se aplica a mano en la base de FOTOFFICE, rama `development` (`br-old-rain-adwthzng`), **antes** de publicar el código, y se registra con el checksum del archivo. Es el mismo procedimiento de `packages/db/docs/MIGRACION-ETAPA-7-GALERIA-*.md`.
- El `main` local está muy atrasado. Se trabaja siempre desde `origin/main` y en una copia de trabajo aparte (worktree).
- `tsc` se queda sin memoria en la Mac: el control de tipos lo hace el CI.
- La versión de Next.js tiene cambios que rompen lo conocido. Antes de escribir código hay que leer la guía en `node_modules/next/dist/docs/` (lo indica `AGENTS.md`).
- Todo texto visible va en español, claro, sin términos técnicos para el cliente.
- Nada es público: las fotos se sirven siempre con enlaces firmados que vencen, como hoy.

## 5. Enfoques considerados

1. **Mejorar la galería existente y sumar el portal encima (ELEGIDO por Daniel).** Conserva lo difícil y ya probado (cobro con Mercado Pago, rondas, ZIP, tokens, subida privada) y agrega lo nuevo en cuatro etapas que se pueden usar apenas se publican. A cambio, hay que convivir con decisiones del modelo actual: por ejemplo, la selección hoy es una sola lista por cliente.
2. **Rehacer la galería desde cero.** Queda todo nuevo, pero descarta trabajo que funciona y demora mucho más el primer uso real. Descartado.
3. **El mismo enfoque que el 1, pero empezando por el portal.** El orden general se vería antes, pero la acción principal del portal, elegir fotos, llevaría a una galería que todavía se ve plana. Descartado como orden.

**Lo que se tomó de cada plataforma** (en espíritu, sin copiar marcas ni diseños exactos):
- De Alboom: todas las opciones de prueba (plazo, recordatorios, contraseña, galería pública o privada, Área de Clientes con interruptores).
- De Pixieset: portadas tipo tapa de revista con punto de foco, temas armados, listas con tope, código PIN de descarga, ícono de «ya descargada», ZIP con aviso por correo, vencimiento con aviso, ayuda la primera vez.
- De SmugMug: el modo relato y el archivo ilimitado de originales como valor para el estudio.
- Lo que ninguna de las tres tiene, y diferencia a FOTOFFICE: **un único portal que junta galería, contrato, pagos y avance del trabajo.**

## 6. Principios visuales (decididos por Daniel)

- **Botones rectangulares con borde fino**, sin redondeo y con texto chico en mayúsculas con letras espaciadas («VER GALERÍA», «ENTRAR»). Hay dos variantes: borde fino sobre el fondo y relleno negro con letra blanca. Nada de píldoras ni de botones redondeados grandes.
- **Blanco y negro.** No se usa naranja ni colores de acento llamativos.
- **Verde sobrio sólo para lo hecho:** el tilde de las fotos elegidas, las etapas cumplidas, la marca de «ya descargada» y lo pagado. Valor de referencia `#2e7d4f`.
- **Letra clásica con serifa en los títulos.** En las maquetas se usó Cormorant Garamond y Playfair Display. Los textos usan una sin serifa limpia (Inter en las maquetas). Las fuentes van alojadas localmente, sin Google Fonts (regla de la suite).
- **Simplicidad:**
  - un solo botón principal por pantalla;
  - todo viene configurado con valores razonables;
  - lo poco usado va en «Más opciones», cerrado;
  - textos cortos.
- **La galería se ve a pantalla completa, fuera del marco del sitio público.** Muestra el logo o el nombre del estudio, con discreción.

Las maquetas aprobadas están en el scratchpad de la sesión del 01/12 (`portadas.html`, `grillas.html`, `seleccion-listas-v3.html`, `entrega.html`, `portal.html`). Son una referencia de intención, no de píxeles.

## 7. Diseño por etapas

La migración desde Alboom Proof corre en paralelo (§12).

Cada etapa es una entrega aparte (un PR, con su migración si la lleva) y se prueba con una galería real de DNX Estudio antes de pasar a la siguiente.

### Etapa 1 — Presentación

**Portadas:** las cuatro están disponibles.

| Portada | Cómo es |
|---|---|
| **A · Tapa de revista** | Foto a pantalla completa con degradado abajo. Encima, en texto chico, el estudio y la fecha; el nombre grande con serifa; el botón «VER GALERÍA» con borde. |
| **B · Partida** | Foto a un lado y datos al otro: tipo de evento, nombre, lugar, cantidad de fotos y de secciones, y botón «ENTRAR». En el celular la foto va arriba. |
| **C · Marco** | Fondo blanco con la foto enmarcada al centro, como en un libro de arte. |
| **D · Noche** | Fondo oscuro con la foto atenuada, el nombre abajo a la izquierda y las acciones «▶ PRESENTACIÓN» y «VER FOTOS →». Toda la galería queda en tema oscuro. |

**Grillas:** las tres están disponibles.

| Grilla | Cómo es |
|---|---|
| **Cuadrada** | Todas las fotos del mismo tamaño, recortadas. |
| **Justificada** | Cada foto con su proporción real y sin recorte, en filas parejas. |
| **Relato** | Fotos grandes alternadas con el título de cada sección y una frase del fotógrafo. Sirve para mostrar; para elegir, un botón cambia a la grilla cuadrada o a la justificada. |

**Configuración:** el estudio elige una portada y una grilla predeterminadas en Configuración → Galería (`FotofficeGaleriaAjustes`). Cada galería puede cambiarlas.

**Foto de portada:** el estudio elige cualquier foto de la galería o sube otra que no forma parte de ella. Después toca el **punto de foco**, el lugar que nunca se puede cortar. Una vista previa muestra al instante cómo queda en computadora y en celular. Desde la misma pantalla se cambian la portada y la grilla. Hoy existe `coverFotoId`; hay que sumar el punto de foco (x, y en porcentaje) y la posibilidad de una portada subida aparte.

**Secciones dentro de la galería:** por ejemplo «Ceremonia», «Fiesta», «Retratos», cada una con un texto opcional. Se ordenan y las fotos se asignan a una sección. Aparecen como pestañas finas arriba de la grilla, o como títulos en el modo relato. Lleva un modelo nuevo de sección y `seccionId` en la foto. Es opcional: una galería sin secciones se ve como una sola.

**Presentación de diapositivas:**
- pantalla completa;
- anda también en el celular, cosa que en Pixieset no;
- música opcional que sube el estudio (MP3);
- la opción de una biblioteca de música queda a criterio del constructor (§9).

**Visor de foto grande:** se conservan las flechas, el teclado y el deslizar con el dedo. En el celular las acciones van abajo.

**Se mantiene** la protección básica contra copiar y la regla de que la galería no se indexa en buscadores.

### Etapa 2 — Selección

**Listas de selección**
- El estudio define las listas por galería, por ejemplo «Álbum: 40», «Retoque: 10» o «Para regalar» sin límite. Cada lista tiene un nombre, un tope opcional y un mínimo opcional.
- Hay una lista predeterminada, «Selección», que reemplaza el comportamiento actual.
- Una foto puede estar en varias listas.
- La selección pasa a guardarse por lista (`FotofficeGaleriaSeleccion` suma `listaId` y la unicidad pasa a ser galería + foto + lista en el modo compartido, o cliente + foto + lista en el modo «cada persona por su cuenta»; ver §10.2). Como hay 0 filas en producción, la migración no tiene datos que convertir.

**Cómo se ven las listas (versión A, «Pestañas finas», elegida por Daniel)**
- Arriba de la grilla, el nombre de cada lista en mayúsculas chicas, con su contador («ÁLBUM 32 / 40»).
- La lista activa va en negro y debajo tiene una línea finita que se llena según el avance.
- Al costado: «Quedan 9 días».
- Abajo, una barra fija con el contador de la lista activa y el botón «REVISAR Y ENVIAR».

**Cómo se marcan las fotos**
- Una foto sin elegir lleva un círculo blanco finito.
- Una foto elegida lleva un **círculo verde con tilde**.
- La pertenencia a otras listas se ve en la foto grande o al pasar el mouse.

**Foto grande en el celular:** debajo de la foto hay un botón por lista («✓ Álbum», «+ Retoque»), «Agregar nota» y se desliza para pasar de foto. Las notas por foto son los comentarios que ya existen.

**Al pasar el tope** el estudio elige qué pasa: se bloquea, o se avisa que las fotos extra se cobran. Lo segundo se conecta con la venta de extras que ya existe.

**Revisar y enviar**
- Resumen por lista, con tilde verde si está completa y cuántas fotos llevan nota.
- Miniaturas de lo elegido y un mensaje opcional para el estudio.
- El botón «ENVIAR SELECCIÓN».
- Después del envío, sólo el estudio puede reabrir (ya existe).

**Plazo y recordatorios**
- Plazo de la galería (o por persona en el modo «cada persona por su cuenta»), con un valor predeterminado en días.
- Recordatorios automáticos a los 7, 3 y 1 día antes del vencimiento, por correo, con la marca del estudio.
- Cuando vence, la selección queda en pausa y en sólo lectura, con el mensaje «Escribinos para reabrirla». El estudio puede extender el plazo con un clic, por ejemplo «+7 días» o eligiendo una fecha.
- WhatsApp: botón manual en el panel (§10.2).

**Ayuda la primera vez:** tres tarjetas cortas que explican cómo elegir, cómo anotar y cómo enviar. Se pueden saltear y no vuelven a aparecer.

**«Nuestras preferidas»:** el estudio marca fotos sugeridas, que se ven con una estrella y aparecen como filtro.

**Guardado automático:** el cliente puede cerrar y seguir otro día desde el mismo enlace. Ya funciona así.

**Al enviar,** se mantiene lo que existe: aviso al estudio, copia al cliente y la lista lista para pegar en Lightroom, ahora separada por lista.

### Etapa 3 — Entrega, descargas y archivo de originales

**Lo que ve el cliente en la galería de entrega**
- Un botón principal, «DESCARGAR TODO», en tamaño para pantalla y redes (la vista).
- Al lado: la cantidad de fotos, el peso total, «Elegir secciones» y «Disponible hasta el …».
- Una flecha de descarga en cada foto. Las que ya se bajaron llevan un **tilde verde**.
- Si la descarga es grande, se usa el ZIP por correo que ya existe: «te mandamos un correo, podés cerrar la página».

**Tamaños de descarga**
- *Para pantalla y redes* (2048 px): es el respaldo en baja y está siempre disponible en la entrega.
- *Para imprimir* (original): sólo si el estudio lo habilita o lo vende.

**Opciones del estudio en cada galería.** Todas vienen configuradas de antemano. A la vista quedan tres:
1. **Guardar los originales en alta.** En DNX Estudio, siempre. En los demás estudios, los originales se guardan **30 días** y después se borran, salvo que el cliente pague la extensión. Ver el §13.3 y el §14.
2. **Descarga del cliente:** sin descarga, sólo pantalla y redes, también tamaño completo, o sólo las elegidas.
3. **Vencimiento de la galería.** Por defecto, 12 meses. Antes de vencer le llega un aviso al cliente y el estudio puede extenderla.

En «Más opciones», cerradas:
- **Código de descarga:** cuatro números, que se piden una sola vez por sesión del navegador. Sirve para compartir la galería con la familia sin que se pueda descargar.
- **Límite de descargas** por persona.
- **Marca de agua** con el logo del estudio sobre la vista mientras el cliente elige. En la entrega se quita. Requiere generar una versión aparte con la marca, para no tocar la vista que se entrega.

**Vencimiento**
- Cuando vence, el cliente deja de ver la galería; se le muestra una página amable con el contacto del estudio.
- Avisos al cliente y al estudio unos días antes, por ejemplo 15 y 3.
- El aviso al estudio es una oportunidad de venta, por ejemplo extender la galería o vender el respaldo.

**Archivo de originales (sólo lo ve el estudio)**
- Una pantalla nueva con el espacio usado frente al disponible y la lista de trabajos: fecha, cantidad de fotos, peso y estado («galería activa», «galería vencida, original guardado»).
- Acciones: «DESCARGAR ORIGINALES», que usa el ZIP en partes que ya existe, y «REABRIR GALERÍA».
- Si una galería tiene «Guardar los originales en alta» apagado, sus originales se borran un tiempo después de vencida. El plazo de gracia lo fija el constructor, con 30 días como punto de partida. Antes se avisa al estudio.
- El tope de espacio por estudio depende del plan de FOTOFFICE (§10). Para DNX Estudio, sin tope práctico: el costo de R2 es de unos 0,015 USD por GB al mes, así que 334 GB salen alrededor de 5 USD.

### Etapa 4 — Portal del cliente

**Para qué sirve:** un enlace por cliente (por `Client`) que junta todo lo suyo con el estudio. Los enlaces sueltos que ya existen siguen funcionando; el portal los reúne.

**Pantalla** (orden de arriba hacia abajo; en la computadora, lo de abajo va en dos columnas)
1. «Hola, {nombre}» y el nombre del estudio.
2. **«Te toca a vos»:** un recuadro con borde y **una sola acción**, con su foto, su explicación y su botón. Orden de prioridad propuesto:
   1. firmar el contrato;
   2. pagar un saldo vencido;
   3. aprobar el álbum;
   4. elegir fotos, primero la de plazo más próximo;
   5. pagar el próximo saldo;
   6. descargar la entrega nueva.

   Si no hay nada pendiente, el recuadro no aparece.
3. **Mis trabajos:** cada proyecto (`FotofficeProyecto`) con su nombre, su fecha, la entrega prometida y una **línea de avance por etapas**. Las etapas cumplidas van en verde, la actual con un círculo negro y las próximas en gris. En el celular la línea va en vertical. Los trabajos terminados muestran «✓ Terminado y entregado».
4. **Galerías:** tarjetas con la portada, el nombre y el estado («elegir fotos», «entrega», «álbum disponible en abril»).
5. **Pagos:** total, pagado con barra verde, saldo con vencimiento y el botón «PAGAR SALDO», que usa el cobro con Mercado Pago que ya existe en `pedido/[token]`.
6. **Documentos:** contrato (firmado el …), presupuesto y recibos. Cada uno abre su página actual.

**Avance de los trabajos**
- Sale de las etapas del circuito de trabajo (`FotofficeCircuit` / `FotofficeStage`) y del avance automático que ya existe (`lib/proyectos/avance.ts`).
- Cada etapa suma un **nombre para el cliente** («Elegís fotos» en lugar del nombre interno) y la opción **visible para el cliente**. Las etapas internas, como «Edición en curso», se pueden ocultar.
- Si no se configura nada, se muestra el nombre interno.

**Qué secciones ve el cliente:** el estudio lo elige, como los nueve interruptores del Área de Clientes de Alboom. Las opciones son trabajos, galerías, pagos, contrato, presupuestos, recibos, agenda y editar sus datos. Se configura en Configuración → Portal del cliente.

**Cómo entra el cliente.** Hay tres formas, como en Alboom; el estudio elige la predeterminada y la puede cambiar por cliente.

| Forma | Cómo funciona |
|---|---|
| **Enlace personal** (predeterminada) | Un token con hash, igual que los demás enlaces, que se envía por WhatsApp (wa.me) o por correo. Si el cliente lo pierde, pone su correo en la página de entrada y le llega uno nuevo. Nunca se revela si el correo existe. |
| **Enlace + contraseña** | El enlace y además una contraseña que fija el estudio. |
| **Cuenta del cliente** | Correo y contraseña propios del cliente, con recuperación por correo, usando `Client.userId`. |

En las galerías se mantiene el enlace personal de cada cliente de la galería. Con el portal, al entrar desde ahí el cliente no tiene que volver a identificarse.

**Desde la ficha del cliente y del proyecto,** el estudio tiene «Compartir portal» (WhatsApp y correo) y «Ver como el cliente».

## 8. Qué se reusa y qué se agrega en datos (orientativo)

**Se reusa:**
- todo `FotofficeGaleria*`;
- tokens con HMAC y hash;
- `almacen.ts` y los enlaces firmados;
- ZIP en partes;
- cobro y acreditación;
- rondas;
- circuitos y etapas;
- pedidos, cobros y contratos.

**Se agrega**, como mínimo:

| Etapa | Qué se agrega |
|---|---|
| Etapa 1 | Ajustes de portada y grilla predeterminadas; por galería, portada, grilla, punto de foco y portada subida; secciones (modelo nuevo y `seccionId` en la foto); música de la presentación. |
| Etapa 2 | Listas (modelo nuevo y `listaId` en la selección); plazo y recordatorios enviados por cliente de la galería; marca «preferida del estudio» en la foto. |
| Etapa 3 | Vencimiento de la galería; código de descarga con hash; límite de descargas; registro de descargas por foto (para el tilde); interruptor de guardar originales; versión con marca de agua. |
| Etapa 4 | Acceso al portal por cliente (token con hash, forma de entrada, contraseña con hash); interruptores del portal por estudio; nombre para el cliente y visibilidad en `FotofficeStage`. |

El diseño exacto de las tablas lo hace el plan de cada etapa.

## 9. Queda a criterio del constructor

- Nombres de tablas, columnas y archivos, siguiendo las convenciones de `lib/galerias`.
- Fuentes exactas, siempre con serifa clásica en los títulos, alojadas localmente.
- Cómo se arma la grilla justificada y su comportamiento en el celular.
- Animación de entrada de la portada: sutil, que el título y el botón suban un poco.
- Biblioteca de música propia o sólo subida por el estudio. Para empezar, sólo subida.
- Plazo de gracia antes de borrar originales con la opción apagada (punto de partida: 30 días).
- Días exactos de los avisos de vencimiento y de plazo, dentro de lo propuesto.
- Cómo se genera la versión con marca de agua: al subir o cuando se enciende.

## 10. Decisiones

### 10.1 Tomadas por Daniel (01/12/2026)

**Alboom Proof: traer todas las galerías.** Esto revoca la decisión del 10/10 de no migrar. Daniel pidió hacerlo de a poco pero cuanto antes, agrupar las galerías por cliente y ordenarlas en lo posible. Ver §12.

**Aviso a cada cliente.** Una vez ordenadas las galerías por cliente, a cada cliente le llega a su correo el enlace de su galería nueva. El mensaje anuncia que el estudio se actualizó y que sus galerías siguen disponibles. Ver §12.4.

### 10.2 Decididas por el diseño (Daniel puede corregirlas al leer)

Se preguntaron, pero Daniel no las contestó. Se toma la opción recomendada.

**Varias personas en una galería de selección: eligen juntas.**
- Hay una sola selección compartida por galería: las listas y sus topes («Álbum: 40») son del álbum, no de cada persona. Cualquiera de las personas invitadas puede enviar.
- El estudio puede pasar una galería a «cada persona elige por su cuenta», que es el comportamiento actual.
- Consecuencias:
  - la selección se ata a la galería (y a la lista), no a `FotofficeGaleriaCliente`;
  - el plazo es de la galería;
  - el envío lo registra quien lo hizo.

**Quién tiene portal y qué ve.**
- Tiene portal cada persona del trabajo: contratantes (`FotofficePedidoContratante`) y participantes (`FotofficeProyectoParticipante`).
- Pagos, contrato, presupuesto y recibos los ven sólo los contratantes.
- Los participantes ven galerías y avance.
- «Te toca a vos» se calcula con lo que esa persona puede ver.

**Recordatorios de plazo.** Van por correo automático. En el panel del estudio, en la fila de cada cliente, hay un botón «Avisar por WhatsApp» que abre wa.me con el mensaje armado. No se usa la API de WhatsApp, porque tiene costo por mensaje y pide plantillas aprobadas.

**Dirección web.**
- La galería mantiene `/w/[slug]/galeria/[token]` y también funciona en el dominio propio del estudio, que ya maneja `proxy.ts`.
- El portal va en `/w/[slug]/cliente/[token]` y no en `/portal/*`, que es del socio.
- Los enlaces ya enviados no cambian.

**Cuenta del cliente.**
- Es la última pieza de la etapa 4: enlace y contraseña salen primero.
- Usa un acceso propio de clientes, con su propia cookie. **No** usa la tabla de usuarios de la suite, para que un cliente nunca pueda entrar al panel del estudio ni mezclarse con cuentas de otras aplicaciones.
- `Client.userId` no se usa para esto.

**Venta.**
- Al pasar el tope sólo cobra la lista que el estudio marque como «cuenta para la venta» (normalmente «Álbum»). Usa los precios de venta de extras que ya existen.
- Vender el original para imprimir queda fuera de este proyecto. Habilitar su descarga sin cobro, sí.

**Qué alcanza a cada tipo de galería.**

| Funciones | Tipos de galería |
|---|---|
| Portadas, grillas, secciones, presentación de diapositivas, marca de agua y vencimiento | Los tres |
| Listas, plazo y «Nuestras preferidas» | Sólo selección |
| Descargas y código de descarga | Entrega, y selección con descarga habilitada |

En el tipo álbum la grilla se reemplaza por el visor de láminas que ya existe.

**Borrado de originales.**
- Sólo afecta las fotos de galerías con «Guardar los originales en alta» apagado.
- **Nunca** toca `FotofficeArchivoTrabajo` ni las láminas de álbum.
- Lo importado de Proof queda siempre con el interruptor encendido.

**Avance en el portal.**
- La línea muestra la etapa actual del proyecto, tal como la lleva el estudio.
- «Te toca a vos» se calcula mirando cada cosa: contrato sin firmar, cuotas, galerías pendientes y álbum por aprobar.
- La galería **no** mueve etapas del circuito en este proyecto, para no arriesgar trabajos ajenos. Puede ser una mejora futura.

**Otros.**
- Extender una galería vencida no tiene costo por defecto; cada estudio decide si cobra, a mano.
- Los correos que ya existen (pedido, contrato, galería) siguen mandando su enlace y suman «Ver todo en tu portal».
- El cliente puede corregir sus datos de contacto desde el portal. El cambio queda registrado en la actividad de la ficha y se avisa al estudio.
- No hay galerías públicas listadas: todo es por enlace personal, con contraseña opcional.

### 10.3 Pendientes para más adelante (no bloquean)

- Tope de espacio para originales según el plan de FOTOFFICE para otros estudios. Hoy no existe ningún modelo de planes ni de espacio. Por ahora: sin tope, mostrando el uso. DNX Estudio, sin tope.

## 11. Cómo se verifica cada etapa

- Pruebas automáticas de la lógica pura, como en `lib/galerias/*.test.ts`.
- SQL aplicado y verificado en la base antes de publicar.
- Una galería real de DNX Estudio, creada y recorrida en producción como cliente, en computadora y en celular, para cada etapa.
- Ninguna etapa rompe un enlace ya enviado.

## 12. Migración desde Alboom Proof

Es un frente aparte, que corre **en paralelo** con la etapa 1. Dato de partida (`docs/alboom/10`):
- 576 galerías de selección, 118 de álbum y 3 de entrega;
- 333,76 GB en total;
- 23 categorías;
- muchas galerías «en curso» que nunca se cerraron.

### 12.1 Primero, averiguar cómo sacar los archivos

No está documentado cómo bajar las fotos de Proof en forma masiva ni qué tamaño guarda Proof. Puede ser el original o una versión de 4K para ver.

El primer paso es una prueba corta con 2 o 3 galerías reales para averiguar:
- de dónde se bajan (descarga del fotógrafo, enlaces de los archivos o API interna);
- a qué tamaño;
- con qué datos: cliente, correo, categoría, fecha, selección hecha y comentarios.

**Si Proof no guarda originales**, se importa lo que haya y se marca como «versión de Alboom». El archivo en alta de esos trabajos depende de que Daniel tenga los originales en otro lado, como DNX FLUX o sus discos. Se le avisa al terminar la prueba.

### 12.2 Importación de a poco

- **Se agrupa por cliente.** Cada galería se ata al contacto (`Client`) de FOTOFFICE por correo; si no hay coincidencia, por nombre. Si no hay contacto, se crea, marcado como importado de Proof. Cada galería cuelga de un proyecto: el que ya exista para ese trabajo (el nombre en DNX sigue «número de pedido – cliente – evento») o uno nuevo de tipo «Importado de Alboom».
- **Se ordena.** Las 23 categorías se unifican (por ejemplo, «15 anos» → «Fiesta 15 Años», «Casamento» → «Boda»), se usa la fecha del evento, se ordenan las fotos por nombre o por hora de toma, y se limpian las cuentas de prueba.
- **Por tandas.** Primero las galerías activas o recientes, después las viejas. La tarea es repetible y se puede reanudar: no duplica lo ya importado y lleva un registro por galería (pendiente, copiada, verificada o con error).
- **Se conserva lo hecho.** Las selecciones y comentarios de Proof se traen como selección enviada. Las galerías ya finalizadas entran finalizadas, no se reabren.
- **Verificación por galería.** La misma cantidad de fotos y el mismo peso aproximado que en Proof antes de darla por buena.

### 12.3 Redirecciones

A medida que una galería queda verificada, su dirección `/proof/...` deja de ir a Alboom y lleva a la galería nueva. Las que todavía no se migraron siguen yendo a Alboom (`lib/website/redirecciones-reglas.ts`).

### 12.4 Correo a cada cliente

- **Uno por cliente** y no uno por galería: «Nos actualizamos: tus galerías siguen disponibles».
- **Contenido:** el enlace a su **portal**, o a su galería si el portal todavía no está publicado, y la lista de sus galerías. Lleva la marca de DNX Estudio y el estilo del §6.
- **Cuándo:** después de que esté publicada la etapa 1, para que el cliente llegue a la galería nueva y linda, y sólo a clientes con todas sus galerías verificadas.
- **Cómo se envía:**
  1. Por tandas, con el servicio de correo de la suite (Resend).
  2. Un registro por cliente de enviado, rebotado o abierto, para no mandar dos veces.
  3. Antes del envío masivo, **Daniel aprueba el texto y una prueba a su propio correo.** Cada tanda se lanza con su visto bueno.
- Los correos inválidos o rebotados quedan en una lista para avisarles por WhatsApp a mano.

## 13. De la selección al fotolibro (agregado el 01/12)

Daniel: para que la selección sirva y genere el proyecto del fotolibro, las fotos tienen que estar sí o sí en alta.

### 13.1 Botón «Crear fotolibro»

Cuando el cliente envía la selección, la revisión de la galería en el panel del estudio muestra **«CREAR FOTOLIBRO»**.
- Crea un fotolibro del Modo Fotolibro (`components/fotolibro/modo/`, `metaJson.fotolibro`) con las fotos de la lista que cuenta para el álbum, en el orden de la galería.
- No se vuelve a subir nada.
- El fotolibro queda vinculado al proyecto y a la galería.
- Si la galería tiene una ronda de álbum, las láminas exportadas se pueden publicar como ronda nueva para que el cliente las apruebe.

El constructor decide si el fotolibro usa las claves de la galería o copia los archivos. Copiar duplica el espacio, así que se prefiere usar las mismas claves, siempre que el borrado de los originales respete que un fotolibro los está usando.

### 13.2 Exportación en alta

El fotolibro se exporta en alta (300 dpi, por pliego) listo para el laboratorio. DNX Estudio lo tiene funcionando desde el principio.

### 13.3 Si los originales ya no están

Puede pasar que el cliente elija después de los 30 días o que el estudio haya subido sólo en baja.
- El estudio sube en alta **únicamente las fotos elegidas**.
- DNX FLUX o la subida las reconocen por el **nombre del archivo** y reemplazan la versión liviana.
- El fotolibro avisa qué fotos le faltan en alta antes de exportar.

## 14. Para más adelante: el cliente paga para extender el guardado en alta

Lo pidió Daniel el 01/12. **Queda documentado y no se construye ahora.** Se retoma cuando haya fotógrafos fuera de DNX usando la galería.

- **Por defecto:** en los estudios que no son DNX, los originales en alta se guardan 30 días. Como punto de partida, desde que se publica la galería.
- **Antes de vencer,** el cliente final ve en su galería o en su portal la opción **«Guardar mis fotos en alta por 365 días»** y la paga con Mercado Pago.
- **El precio lo fija FOTOFFICE,** con un mínimo establecido; puede depender del tamaño o de la cantidad de fotos. A confirmar.
- **El fotógrafo recibe un porcentaje** de cada pago, como referencia el **50 %**. El cobro dividido puede usar el split de Mercado Pago de la suite.
- **Al terminar los 365 días** se vuelve a ofrecer.
- **Si nadie paga,** los originales se borran con aviso previo al cliente y al estudio. La versión liviana y la galería siguen según su propio vencimiento.

Queda por definir: el precio y el mínimo, el porcentaje final, si el estudio puede ofrecerlo gratis a su cliente, y cómo se factura.
