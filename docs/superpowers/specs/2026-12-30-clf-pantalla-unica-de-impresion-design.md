# CompraMeLaFoto: una sola pantalla para imprimir y entregar

**Estado: aprobada por Daniel el 30/12/2026, con las cuatro recomendaciones de la sección 8. No hay nada programado todavía.**

Boceto para tocar: [abrir el boceto](2026-12-30-clf-pantalla-unica-de-impresion-boceto.html) (datos inventados).

## 1. En pocas palabras

Hoy hay tres pantallas que hablan de imprimir, y el fotógrafo tiene que saber cuál le toca. La propuesta es una pantalla nueva, **«Imprimir y entregar»**, con cuatro pasos iguales para todo: para imprimir, en el laboratorio, listos para entregar y entregados. Un filtro separa por colegio o evento.

La pantalla nueva usa por detrás lo que ya funciona. Las tres actuales siguen iguales hasta que Daniel la pruebe y la apruebe.

**Por qué ahora.** El 30/12/2026 una persona con un colegio aseguró que no podía mandar sus fotos al laboratorio. Estaba en «Pedidos», que baja de a 15 y no avisa que el envío se hace en otro lado.

**Cómo sabremos que salió bien.** Quien vendió copias encuentra cómo mandarlas sin preguntar, y nadie necesita saber si su pedido es «común» o «escolar».

## 2. Cómo es hoy

| Pantalla | Para qué sirve | Qué confunde |
|---|---|---|
| **Pedidos** | Ver todas las ventas y cobros | Tiene «Impresiones ZIP», que baja hasta 15 pedidos. Parece el lugar para imprimir, pero no manda nada al laboratorio |
| **Impresiones** | Mandar copias de eventos y copias sueltas | 4 pasos. Primero se arma el lote y después, aparte, se manda. Los pedidos de más de 60 días desaparecen sin aviso |
| **Pedidos escolares** | Packs y canjes de colegio | 8 pasos. Se manda de una sola vez. Está en otro menú |

### El mismo gesto hace cosas distintas

| Situación | Impresiones | Pedidos escolares |
|---|---|---|
| Volvió el lote impreso | Sale un correo automático al cliente | No sale nada: se avisa a mano |
| El laboratorio marca «Listo» | Los pedidos que retira el cliente ahí avanzan y se avisa | Sólo cambia el estado del lote |
| Saco un pedido de un lote ya mandado | Se avisa al laboratorio | No se avisa |
| Lo imprimí yo | Hay botón | No hay botón |
| Me equivoqué de paso | No se puede volver | Se vuelve un paso |
| Remito y «pagado al laboratorio» | Sí | No |
| Elegir JPG o PDF | No | Sí |

### A cuántos les pasa

Pedidos pagados con copias de los últimos 120 días, sin pruebas:

- 21 fotógrafos: 14 usan sólo «Impresiones», 2 sólo «Pedidos escolares» y **5 necesitan las dos**.
- 11 de los 21 tienen más de 15 pedidos, es decir, superan el tope de «Impresiones ZIP».
- 334 pedidos comunes. De ellos, **124 son de álbumes escolares que no tienen packs para canjear**: son «de colegio» para el fotógrafo, pero se mandan desde «Impresiones».
- De esos 42 álbumes escolares, 6 no tienen la escuela vinculada y 40 tienen más de 60 días.

## 3. Cómo sería

### 3.1 Los cuatro pasos

| Paso | Qué se ve | Botón principal |
|---|---|---|
| 1. Para imprimir | Pedidos pagados y listos para mandar | **Mandar al laboratorio** |
| 2. En el laboratorio | Una tarjeta por lote, con lo último que hizo el laboratorio | **Ya volvió impreso** |
| 3. Listos para entregar | Dos grupos: «Falta avisarles» y «Ya avisados» | **Avisar que ya están** y **Entregado** |
| 4. Entregados | Terminados, también los de un lote que sigue abierto | Volver atrás |

«Listo para retirar» deja de ser un paso y pasa a ser el grupo «Ya avisados».

**Falta avisarles** junta los de colegio sin aviso y los comunes que se marcaron «Ya los imprimí yo» sin avisar. Los demás comunes llegan directo a «Ya avisados», porque su correo sale solo.

