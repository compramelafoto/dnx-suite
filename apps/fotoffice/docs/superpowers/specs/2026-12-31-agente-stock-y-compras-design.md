# Agente de Stock y compras (FOTOFFICE · DNX Estudio): diseño

Fecha: 31/12/2026. Pedido por Daniel. Responsable del agente: Sabi (User 995). Aprueba las compras: Daniel.

## Para qué

En DNX las cosas se terminan sin aviso. Las dos que más duelen son **el ribbon de la Kodak 305 y los sobres**. Datos al 31/12/2026:

- **El ribbon** se descuenta solo con cada copia vendida, pero el número del sistema se desvía de lo que hay en el estante. En diciembre se gastó casi el doble de lo registrado: la Kodak quedó en mate al imprimir desde el administrador de imágenes de Windows. Además, tres veces nadie cargó el kit nuevo cuando llegó. Hubo que corregirlo a mano.
- **Los sobres** no están cargados en el sistema. Hoy nadie sabe cuántos hay.
- **Lo que un cliente pide y no hay** no se anota en ningún lado. Esa demanda se pierde.

Daniel quiere que las chicas anoten de una forma simple y siempre igual lo que falta y lo que les pidieron y no había. Con el tiempo, el agente tiene que darse cuenta, por la fecha y la demanda, de qué conviene comprar primero, antes de que falte.

## Objetivos

- Que anotar «falta algo» lleve 10 segundos, desde «Mi día» o desde Telegram.
- Que el stock del sistema se corrija contra el estante una vez por semana, con un conteo corto.
- Que cada semana haya una propuesta de compra con el porqué de cada renglón. Sabi la revisa y Daniel la aprueba.
- Que una diferencia grande entre lo que dice el sistema y lo que se contó le llegue a Daniel, porque es la señal de que algo se está gastando sin registrar (como el mate del ribbon).
- Que lo que llega se cargue: si no se carga, el agente insiste.

## Lo que no hace (por ahora)

- **No compra ni le escribe a proveedores.** Sabi hace el pedido como hoy.
- **No mueve dinero ni registra cuentas a pagar.**
- **No cambia precios.**
- **No pregunta por productos que no se mueven.** Ejemplo: un modelo de portarretratos de VGO que no se vende nunca entra al conteo (lo pidió Daniel).
- **No predice temporadas desde el primer día.** Hay ventas desde el 19/10/2026: hasta tener un año de historial, la estacionalidad queda en «sin datos» y el agente se guía por el consumo reciente, lo anotado y los eventos agendados.
- **No maneja consumibles internos** (papel de oficina, limpieza): quedan para más adelante, como dice el diseño del embalaje.

## Lo que haría que fracase aunque funcione

- **Que el conteo se vuelva una carga.** Si pide 20 renglones, deja de hacerse. Tope: 6 renglones por semana, siempre los que más importan.
- **Que la propuesta inventa cantidades.** Las cantidades y los días las calcula el código. Claude solo redacta el porqué en lenguaje claro y nunca cambia un número.
- **Que se compre de más.** La cantidad sugerida tiene tope (ver más abajo) y siempre la decide una persona.
- **Que un conteo mal hecho pise el stock bueno.** Si la diferencia es grande, el ajuste se aplica igual, pero queda marcado y Daniel lo ve con lo que dice el sistema, lo contado y el último conteo. Puede deshacerlo con un botón.

## Restricciones

- **El stock vive en dos lados** (`Product.stockQty` y `StockMovement`). Todo ajuste del conteo escribe los dos en la misma transacción y deja la suma de movimientos igual a `stockQty`. Ver la memoria del ribbon: al cargar a mano hubo que tocar ambos.
- **Kodak 305:** el kit trae 2 rollos de 320 copias (640). Se carga 640 al comprar un kit y nada al poner el segundo rollo. El conteo del ribbon pregunta **rollos sin abrir + lo que marca la impresora del rollo puesto** (barra «Remain» del driver, o el contador si Windows no la lee). El código lo pasa a copias: `rollos × 320 + copias del rollo puesto`.
- **Interruptor y responsable:** el mismo de los otros agentes (`agentesVigentes`, `FotofficeAgenteResponsable`). `STOCK` se suma a `AGENTES` en `lib/agentes/catalogo.ts`, con prefijo de botón `st` y plazo de 48 horas por omisión.
- **Proveedor y demora:** cada insumo puede tener proveedor y demora en días. Si no tiene demora cargada, se usan 3 días (lo que dijo Daniel en el diseño del embalaje).
- **Textos:** en español rioplatense, claros, siempre «dinero» y nunca «plata»; fechas en hora de Argentina; cantidades con la unidad de compra («2 paquetes de 100», «1 kit»).

