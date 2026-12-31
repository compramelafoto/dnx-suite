# Lista compartida de laboratorios (CompraMeLaFoto ↔ FOTOFFICE) — diseño

Fecha: 07/12/2026 · Pedido por Daniel · Estado: borrador para aprobar

## 1. Para qué

Hoy cada plataforma tiene su propia lista de laboratorios en bases separadas. Dicrocolor existía en
CompraMeLaFoto (Lab 28) y no en FOTOFFICE: hubo que darlo de alta a mano en DNX Estudio el 07/12.

Daniel quiere **una sola lista de laboratorios para todo el sistema**. Cuando un laboratorio agrega
un producto especial o cambia su lista de precios, el cambio tiene que llegar a todos los estudios
de FOTOFFICE que trabajan con él, sin que nadie lo cargue dos veces.

## 2. Objetivos, lo que no entra y lo que sería un fracaso

**Objetivos**
- Un directorio único de laboratorios. Cada estudio de FOTOFFICE elige con cuáles trabaja.
- Una lista de **costos** por laboratorio, compartida. Si cambia, se actualiza el costo de los
  productos de cada estudio que la usa.
- La carga la hacen **el laboratorio desde su panel** o, mientras no tenga cuenta, **el equipo de
  DNX con el PDF** (la pantalla de listas de FOTOFFICE que ya existe). Decidido por Daniel.
- Cuando sube el costo, el estudio recibe un **aviso con un botón** para subir sus precios
  manteniendo su ganancia. Decidido por Daniel.
- Si el laboratorio agrega productos, el estudio recibe un aviso de «productos nuevos» y puede
  sumarlos a su catálogo.

**Lo que no entra (por ahora)**
- Cambiar cómo cobra CompraMeLaFoto las copias a sus fotógrafos (`LabProduct`, `LabBasePrice`,
  `LabProductVariant`, descuentos). La lista compartida es una tabla nueva y esas siguen como están.
  Unificarlas es una etapa posterior. *(Llamado mío: tocar el cobro de CLF es riesgoso y no hace
  falta para lo que pidió Daniel.)*
- Juntar las dos bases en una.
- Proveedores que no son laboratorios (Dreamful, TiendaVGO, Estudio del Bajo): siguen siendo
  privados de cada estudio, como hoy.

**Fracaso aunque funcione**
- Que a un estudio le cambie un **precio de venta** sin que nadie apretara el botón.
- Que se vea el precio de venta o la ganancia de un estudio fuera de ese estudio (por ejemplo, el
  ×3 de DNX). La lista compartida lleva **solo costos y productos** (decisión del 28/10/2026, en
  `2026-10-28-plan-base-fotografos-design.md`).
- Que el laboratorio y DNX editen la misma lista a la vez y se pisen.
- Que FOTOFFICE deje de funcionar si CompraMeLaFoto está caído.

## 3. Cómo es hoy

- **CompraMeLaFoto** (Neon `divine-hall-10689679`, rama `production`): tabla `Lab` (30 filas). Los
  laboratorios se registran en `/lab/registro` y tienen panel (`/lab/productos`, `/lab/precios`).
  Solo 2 laboratorios tienen productos (`LabProduct`); la mayoría tiene la etiqueta
  `solo-directorio` (cargados por DNX, sin cuenta; al registrarse con el mismo correo toman la
  ficha, PR 1158).
- **FOTOFFICE** (misma Neon, rama `development`): `FotofficeProveedor` es por estudio
  (`workspaceId`). Las listas reales viven acá: `FotofficeListaProveedor` → `…Item` (tipo,
  categoría, producto, modelo, medida, variante, cantidad mínima, unidad, `costoArs`, `clave`) →
  `…Emparejamiento` (renglón → `Product`, con `factor`). `FotofficeEquivalenciaProveedor` recuerda
  entre listas qué `clave` alimenta qué producto. Aplicar la lista escribe `Product.costArs`.
  DNX tiene cargadas La Isla, Fotolag y Román.
- Las dos bases no se pueden consultar entre sí. Ya existe un antecedente de conexión entre apps:
  `GET /api/public/album/[slug|id]/resumen` de CLF, usado por FOTOFFICE (PR 973).

## 4. Caminos considerados

1. **Lista madre en CompraMeLaFoto, con una copia en FOTOFFICE que se actualiza sola.**
   **Elegido por Daniel.** Los laboratorios ya tienen cuenta y panel en CLF. FOTOFFICE guarda una
   copia, así sigue andando si CLF se cae.
2. **Lista madre en FOTOFFICE.** Es donde hoy están las listas reales, pero el laboratorio
   necesitaría una segunda cuenta. Descartado.
3. **Una sola base.** Es una mudanza enorme de dos sistemas en producción. Descartado: es otro
   proyecto.

## 5. Diseño

### 5.1 La lista madre (base de CompraMeLaFoto)

Tablas nuevas, con la misma forma que la lista de FOTOFFICE para que las dos se entiendan:

- `LabListaPrecios`: `id`, `labId`, `vigencia` (AAAA-MM), `version` (entero creciente por
  laboratorio), `estado` (`BORRADOR` | `PUBLICADA` | `REEMPLAZADA`), `cargadaPor` (`LAB` |
  `PLATAFORMA`), `cargadaPorUserId`, `publicadaAt`, `nombreArchivo`.
- `LabListaPreciosRenglon`: los mismos campos que `FotofficeListaProveedorItem` (tipo, categoría,
  producto, modelo, medida, variante, cantidad mínima, unidad, `costoArs`, código del proveedor,
  notas, `clave`), más un `codigo` fijo entre versiones (ver 5.3, «Identidad de cada renglón»).
- Hay **una sola lista publicada por laboratorio**: publicar una nueva pasa la anterior a
  `REEMPLAZADA`.

**Quién puede cargar.** Hay un solo dueño por vez:
- Si el `Lab` tiene cuenta propia (`userId` y `approvalStatus = APPROVED`), carga **el
  laboratorio**, desde una sección nueva «Mi lista de precios» de su panel de CLF. El formato es
  la misma planilla CSV que usa FOTOFFICE (prompt de ChatGPT → CSV), más edición renglón por
  renglón.
- Si no tiene cuenta, carga **la plataforma** (super admin de DNX), desde FOTOFFICE (5.3).
- Cuando un laboratorio `solo-directorio` se registra y toma su ficha, la lista que cargó DNX
  queda como punto de partida y desde ese momento el dueño es el laboratorio.

### 5.2 Conexión entre las dos apps

- **CLF expone** (servidor a servidor, con una clave compartida nueva `LABS_SYNC_SECRET` en los dos
  proyectos de Vercel):
  - `GET /api/interno/labs`: el directorio (id, nombre, ciudad, provincia, correo, teléfono, logo,
    versión publicada). Solo laboratorios activos, sin suspender y con correo.
  - `GET /api/interno/labs/[id]/lista`: la lista publicada con sus renglones y su versión.
  - `POST /api/interno/labs/[id]/lista`: crear y publicar una lista (lo usa FOTOFFICE cuando carga
    la plataforma). Lo rechaza si el dueño es el laboratorio.
- **CLF avisa** al publicar: `POST {FOTOFFICE}/api/interno/labs/novedad` con `{labId, version}`
  firmado con la misma clave. Si el aviso falla, no se reintenta en el momento.
- **FOTOFFICE se pone al día** con un cron diario que compara la versión de cada laboratorio
  vinculado contra la que tiene y trae las que faltan. Cubre los avisos perdidos.
- FOTOFFICE **nunca lee CLF al vender**: usa su copia. Si CLF está caído, solo se atrasa la
  actualización.

### 5.3 FOTOFFICE

**Vínculo.** Columna nueva `FotofficeProveedor.labId Int?` (id del `Lab` de CLF, sin clave foránea
porque está en otra base). Un proveedor con `labId` es «laboratorio del directorio». Si no lo
tiene, es un proveedor privado, como hoy.

**Elegir laboratorios.** En Configuración → Proveedores aparece «Agregar del directorio de
laboratorios», que lista lo que devuelve `/api/interno/labs`. Al elegir uno se crea el
`FotofficeProveedor` con `labId`, nombre, correo y teléfono. El estudio puede cambiar el correo al
que le llegan **sus** pedidos (algunos laboratorios atienden a cada cliente por un correo
distinto).

**Recibir una lista nueva.** Para cada estudio con un proveedor vinculado a ese laboratorio:
1. Se crea una `FotofficeListaProveedor` con una marca nueva `origen = COMPARTIDA` y la versión,
   copiando los renglones.
2. Se emparejan solos los renglones cuyo `codigo` ya está en las equivalencias de ese estudio, con
   su `factor`. Es el mismo mecanismo de hoy (`FotofficeEquivalenciaProveedor`), pero por
   `codigo` en vez de `clave`. En la primera llegada, si no hay equivalencia por `codigo`, se usa la
   de `clave` y se guarda la nueva por `codigo`.
3. Se **aplican los costos** de lo emparejado (`Product.costArs`). Los costos son del laboratorio,
   así que se actualizan solos. **El precio de venta no se toca.**
4. Los renglones sin emparejar quedan como «productos nuevos del laboratorio».
5. Se arma **un aviso por estudio y por lista**, con:
   - cuántos productos cambiaron de costo y cuánto (por ejemplo, «Dicro subió 10 % promedio en 14
     productos; tu ganancia bajó»);
   - el botón **«Actualizar mis precios»**, que sube el precio de cada producto afectado
     manteniendo el mismo porcentaje de ganancia que tenía antes del cambio. Antes de confirmar
     se ve la lista de precios viejos y nuevos, y se puede destildar productos (ver «El cálculo del
     botón», abajo);
   - si hay productos nuevos, el enlace «Ver productos nuevos», que lleva a la pantalla de
     emparejar que ya existe, donde se pueden unir a un producto propio o crear uno.