**Volver atrás.** En colegios funciona como hoy, un paso por vez. En comunes sólo deshace una entrega marcada por error: el pedido vuelve a «Listos para entregar» y no se repite ningún correo.

**El lote siempre se recibe entero.** Si hay un filtro puesto, la tarjeta dice «3 de 12 pedidos son de este colegio», y «Ya volvió impreso» aclara que mueve los 12 y a cuántas personas les escribe.

**Antes de imprimir.** Una franja arriba, visible sólo si hay packs de colegio pendientes: «Falta elegir las fotos», «Falta revisar el diseño» y «Esperando cambios». Quien trabaja sólo con eventos nunca la ve.

### 3.2 Filtros

- **Colegio o evento**: una sola lista, agrupada en colegios y eventos. Al elegir un colegio aparecen **Curso** y **Álbum**.
- Al elegir un colegio se ve **todo** lo suyo: packs y copias sueltas. Las copias sin alumno dicen «sin curso».
- Un álbum escolar sin escuela vinculada aparece con el nombre del álbum.
- **Buscar** por nombre, número de pedido, alumno o lote, en todos los pasos.
- El filtro se recuerda al volver a entrar.
- Los contadores de los pasos respetan el filtro.

### 3.3 Mandar al laboratorio

1. Se marcan pedidos. Si no se marca ninguno, va todo lo que muestra la lista con ese filtro. El botón siempre dice cuántos: «Mandar al laboratorio (9)».
2. Se abre una sola ventana: laboratorio, JPG o PDF (sólo si hay carpetas o libritos), cómo vuelve, fecha y mensaje.
3. La ventana muestra en cuántos lotes sale y por qué.
4. Se confirma una vez.

El sistema separa los lotes solo, por tres motivos: pedidos de colegio y comunes viajan distinto; hay clientes que retiran en un laboratorio determinado; y los libritos tienen un máximo por lote (30 en JPG, 60 en PDF). Si se pasa del máximo, divide por curso, y si un curso solo lo supera, divide ese curso por orden de alumno.

Reglas:

- Los pedidos de prueba no van. En colegios se pueden mandar si se los marca a mano, para ensayar; en comunes, igual que hoy, ni aparecen.
- Si un pedido no tiene sus archivos, se aparta, se dice cuál es y por qué, y sale el resto.
- Si un lote sale y otro falla, el primero queda mandado y los pedidos del otro siguen en el paso 1. Al terminar, la ventana dice qué salió y qué no. Si el lote llegó a armarse, queda en el paso 1 con el botón «Terminar de mandar».
- Tocar dos veces, o hacerlo dos personas a la vez, no manda dos veces el mismo pedido.
- Los productos escolares comprados en la tienda que no tienen diseño se ven con el cartel «Se manda aparte» y conservan el botón que ya tienen. No se cuentan en «Mandar al laboratorio».
- «Ya los imprimí yo» exige marcar pedidos, y sirve para todo.

### 3.4 Avisos al cliente

La pantalla dice **antes de confirmar** quién recibe un correo. Ejemplos: «Le avisamos por correo a 2 clientes» o «No se le avisa a nadie todavía».

Se propone mantener lo de hoy: automático en eventos y manual en colegios, porque ahí se coordina un día y un lugar de retiro. Si un lote mezcla los dos casos, se dicen los dos.

### 3.5 Pedidos viejos

Los de más de 60 días no se esconden: arriba de la lista dice «Hay 12 pedidos de más de 60 días» con el botón «Ver». En comunes se cuenta desde la compra; en colegios, desde que el diseño quedó aprobado, porque una preventa puede pagarse meses antes. No entran en «mandar todo» mientras no estén a la vista.

### 3.6 En el celular

- Los cuatro pasos, en dos filas de dos.
- Una tarjeta por pedido en lugar de la tabla, que hoy obliga a correr la pantalla de costado.
- El botón principal, fijo abajo.
- «Sobres», la aplicación del celular del equipo, y el QR no cambian.

### 3.7 Qué pasa con «Pedidos»

Queda para ventas y cobros. El botón «Mandar al laboratorio» que se está sumando ahí en otra rama pasa a abrir la pantalla nueva. «Impresiones ZIP» se conserva como descarga, con un texto que aclare que no manda nada.

## 4. Pedidos y lotes en curso