## Enfoques considerados

- **A. Solo avisar cuando ven poco.** Un botón «Falta algo» y nada más. Es lo más liviano, pero depende de que se acuerden, y no hubiera detectado lo del mate.
- **B. Avisar y además contar los lunes (elegido por Daniel).** El mismo botón, más un conteo semanal corto que corrige el stock. Lo del ribbon en mate se hubiera visto a la primera semana.
- **C. Conteo completo mensual sin botón.** Corrige todo de una vez, pero es largo, se posterga y no junta lo que los clientes pidieron y no había. Se descartó.

## Cómo funciona

### Etapa 1 · Los sobres empiezan a descontar (retomar el PR 888)

El diseño del embalaje del 30/10/2026 (`docs/superpowers/specs/2026-10-30-stock-embalaje-avisos-y-conteo-design.md`) ya tiene las reglas de Daniel: un sobre 19x24 por pedido, uno más cada 100 fotos, bolsas por medida, etc. Su etapa 1 es el PR compramelafoto/dnx-suite#888, que **quedó abierto desde el 30/10 y nunca se fusionó**. La tabla `FotofficeEmbalaje` ya existe en producción (migración aplicada), pero el código no.

**Regla confirmada por Daniel el 31/12/2026:** se usa **1 sobre por cada cliente que se lleva fotos de menos de 15x20 cm**. Esta regla manda sobre la de octubre: ya no se suma un sobre cada 100 fotos (si Daniel dice lo contrario, se vuelve a la de octubre). Todo el ribbon y todos los sobres se usan en pedidos que se entregan en el estudio: no hay consumo por fuera de FOTOFFICE que haya que anotar aparte.

Hay que traer ese PR al `main` de hoy (tiene dos meses de diferencia), probarlo y publicarlo. Sin esto, los sobres no descuentan y el agente no puede calcular cuánto duran.

Después, con la pantalla que trae ese PR, el equipo carga los sobres 19x24 y las bolsas como insumos, con el conteo real. Es la puesta en marcha (fuera del código).

### Etapa 2 · «Falta algo» (anotar)

Cualquiera del equipo, desde «Mi día» (un botón visible arriba) o desde Telegram (comando `/falta` o el botón «Falta algo» del menú del bot):

```
¿Qué falta?   [ Sobres 19x24        ]   ← busca entre productos e insumos; si no está, texto libre
¿Qué pasó?    (•) Queda poco   ( ) Se terminó   ( ) Un cliente lo pidió y no había
Comentario    [ quedan 2 paquetes  ]   (opcional)
```

- Se guarda quién, cuándo, qué producto (o el texto libre si no existe en FOTOFFICE) y el motivo.
- **«Se terminó»** con un producto que el sistema da con stock positivo se anota igual y suma ese producto al próximo conteo.
- **«Un cliente lo pidió y no había»** es la demanda perdida: el agente la cuenta aparte. Si un texto libre se repite (por ejemplo «portarretratos 20x30 blanco» tres veces en un mes), la propuesta lo menciona como «se pidió y no lo tenemos cargado».
- Desde Telegram, si el texto no coincide con un solo producto, el bot ofrece hasta 3 parecidos con botones, más «Ninguno, anotar así».

### Etapa 3 · El conteo de los lunes

Cada lunes, en «Mi día» de Sabi aparece la tarea «Contar stock (unos 2 minutos)», y por Telegram le llega el aviso con un enlace.

**Qué renglones entran (máximo 6, en este orden):**

1. Siempre: el kit Kodak 305 y los sobres 19x24.
2. Lo que tenga un «Falta algo» desde el último conteo.
3. Lo que tuvo más diferencia en el último conteo.
4. Lo que más se vendió o gastó en las últimas 4 semanas.

Nunca entra un producto sin movimientos en 60 días ni sin un «Falta algo» (regla de Daniel).

**Cómo se ve:**

```
Contar stock · lunes 4 de enero
Kit Kodak 305      Rollos sin abrir [1]   La impresora marca [212] copias
Sobres 19x24       Paquetes de 100  [3]   Sueltos [40]
Pendrive 64 GB     Unidades         [3]
                                   [ Listo ]
```

**Al tocar «Listo»:**