6. Si el costo bajó, el aviso lo dice, pero el botón no baja precios salvo que el estudio lo
   elija en la vista previa. *(Llamado mío.)*

7. Los productos emparejados cuyo renglón **ya no viene** en la versión nueva conservan su último
   costo y salen en el aviso como «ya no está en la lista del laboratorio». No se desactivan solos.
   *(Llamado mío.)*

**El cálculo del botón.** *(Llamado mío, sobre el motor de hoy: `lib/precios-proveedor/margen.ts`
y `vista-previa.ts`.)*
- La ganancia que se conserva es la **real del momento**: se recalcula con el precio actual y el
  costo anterior (`calibrarMargenPct(precio, costoViejo)`), no con `marginPct` guardado. Así
  funciona igual si el precio se había tocado a mano.
- Entran **todos** los productos afectados, también los de precio a mano. Los que tienen precio a
  mano vienen **destildados** en la vista previa.
- Precio nuevo = `precioSugeridoMinor(costoNuevo, gananciaReal, tramos)` con los **tramos de
  redondeo del estudio** (los de su configuración; en DNX son <$5.000 → $100, <$20.000 → $500,
  resto → $1.000).
- Al aplicar un costo compartido **sin** tocar el precio, se guarda en `marginPct` la ganancia real
  nueva (`calibrarMargenPct(precio, costoNuevo)`) para los productos que no son de precio a mano.
  Así, si después el estudio aplica una lista privada, el precio no salta por un margen viejo.
  Al apretar el botón, `marginPct` vuelve a la ganancia conservada.

**Identidad de cada renglón entre versiones.** *(Llamado mío.)* Cada renglón de la lista madre
lleva un `codigo` fijo que se conserva de una versión a otra. Al cargar una lista nueva (CSV o
PDF), CLF une cada renglón con el de la versión anterior por `clave`. Los que no se pueden unir se
le muestran a quien carga, antes de publicar, como pares posibles («¿"Canvas 30x40 c/bastidor" es
el mismo que "Cuadro canvas 30x40"?»). Si confirma, el renglón hereda el `codigo`. FOTOFFICE
recuerda las equivalencias por `codigo`, y usa la `clave` solo para las listas privadas de siempre.
Además, si una lista nueva trae menos del 80 % de los renglones de la anterior, se pide
confirmación antes de publicar (protege de un PDF cargado a medias).

**Dónde se ve el aviso.** En el tablero del estudio y en Ventas → Costos y márgenes, para quien
tenga el permiso de catálogo (`sales.catalog`). Queda hasta que alguien lo resuelva («Actualizar»
o «Dejar así»).

**La carga desde PDF por el equipo de DNX.** En la pantalla de listas de FOTOFFICE, si el
proveedor está vinculado a un laboratorio cuyo dueño es la plataforma y el usuario es super admin,
al aplicar aparece la opción **«Publicar para todos los estudios»**. Eso manda la lista a CLF
(`POST …/lista`), que la publica y avisa. El estudio del que se cargó recibe la lista como
cualquier otro. Sin esa opción, la lista queda privada del estudio, como hoy.

**Lista privada sobre un laboratorio compartido.** Si un estudio tiene un precio especial con un
laboratorio, puede seguir cargando su propia lista privada. Mientras tenga una lista privada
aplicada más nueva que la compartida, las listas compartidas que lleguen **no** pisan sus costos:
llegan como aviso con «Usar la lista compartida». *(Llamado mío.)*

### 5.4 Puesta en marcha

- Vincular los proveedores existentes de DNX: La Isla → Lab 22, Román → Lab 20, Copy Express → Lab
  21, Dicro Color → Lab 28. Fotolag no está en CLF: se da de alta como `solo-directorio`.
- Publicar como listas compartidas las de La Isla, Fotolag y Román que DNX ya tiene. Las
  equivalencias de DNX hacen que la primera llegada no cambie nada.
- Estudio Demo: vincular a los mismos laboratorios para mostrarlo.

## 6. Qué queda a criterio de quien lo construya

- Los nombres exactos de rutas, tablas y columnas.
- El diseño visual del aviso y de la vista previa del botón.
- El horario del cron diario.
- Cómo se divide en PRs. Orden sugerido: (1) tablas y API de CLF + vínculo en FOTOFFICE; (2) recibir
  la lista, aplicar costos y aviso con botón; (3) «Publicar para todos» desde FOTOFFICE; (4) panel
  del laboratorio en CLF.

## 7. Cuidados

- Migraciones a mano, cada una en su base: las tablas `LabLista*` van a la rama `production` (CLF);
  la columna `FotofficeProveedor.labId` y `origen`, a la rama `development` (FOTOFFICE). Registrar
  cada migración con su checksum.
- El esquema de Prisma es compartido: las tablas nuevas existirán en el cliente de las dos apps,
  pero cada base tiene solo las suyas.
- La clave compartida va como variable sensible en Vercel, solo en los proyectos de CLF y FOTOFFICE.
- Los tipos de FOTOFFICE no se pueden chequear en la Mac (`tsc` se queda sin memoria): el control
  lo da el CI.