- **No se mueve ni se convierte nada.** La pantalla nueva lee los mismos datos, así que cada pedido aparece en el paso que ya tenía.
- Un lote armado y sin mandar se ve en el paso 1, con «Mandar» y «Deshacer».
- Los lotes escolares viejos marcados a mano como mandados se ven en el paso 2.
- Lo que se hace en una pantalla se ve en las otras. Se puede volver a las viejas en cualquier momento.
- El laboratorio no nota el cambio: mismos correos, enlaces y números de lote.

## 5. Caminos posibles

| Camino | A favor | En contra |
|---|---|---|
| **A. Pantalla nueva por delante, lo actual por detrás (recomendado)** | Resuelve la confusión sin tocar pedidos en curso. Se puede volver atrás | Por dentro siguen existiendo dos sistemas |
| B. Juntar las dos pantallas en pestañas | Es lo más corto | El fotógrafo sigue teniendo que saber en qué pestaña está su pedido |
| C. Unificar también los datos y los lotes | Es lo más prolijo por dentro | Toca pedidos en curso, laboratorio, QR y celular del equipo a la vez |

El camino A no impide hacer C más adelante.

## 6. Etapas

Cada etapa se publica por separado y se aprueba antes de seguir.

1. **Mirar.** Pasos, filtros y contadores, sin botones que cambien nada. Sólo en la cuenta de Daniel. Se comparan los números con las pantallas actuales.
2. **Trabajar.** Mandar, recibir, avisar, entregar, volver atrás, etiquetas y remito. «Antes de imprimir» abre la pantalla escolar actual. Incluye la vista de celular.
3. **Colegios completos.** Avisar para que elijan y revisar diseños dentro de la pantalla nueva.
4. **Abrir de a poco.** Unos pocos fotógrafos, incluido alguien que use colegios y eventos; después, todos. Se actualizan menú, ayuda, respuestas del bot y tutoriales.
5. **Retirar las viejas**, sólo con el visto bueno de Daniel. Los enlaces anteriores siguen llevando al lugar correcto.

## 7. Riesgos

| Riesgo | Cómo se cuida |
|---|---|
| Imprimir dos veces | El servidor vuelve a revisar cada pedido al mandar y aparta los que ya están en un lote. En comunes ya hay una traba en la base; **en colegios hay que construirla antes de la etapa 2** (ver sección 10) |
| Correos que nadie esperaba | La ventana dice a cuántas personas les llega antes de confirmar. En la etapa 1 no hay botones |
| Números que no coinciden con las pantallas viejas | Etapa 1 dedicada a comparar. Las diferencias esperadas (pedidos viejos a la vista) se anotan |
| Etiquetas ya impresas con QR | `/fotografo/impresiones?lote=…` sigue funcionando para siempre |
| Lentitud con cientos de pedidos (el que más tiene llega a 497) | Pedir los datos por paso y por páginas; los contadores se calculan aparte |
| Se manda una parte y otra no | Queda dicho en pantalla y se termina con un botón |

## 8. Lo que decidió Daniel

El 30/12/2026 aprobó las cuatro recomendaciones.

1. **¿Camino A y nombre «Imprimir y entregar»?** Recomendación: sí a los dos.
2. **¿Los avisos quedan como hoy?** Automático en eventos y manual en colegios. Recomendación: sí, dicho con claridad en la pantalla.
3. **Si se saca un pedido escolar de un lote ya mandado, ¿se avisa al laboratorio?** Hoy no se avisa. Recomendación: sí, para que no impriman de más.
4. **¿Quién la prueba primero?** Recomendación: la cuenta de Daniel y después unos pocos fotógrafos que elija.

Además, estas elecciones ya están escritas en la propuesta y Daniel las puede cambiar: sin marcar nada va todo lo visible; los pedidos viejos se cuentan pero no se mandan sin verlos; y «volver atrás» en comunes sólo deshace la entrega.

## 9. Fuera de esta propuesta

- Cambiar precios, cobros o la compra del cliente.
- Cambiar lo que ve el laboratorio, los sobres o la aplicación del celular del equipo.
- Impresiones directas (fotos propias que alguien manda a imprimir): no aparecen en ninguno de los dos paneles y no hubo ninguna pagada en 120 días.