- Para cada renglón, el código compara lo contado con el sistema y escribe un `StockMovement` de tipo AJUSTE con motivo «Conteo semanal» y la diferencia (o nada, si coincide).
- **Diferencia grande:** más del 15 % del stock del sistema y al menos 10 unidades. En ese caso le llega a Daniel por Telegram: «Ribbon: el sistema decía 450, Sabi contó 212. Faltan 238 copias desde el 28/12. Puede ser algo impreso sin registrar». Trae el botón «Deshacer el ajuste».
- **Si hay compras marcadas «Pedido» sin recibir:** el conteo pregunta primero «¿Llegó algo de esto?» con esos renglones. Lo que llegó se registra como recepción (la misma de «Recibir mercadería», con la cantidad de la compra) y recién después se compara lo contado. Así el kit que nadie cargó no se cuenta dos veces ni queda como diferencia. *(Decisión del diseño.)*
- **Si no se cuenta:** el martes se le recuerda a Sabi. El miércoles pasa a Daniel, con el mismo mecanismo de vencidas de los otros agentes.

### Etapa 4 · La propuesta de compra (el agente)

**Cuándo:** los lunes, después del conteo (o el martes al mediodía si no se contó, con los números del sistema y la aclaración «sin conteo esta semana»). También en cualquier día de la semana si un insumo de los «siempre» queda con menos días de cobertura que la demora del proveedor + 2.

**Qué calcula el código, por producto:**

- **Consumo por día:** promedio de las últimas 4 semanas, con salidas por venta, por receta y por embalaje. **También cuentan los faltantes de los conteos** (los ajustes negativos con motivo «Conteo semanal»), porque son gasto real sin registrar: si el ribbon se vuelve a gastar el doble, el agente lo ve y compra en consecuencia. Los ajustes positivos y los deshechos no cuentan. *(Decisión del diseño.)*
- **Días de cobertura:** como en `lib/stock/avisos.ts`.
- **Hay que comprar** si se cumple cualquiera de estas condiciones:
  - los días de cobertura son menos que la demora del proveedor + 7;
  - está debajo del mínimo;
  - hay «Se terminó» o «Un cliente lo pidió» sin compra después.
- **Cantidad sugerida:** lo que se gasta en 2 meses (regla de Daniel del embalaje), menos lo que hay, redondeado hacia arriba a la unidad de compra (kit, paquete). Tope: 3 meses de consumo.
- **Sin consumo para calcular** (un producto que nunca tuvo stock y un cliente lo pidió, o uno nuevo bajo el mínimo): se propone completar hasta el mínimo si lo tiene, o una unidad de compra si no, con el porqué «sin consumo para calcular: decidí vos la cantidad». *(Decisión del diseño.)*
- **Eventos agendados:** si en los próximos 30 días hay eventos que gastan el insumo (por ejemplo colaciones con copias en el día), se suma lo que suelen gastar. Si no hay forma de estimarlo, se menciona sin sumar.
- **Estacionalidad:** desde que haya 12 meses de ventas, compara el consumo del mismo mes del año anterior con el actual. Si el del año pasado fue más del 30 % mayor, sube la cantidad en esa proporción y lo dice («en diciembre pasado se gastó el doble»). Antes de eso no hace nada.

**Qué escribe Claude:** una línea de porqué por renglón y un resumen de dos líneas arriba. Recibe los números ya calculados y lo anotado en la semana. No puede agregar, sacar ni cambiar renglones ni cantidades. Si la respuesta no respeta los renglones, se usa un texto armado por el código.

**Cómo se ve la propuesta:**

```
Compras de esta semana · 2 renglones
Kit Kodak 305 · 1 kit · Fotolag
  Te alcanza para 9 días y el proveedor tarda 3. El 10/01 hay una colación.
Sobres 19x24 · 2 paquetes de 100 · La Isla
  Se usan ~6 por día; quedan 340. Sabi anotó «queda poco» el jueves.
Se pidió y no lo tenemos cargado: «portarretratos 20x30 blanco» (3 veces)
```

### Etapa 5 · Quién decide, y la recepción

1. **Sabi** ve la propuesta en «Mi día» → «Para aprobar». Puede cambiar una cantidad, sacar un renglón o agregar uno de la lista de productos. Después toca «Mandar a Daniel», y también lo puede hacer desde Telegram. Si no la resuelve en el plazo (48 horas), pasa a Daniel como está.
2. **Daniel** recibe por Telegram la lista con el total estimado: costo cargado × cantidad, o «sin costo cargado». Puede aprobar, corregir o descartar. **Corregir** = responde al mensaje con lo que quiere cambiar; la propuesta vuelve a `PENDIENTE_SABI` con su nota a la vista, Sabi la ajusta y la vuelve a mandar. Claude no interviene en la corrección. *(Decisión del diseño.)*
3. **Aprobada:** a Sabi le llega «Daniel aprobó la compra: hacé el pedido». Sabi marca cada renglón como «Pedido» cuando lo encarga.
4. **Recepción:** cuando pasa la demora del proveedor + 2 días desde «Pedido» y no hay una carga en «Recibir mercadería» de ese producto, el agente se lo recuerda a Sabi en «Mi día». A los 5 días se lo vuelve a recordar y le avisa a Daniel. La carga de «Recibir mercadería» (que ya existe, `lib/stock/recepcion*`) cierra el renglón.

### Datos nuevos

Nombres tentativos. La migración se aplica a mano antes del deploy, como las anteriores.

**`FotofficeFaltante`:** id, workspaceId, productId (opcional), texto (si no hay producto), motivo (POCO | AGOTADO | PEDIDO_SIN_STOCK), comentario, creadoPor, creadoEn, origen (MI_DIA | TELEGRAM).

**`FotofficeConteoStock`:** id, workspaceId, semana (`@db.Date`, el lunes), estado (PENDIENTE | HECHO | VENCIDO), hechoPor, hechoEn.

**`FotofficeConteoStockRenglon`:** id, conteoId, productId, sistema (lo que decía el sistema al abrir), contado, detalle (Json: rollos y copias del rollo, o paquetes y sueltos), movimientoId (el AJUSTE que escribió), diferenciaGrande (bool), deshecho (bool).

**`FotofficePropuestaCompra`:** id, workspaceId, semana, estado (PENDIENTE_SABI | PENDIENTE_DANIEL | APROBADA | DESCARTADA | VENCIDA), resumen, correcciones, campos de vencimiento, creadaEn, resueltaEn y resueltaPor (como `FotofficeCobranza`).

**`FotofficePropuestaCompraRenglon`:** id, propuestaId, productId, cantidad, unidadCompra, proveedorId, porque, origen (AGENTE | SABI), estado (PROPUESTO | SACADO | PEDIDO | RECIBIDO), pedidoEn, recibidoEn.

**En el insumo:** `demoraDias Int?` en `FotofficeInsumo` y proveedor preferido, si no existe ya un campo equivalente en `Product`. Quien construya revisa cuál hay antes de agregar uno.

### Topes y costo

- **Claude:** una llamada corta por propuesta por semana (más una si Sabi agrega renglones, para su porqué). Menos de un dólar por mes.
- **Faltantes:** un mismo producto con el mismo motivo se anota como máximo una vez por día y por persona (los repetidos se juntan).
- **Telegram:** como máximo un aviso de diferencia grande por producto y por semana.

## Puesta en marcha (fuera del código)

1. Fusionar y publicar la etapa 1 (PR 888 actualizado).
2. Cargar sobres 19x24 y bolsas como insumos con el conteo real, y la demora de cada proveedor.
3. Aplicar la migración de las tablas nuevas.
4. Elegir a Sabi como responsable de «Stock y compras» en Equipo → «Mi día» → «Agentes».
5. Explicarles a Sabi y a Cami el botón «Falta algo» (instructivo corto en Instructivos → Ventas).

## Lo que queda a criterio de quien lo construya

- De dónde salen los eventos agendados y cuánto gasta cada uno (mirar `lib/conector/herramientas/agenda.ts`, que ya lista próximos eventos). Si no hay una forma confiable, solo se mencionan.
- El orden exacto de las etapas 2 a 5 en PR separados: se sugiere uno por etapa.
- Cómo se ve la tarjeta en «Mi día» (reusar la de Cobranzas o la de Seguimiento).
- El texto de los recordatorios, en el tono de los otros agentes.

## Decisiones tomadas en el diseño (para que Daniel las revise)

1. El conteo lo hace Sabi, los lunes, con máximo 6 renglones; si no lo hace, el miércoles pasa a Daniel.
2. «Diferencia grande» = más del 15 % y al menos 10 unidades; el ajuste se aplica igual y Daniel lo puede deshacer.
3. Cantidad sugerida = 2 meses de consumo, con tope de 3 meses; demora del proveedor por omisión 3 días.
4. La propuesta pasa por dos personas: primero Sabi y después Daniel. Si Sabi no la resuelve en 48 horas, le llega a Daniel tal cual.
5. La estacionalidad se enciende sola cuando haya 12 meses de ventas (desde octubre de 2027).
6. La primera etapa es terminar el embalaje del PR 888, que quedó sin fusionar.
7. Los faltantes de cada conteo cuentan como consumo.
8. Si al contar hay compras pedidas sin recibir, primero se pregunta si llegaron.
9. Sin consumo para calcular, se propone hasta el mínimo o una unidad de compra.
10. La corrección de Daniel vuelve a Sabi.