## 10. Notas para quien lo construya

Todo en `apps/compramelafoto`.

**Paso de cada pedido**

- Comunes: usar `pasoDeLaEntrada` y `PASOS_DEL_PANEL` (`lib/print-batches/panel.ts`). **No alcanza con `pasoDeComun`** (`lib/entrega-qr/pasos.ts`): un lote recién enviado deja el pedido en `CREATED`, y ese cálculo lo mostraría como en preparación. `pasoDeLaEntrada` devuelve `null` para un pedido entregado de un lote abierto: acá tiene que contar en «Entregados».
- Escolares: `pasoDeEscolar` (`lib/entrega-qr/pasos.ts`) sobre `lib/schools/embudo-pedidos-escolares.ts`.
- Frontera entre los dos: `vaPorPedidosEscolares` (`lib/print-batches/reglas.ts`) y las compras aparte de `extras-de-la-familia.ts`. Un pedido no puede aparecer dos veces: hace falta una prueba automática de eso.

**Se reutiliza**

- Acciones: `lib/print-batches/servicio.ts`, `lib/print-batches/lote-escolar.ts` y `lib/design-v2/produccion.ts`.
- Pantalla: `BarraDePasos`, `TarjetaDeLote`, `FiltroDeCursos`, `RevisionDeCorrido`, `DialogoAvisoRetiro`, `FichaPedidoEscolarLateral`, `useEstadoGuardado` y `useRefrescoAutomatico`.
- Visibilidad por cuenta: el patrón de `campaignsAllowedFor` (`lib/email-marketing/campaign-access.ts`).

**Es nuevo**

- La traba contra envíos simultáneos en `enviarLoteEscolar`. Hoy revisa `sentToPrintAt` antes de la transacción; adentro no controla cuántas filas cambió y crea las entradas igual. Dos envíos a la vez podrían dar dos lotes y dos correos. Se leyó en el código, no se reprodujo.
- La fecha del aviso en comunes, para distinguir «Falta avisarles». Es un dato nuevo en la base (migración que sólo agrega) y una acción para avisar después.
- Deshacer una entrega en comunes: hoy `puedeMover` sólo avanza y un lote `CERRADO` no se toca. Se deshace el pedido y, si el lote se había cerrado, se reabre.
- Una lectura que junta las dos fuentes en una sola forma de fila, con la escuela agregada a los comunes.
- `planDeEnvio`: función pura que recibe pedidos y opciones y devuelve los lotes a crear. Se prueba sola, con todos los motivos de separación.
- Un envío que ejecuta ese plan lote por lote e informa el resultado de cada uno. Para comunes encadena `armarLote` y `enviarLote`; si falla el segundo, el lote queda `ARMADO` y es lo que se muestra con «Terminar de mandar».
- La ventana manda la lista exacta de pedidos que se confirmó, nunca «todo lo del filtro», para que no entre un pedido que llegó mientras tanto.
- «Ya los imprimí yo» y el aviso al laboratorio para la línea escolar.

**Sobre los máximos.** Los de 30 y 60 cuentan libritos; los pedidos de sólo copias no suman. El tope de 40 que existe en el código es de la descarga «PDF único», no del envío.

**Para verificar en la etapa 1**

- Al leer el código, «mandar todo» en «Pedidos escolares» no parece excluir los pedidos de prueba (`crearLote()` en `app/fotografo/escuelas/pedidos/page.tsx`). No se probó.
- Topes de lectura actuales: 300 comunes, 200 de tienda escolar, 1000 packs y 2000 compras aparte. Los lotes comunes cerrados se leen sólo por 30 días (`panel-del-fotografo.ts`). La pantalla nueva no puede cortar en silencio.

**Enlaces que tienen que seguir vivos**

- `/fotografo/impresiones?lote=<id>`: está impreso en etiquetas (`impresos-del-lote.ts`).
- `/fotografo/escuelas/pedidos?paso=…`, `/fotografo/pedidos?pedido=…`, `/lab/lote/<token>` y `/q/<codigo>`.
- Referencias internas: `OrderDetailDrawer.tsx`, `EscolarQuickLinks.tsx`, `PantallaPedidos.tsx`, `SobreQr.tsx`, `lib/bot/rutas-panel.ts` y el conocimiento del bot.
