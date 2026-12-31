# Agente de Stock y compras: plan de implementación

> **Para agentes:** SUB-SKILL OBLIGATORIA: usar superpowers:subagent-driven-development (recomendado) o superpowers:executing-plans para ejecutar este plan tarea por tarea. Los pasos usan casillas (`- [ ]`).

**Objetivo:** que los sobres descuenten solos y que un agente con responsable (Sabi) junte lo que falta, haga contar el stock los lunes y proponga cada semana qué comprar, para que Daniel lo apruebe.

**Arquitectura:** hay dos ramas. La etapa 1 trae el PR 888 (embalaje) al `main` actual, en su propio PR. Las etapas 2 a 5 son un agente nuevo `STOCK`, armado igual que `COBRANZAS`:
- **cálculos puros** en `lib/agentes/stock/*.ts`, con pruebas;
- **servidor** en `*-servidor.ts`;
- **corrida** dentro del cron de «Mi día»;
- **tarjeta** en «Para aprobar»;
- **botones `st:`** en el webhook de Telegram de agentes.

**Tecnología:** Next.js (versión modificada: leer `node_modules/next/dist/docs/` antes de tocar rutas o acciones), Prisma 7, Postgres (Neon), vitest. Claude por `lib/agentes/claude.ts` (`conversar`, `MODELO_CLAUDE`).

**Diseño:** `apps/fotoffice/docs/superpowers/specs/2026-12-31-agente-stock-y-compras-design.md`

## Restricciones globales

- **Todo texto de pantalla, Telegram, commit y PR va en español rioplatense.** Siempre «dinero», nunca «plata». Fechas en hora de Argentina.
- **El stock se mueve solo por `applyStockMovement(tx, …)`** (`lib/sales/variant-stock.ts`), después de `lockStockRows`. Nunca se escribe `Product.stockQty` a mano.
- **Ajuste del conteo:** `reason: "AJUSTE"`, `sourceModule: "conteo-stock"`, `sourceRef: <renglonId>`, `note: "Conteo semanal"`.
- **Kodak 305:** `rollos × 320 + copias del rollo puesto`. El kit es 640 (2 rollos).
- **Conteo:** máximo 6 renglones. Siempre entran el kit Kodak 305 y los sobres 19x24. Nunca entra un producto sin movimientos en 60 días y sin un faltante.
- **Diferencia grande:** `|contado − sistema| > 15 % de |sistema|` **y** `|contado − sistema| >= 10`.
- **Consumo por día:** 28 días. Suma VENTA, CONSUMO, PEDIDO, DEVOLUCION y los AJUSTE negativos con `sourceModule = "conteo-stock"` que no se deshicieron.
- **Hay que comprar** si se cumple cualquiera de estas:
  - cobertura < demora + 7;
  - stock bajo el mínimo;
  - hay un faltante AGOTADO o PEDIDO_SIN_STOCK sin un renglón de compra posterior.
- **Compra urgente fuera del lunes:** solo para los insumos «siempre» (Kodak y sobres), cuando la cobertura es menor que la demora + 2.
- **Cantidad sugerida:**
  - 60 días de consumo, menos el stock, con tope de 90 días de consumo;
  - se redondea hacia arriba a `unidadesPorCompra`;
  - sin consumo: lo que falta para llegar al mínimo, o 1 unidad de compra.
- **Demora por omisión:** 3 días.
- **Estacionalidad:** solo con 365 días de ventas en el espacio. Si el mismo mes del año anterior consumió más del 30 % que el actual, se multiplica la cantidad por esa proporción.
- **Claude solo escribe el porqué.** Si su respuesta no trae exactamente los mismos `productId`, se usa el texto armado por el código.
- **Agente:** `STOCK`, prefijo de botón `st`, plazo por omisión de 48 h, nombre «Stock y compras».
- **Migraciones:** SQL idempotente, se aplican a mano antes del deploy. No se ejecutan en producción sin el OK de Daniel.

## Foco de revisión

1. **Un conteo guardado dos veces** (doble toque, o desde dos pantallas) no puede escribir dos ajustes. Se cierra con `updateMany where estado: "PENDIENTE"`. Prueba en la Tarea 7.
2. **Deshacer un ajuste que ya se deshizo** no puede mover stock de nuevo. Prueba en la Tarea 7.
3. **`/falta` sin texto, o con un texto que coincide con 0 o con más de 3 productos,** igual responde algo útil y no se cae. Prueba en la Tarea 5.
4. **Insumo sin `unidadesPorCompra`, sin mínimo y sin consumo:** la propuesta sugiere 1 unidad y no da 0, ni NaN, ni Infinity. Prueba en la Tarea 9.
5. **Propuesta aprobada cuyo producto se dio de baja** antes de recibirlo: los recordatorios no fallan y el renglón se cierra solo. Prueba en la Tarea 12.

---

## Etapa 1 · Embalaje (PR propio)

### Task 1 (Tarea 1): Traer el PR 888 al `main` actual

**Archivos:** la rama `origin/feat/fotoffice-stock-embalaje` (37 archivos). Conflictos conocidos:
- `app/(shell)/ventas/actions.ts` (1 bloque);
- `lib/pedidos/pedidos.ts` (2);
- `app/(shell)/pedidos/[id]/page.tsx` (3).

- [ ] **Paso 1:** el clon es superficial. Correr `git fetch --unshallow origin` o `git fetch --depth=2000 origin main feat/fotoffice-stock-embalaje`, hasta que `git merge-base origin/main origin/feat/fotoffice-stock-embalaje` devuelva `803ee837a…`.
- [ ] **Paso 2:** crear la rama `feat/fotoffice-stock-embalaje-v2` desde `origin/feat/fotoffice-stock-embalaje` en un worktree nuevo (`/Users/danielcuart/Desktop/PROGRAMACIONES/dnx-embalaje-v2`) y hacer `git merge origin/main`.
- [ ] **Paso 3:** resolver los 3 conflictos conservando lo de `main` y sumando las llamadas de embalaje del PR:
  - `planificarConsumo` con `ref="embalaje"`;
  - `descontarEmbalajeDeImpresion`;
  - `cambiarEmbalajeDePedido`.
- [ ] **Paso 4:** la migración `20270103120000_fotoffice_stock_embalaje` ya está aplicada y registrada en producción. Comprobar que el archivo es idéntico al registrado (mismo checksum, ver la memoria «Registrar con checksum»). No crear otra.
- [ ] **Paso 5:** enlazar `node_modules` como se hace en los otros worktrees y correr `pnpm exec vitest run --config vitest.config.ts lib/stock lib/sales lib/pedidos lib/impresiones`. Esperado: todo en verde, salvo las pruebas de PDF que fallan por falta de `mupdf` (entorno).
- [ ] **Paso 6:** agregar la prueba `embalaje.test.ts › "un sobre por entrega con fotos de menos de 15x20, sin importar cuántas"`. Un sobre con `admiteAnchoCm: 15, admiteAltoCm: 20`, `piezasPorUnidad: null`:
  - 3 copias 10x15 → 1 sobre;
  - 250 copias 10x15 → 1 sobre.
  Es la regla de Daniel del 31/12.
- [ ] **Paso 7:** commit «Traer el embalaje por entrega al main actual» y abrir el PR. Lo sube Daniel (el push está bloqueado por el modo automático).

---

## Etapas 2 a 5 · Agente (rama `feat/fotoffice-agente-stock`, desde `origin/main` después de fusionar la etapa 1)

### Task 2 (Tarea 2): Datos nuevos y alta del agente

**Archivos:**
- Modificar: `packages/db/prisma/schema.prisma` y `apps/fotoffice/lib/agentes/catalogo.ts`.
- Crear: `packages/db/prisma/migrations/20270415090000_fotoffice_stock_agente/migration.sql`.
- Prueba: `lib/agentes/catalogo.test.ts`.

**Produce:** los modelos del diseño, con estos nombres exactos.
- **`FotofficeFaltante`:**
  - `motivo` String: `"POCO" | "AGOTADO" | "PEDIDO_SIN_STOCK"`;
  - `origen` String: `"MI_DIA" | "TELEGRAM"`;
  - `productId?`, `texto?`, `comentario?`, `creadoPorUserId Int?`, `creadoEn`;
  - índice `(workspaceId, creadoEn)`.
- **`FotofficeConteoStock`:**
  - `semana @db.Date`, `estado` `"PENDIENTE" | "HECHO" | "VENCIDO"`;
  - `hechoPorUserId?`, `hechoEn?`, `recordadoEn?`, `pasadoADanielEn?`;
  - `@@unique([workspaceId, semana])`.
- **`FotofficeConteoStockRenglon`:**
  - `conteoId`, `productId`, `sistema Int`, `contado Int?`, `detalle Json?`;
  - `movimientoId String?`, `diferenciaGrande Boolean @default(false)`, `deshecho Boolean @default(false)`, `orden Int`.
- **`FotofficePropuestaCompra`:**
  - `semana @db.Date`, `estado` `"PENDIENTE_SABI" | "PENDIENTE_DANIEL" | "APROBADA" | "DESCARTADA" | "VENCIDA"`;
  - `urgente Boolean`, `resumen String`, `notaDaniel String?`, `sinConteo Boolean`;
  - `venceEn`, `creadaEn`, `resueltaEn?`, `resueltaPor Int?`;
  - `@@unique([workspaceId, semana, urgente])`.
- **`FotofficePropuestaCompraRenglon`:**
  - `propuestaId`, `productId`, `cantidad Int`, `unidadCompra String?`, `proveedorId String?`, `porque String`;
  - `origen` `"AGENTE" | "SABI"`, `estado` `"PROPUESTO" | "SACADO" | "PEDIDO" | "RECIBIDO"`;
  - `pedidoEn?`, `recibidoEn?`, `recordadoEn?`, `avisoDanielEn?`.
- **`FotofficeInsumo.demoraDias Int?`**
- **Catálogo:** `AGENTES` suma `"STOCK"` con `INFO_AGENTE.STOCK = { nombre: "Stock y compras", plazoHorasPorOmision: 48, prefijoBoton: "st" }`.

- [ ] **Paso 1:** prueba en `catalogo.test.ts`: `agenteDelBoton("st:a:x") === "STOCK"` y `INFO_AGENTE.STOCK.plazoHorasPorOmision === 48`. Debe fallar.
- [ ] **Paso 2:** editar el schema y el catálogo. Escribir el SQL con `CREATE TABLE IF NOT EXISTS` / `ADD COLUMN IF NOT EXISTS` y correr `pnpm --filter @repo/db exec prisma generate`.
- [ ] **Paso 3:** la prueba pasa. Hay que corregir también los `switch` exhaustivos que el compilador marque por el agente nuevo (por ejemplo `deQuienEs` en `vencidas.ts`). Por ahora se agrega `"STOCK"` con el mismo trato que `COBRANZAS`, y la Tarea 11 lo completa.
- [ ] **Paso 4:** commit «Datos del agente de Stock y compras».

### Task 3 (Tarea 3): Faltantes (cálculos puros y servidor)

**Archivos:**
- Crear: `lib/agentes/stock/faltantes.ts` y `faltantes.test.ts`;
- Crear: `lib/agentes/stock/faltantes-servidor.ts`.

**Produce:**
- `type MotivoFaltante = "POCO" | "AGOTADO" | "PEDIDO_SIN_STOCK"`
- `normalizarTexto(t: string): string`: minúsculas, sin acentos, espacios colapsados.
- `esRepetido(nuevo: {productId?: string; texto?: string; motivo; userId: number | null}, delDia: FaltanteCorto[]): boolean`
- `demandaSinCargar(faltantes: FaltanteCorto[], minimoVeces = 3): {texto: string; veces: number}[]`: solo PEDIDO_SIN_STOCK sin producto, de los últimos 30 días, agrupados por `normalizarTexto`.
- `anotarFaltante(ws: string, datos: {productId?: string; texto?: string; motivo: MotivoFaltante; comentario?: string; userId: number | null; origen: "MI_DIA" | "TELEGRAM"}): Promise<{ok: true; id: string; repetido: boolean} | {ok: false; error: string}>`. Exige `productId` del espacio o `texto` de 2 a 80 caracteres. Si es repetido, devuelve el id existente.
- `candidatos(ws: string, texto: string, limite = 3): Promise<{id: string; name: string}[]>`: productos activos `ILIKE`, con los insumos primero.

- [ ] **Paso 1:** pruebas:
  - `esRepetido` es true con el mismo producto, el mismo motivo y la misma persona el mismo día;
  - `esRepetido` es false si cambia el motivo;
  - `demandaSinCargar` agrupa «Portarretratos 20x30 Blanco» y «portarretratos  20x30 blanco» y devuelve `{veces: 3}`;
  - con 2 pedidos devuelve `[]`.
- [ ] **Paso 2:** implementar y hacer que las pruebas pasen.
- [ ] **Paso 3:** commit «Anotar lo que falta».

### Task 4 (Tarea 4): Botón «Falta algo» en Mi día

**Archivos:**
- Modificar: `app/(shell)/mi-dia/MiDiaCliente.tsx` (en el `<header>`, ~línea 116) y `app/(shell)/mi-dia/acciones.ts`.
- Crear: `app/(shell)/mi-dia/FaltaAlgo.tsx`.

**Consume:** `anotarFaltante`, `candidatos` (Tarea 3).

- [ ] **Paso 1:** acción `anotarFaltanteAccion(form)` y búsqueda `buscarParaFaltante(texto)`, con el mismo control de sesión y espacio que las otras acciones del archivo. El botón se ve solo con `agentesVigentes` y un responsable de STOCK cargado.
- [ ] **Paso 2:** el diálogo tiene tres partes, con estos textos exactos del diseño:
  - «¿Qué falta?»: buscador; si no hay coincidencia, «Anotar así: "<texto>"»;
  - «¿Qué pasó?»: opciones «Queda poco», «Se terminó», «Un cliente lo pidió y no había»;
  - «Comentario»: opcional.
  Al guardar, muestra «Anotado. Gracias 🙌», o «Ya estaba anotado hoy» si `repetido`.
- [ ] **Paso 3:** probarlo en el navegador integrado contra el servidor local, con un espacio de prueba (no con DNX). Anotar uno de cada motivo y revisar las filas.
- [ ] **Paso 4:** commit «Botón Falta algo en Mi día».

### Task 5 (Tarea 5): `/falta` por Telegram

**Archivos:**
- Modificar: `lib/telegram/webhook.ts` (`leerUpdate`: nuevo `{tipo: "COMANDO"; comando: string; argumento: string; chatId; messageId}` para textos que empiezan con `/`, salvo `/start`, que sigue como START), `lib/agentes/webhook-agentes.ts` y `lib/telegram/api.ts`.
- Crear: `lib/agentes/stock/telegram.ts` y `telegram.test.ts`.

**Produce:**
- `responderFalta(argumento: string, candidatos: {id; name}[]): {texto: string; botones: Boton[][]}`. El teclado de motivos usa `st:fm:<faltanteId>:<P|A|C>`; los productos, `st:fp:<faltanteId>:<productId>`; y «Ninguno, anotar así» es `st:fn:<faltanteId>`.
- `configurarComandos(token)`: llama a `setMyCommands` con `falta` → «Anotar algo que falta».

Flujo: `/falta sobres` anota enseguida un faltante. Si hay exactamente 1 candidato, queda unido a ese producto; si no, queda con `texto`. El motivo es POCO, y el bot responde con los botones para cambiarlo y, si hubo 2 o 3 candidatos, para elegir el producto. `/falta` sin texto responde «Escribí qué falta, por ejemplo: /falta sobres 19x24».

- [ ] **Paso 1:** pruebas:
  - `leerUpdate` de `/falta sobres` devuelve COMANDO con `argumento: "sobres"`;
  - `/start abc` sigue siendo START;
  - el webhook de presupuestos y bandeja ignora COMANDO (correr sus pruebas);
  - `responderFalta("", [])` pide el texto;
  - `responderFalta("x", [a, b])` trae 2 botones de producto, más «Ninguno».
- [ ] **Paso 2:** implementar. En `procesarUpdateAgentes` se atiende COMANDO solo para personas vinculadas (`personaDelChat`) o para Daniel. En `procesarBoton` se suma la rama `agente === "STOCK"` para `fm/fp/fn`, antes del flujo final del Vendedor y el Periodista.
- [ ] **Paso 3:** las pruebas pasan, junto con `webhook-agentes.test.ts` completo.
- [ ] **Paso 4:** commit «Anotar lo que falta por Telegram».

### Task 6 (Tarea 6): Conteo (cálculos puros)

**Archivos:** crear `lib/agentes/stock/conteo.ts` y `conteo.test.ts`.

**Produce:**
- `ROLLO_KODAK = 320`
- `copiasKodak(rollos: number, copiasRolloPuesto: number): number`
- `unidadesContadas(detalle: {paquetes?: number; sueltos?: number; unidadesPorCompra?: number | null; rollos?: number; copias?: number; esKodak?: boolean}): number`
- `esDiferenciaGrande(sistema: number, contado: number): boolean`
- `renglonesDelConteo(e: {siempre: string[]; conFaltante: string[]; conDiferenciaAnterior: string[]; masMovidos: string[]; conMovimiento60: Set<string>}): string[]`: sin repetidos, en ese orden y con un máximo de 6. Excluye lo que no está en `conMovimiento60`, salvo los de `siempre` y `conFaltante`.
- `lunesDe(fecha: Date): Date`: el lunes de esa semana, en hora de Argentina, en formato `@db.Date`.

- [ ] **Paso 1:** pruebas:
  - `copiasKodak(1, 212) === 532`;
  - `esDiferenciaGrande(450, 212)` es true;
  - `esDiferenciaGrande(50, 41)` es false (9 < 10);
  - `esDiferenciaGrande(100, 114)` es false (14 %);
  - `esDiferenciaGrande(0, 12)` es true;
  - `renglonesDelConteo` con 10 candidatos devuelve 6 y empieza por los «siempre»;
  - un portarretratos sin movimiento ni faltante no entra.
- [ ] **Paso 2:** implementar y hacer que las pruebas pasen.
- [ ] **Paso 3:** commit «Reglas del conteo semanal».

### Task 7 (Tarea 7): Conteo (servidor y cron)

**Archivos:**
- Crear: `lib/agentes/stock/conteo-servidor.ts` y `conteo-servidor.test.ts` (con Prisma de mentira, como en `cobranzas/preparar.test.ts`).
- Modificar: `app/api/cron/mi-dia/route.ts`.

**Consume:** Tarea 6, `applyStockMovement`, `lockStockRows`, `confirmar`/`crearBorrador`/`guardarEncabezado`/`guardarLinea` de `lib/stock/recepcion-servidor.ts`.

**Produce:**
- `crearConteoSemanal(ws, ahora): Promise<{creado: boolean; conteoId?: string}>`
  - Solo los lunes desde las 8:00 (Argentina). Es idempotente por `@@unique`.
  - Guarda `sistema` = `stockQty` al crear.
  - Crea la `FotofficeTask` «Contar stock (unos 2 minutos)», asignada a la responsable, con `origenKey: "conteo-stock:<semana>"` y enlace a `/mi-dia/conteo/<id>`.
  - Por Telegram le manda el aviso con el enlace.
- `pendientesDeRecibir(ws): Promise<RenglonPedido[]>`: renglones en estado PEDIDO.
- `guardarConteo(ws, conteoId, userId, datos: {llegaron: {renglonCompraId: string; cantidad: number}[]; renglones: {renglonId: string; detalle: Detalle}[]}): Promise<{ok: true; diferenciasGrandes: number} | {ok: false; error: string}>`. En orden:
  1. Cierra el conteo con `updateMany where estado: "PENDIENTE"`. Si no actualiza nada, devuelve `{ok: false, error: "Este conteo ya se guardó."}`.
  2. Registra lo que llegó como recepción confirmada y marca esos renglones RECIBIDO.
  3. Vuelve a leer `stockQty` y escribe un AJUSTE por cada diferencia distinta de 0.
  4. Marca `diferenciaGrande` en los renglones que correspondan.
  5. Después de la transacción, manda a Daniel un Telegram por cada diferencia grande, con el botón `st:u:<renglonId>` («Deshacer el ajuste»), como máximo uno por producto y por semana.
- `deshacerAjuste(ws, renglonId, userId): Promise<{ok: boolean; texto: string}>`: escribe el AJUSTE inverso solo si `deshecho = false`, con `updateMany`.
- `recordarConteos(ws, ahora)`:
  - el martes desde las 10:00, si está PENDIENTE y sin `recordadoEn`, le recuerda a la responsable;
  - el miércoles desde las 10:00, lo pasa a Daniel y lo deja VENCIDO.

- [ ] **Paso 1:** pruebas:
  - `crearConteoSemanal` el lunes 4/1/2027 a las 9:00 crea; repetido no crea; el domingo no crea;
  - `guardarConteo` llamado dos veces escribe ajustes una sola vez;
  - Kodak con sistema 450 y contado 1 rollo + 212 copias (532): diferencia +82 (18 % > 15 % y ≥ 10), es grande y el aviso a Daniel sale;
  - un renglón de compra que llegó entra como ENTRADA antes de comparar, y no se ve como diferencia;
  - `deshacerAjuste` llamado dos veces mueve stock una sola vez.
- [ ] **Paso 2:** implementar y sumar al cron de «Mi día», después de `prepararCobranzas`: `crearConteoSemanal`, `recordarConteos`. Ambos solo con `agentesVigentesEn` y `responsableVigente(ws, "STOCK")`.
- [ ] **Paso 3:** en `webhook-agentes.ts`, rama STOCK, `st:u:<id>` solo lo puede tocar Daniel.
- [ ] **Paso 4:** las pruebas pasan. Commit «Conteo semanal de stock».

### Task 8 (Tarea 8): Pantalla del conteo

**Archivos:** crear `app/(shell)/mi-dia/conteo/[id]/page.tsx`, `ConteoCliente.tsx` y `acciones.ts`.

**Consume:** `guardarConteo` y `pendientesDeRecibir` (Tarea 7).

- [ ] **Paso 1:** la pantalla tiene:
  - el título «Contar stock · <día y fecha>»;
  - si hay compras pedidas, arriba un bloque «¿Llegó algo de esto?» con una casilla y la cantidad por renglón;
  - un renglón por producto: Kodak con «Rollos sin abrir» y «La impresora marca … copias»; los insumos con `unidadesPorCompra`, con «Paquetes de N» y «Sueltos»; el resto, con «Unidades»;
  - el botón «Listo».
  Después muestra «Guardado. Diferencias grandes: N (ya le avisamos a Daniel)».
- [ ] **Paso 2:** con el conteo HECHO, la página muestra lo que se contó, sin poder editarlo. La `FotofficeTask` se marca hecha con `resolverTarea(…, "hecha")` al guardar.
- [ ] **Paso 3:** probar en el navegador integrado contra el servidor local con datos de prueba: un conteo con Kodak y sobres, y revisar los `StockMovement` creados.
- [ ] **Paso 4:** commit «Pantalla del conteo de stock».

### Task 9 (Tarea 9): Propuesta de compra (cálculos puros)

**Archivos:** crear `lib/agentes/stock/compra.ts` y `compra.test.ts`.

**Produce:**
- `type ItemCompra = { productId; nombre; stockQty; minStockQty: number | null; unidadesPorCompra: number | null; unidadCompra: string | null; demoraDias: number | null; proveedorId: string | null; costoArs: number | null; consumo28: number; consumoMesAnterior: number | null; consumoMismoMesAnioPasado: number | null; faltanteAbierto: "AGOTADO" | "PEDIDO_SIN_STOCK" | "POCO" | null; esSiempre: boolean }`
- `consumoDia(i): number` = `consumo28 / 28`.
- `hayQueComprar(i): boolean`
- `esUrgente(i): boolean`: solo para `esSiempre`, con cobertura menor que demora + 2.
- `cantidadSugerida(i, conEstacionalidad: boolean): number`: siempre ≥ 1 cuando `hayQueComprar`.
- `factorEstacional(i, hayAnio: boolean): number`: 1 si no corresponde.
- `porqueBase(i): string`: el texto armado por el código, por ejemplo «Te alcanza para 9 días y el proveedor tarda 3.».
- `armarRenglones(items: ItemCompra[], hayAnio: boolean): RenglonCalculado[]`, con `RenglonCalculado = {productId; nombre; cantidad; unidadCompra; proveedorId; costoArs; porqueBase}`.

- [ ] **Paso 1:** pruebas:
  - kit (stock 280, consumo28 924 → 33 por día, unidades por compra 640, demora 3): cobertura 8 < 10 → compra; cantidad: 60×33 − 280 = 1700 → redondeo a 640 = 1920, tope 90×33 = 2970 → 1920;
  - sobres sin consumo y sin mínimo, pero con AGOTADO: cantidad = `unidadesPorCompra` (100);
  - sin `unidadesPorCompra`, sin mínimo, sin consumo y con PEDIDO_SIN_STOCK: 1 (Foco 4);
  - con `hayAnio = false`, el factor estacional es 1;
  - con `hayAnio = true`, mismo mes del año pasado 60 y mes anterior 30: el factor es 2;
  - un producto con cobertura 30 y sin faltante no compra.
- [ ] **Paso 2:** implementar y hacer que las pruebas pasen.
- [ ] **Paso 3:** commit «Reglas de la propuesta de compra».

### Task 10 (Tarea 10): Propuesta de compra (servidor y Claude)

**Archivos:**
- Crear: `lib/agentes/stock/compra-servidor.ts`, `prompt.ts` + `prompt.test.ts`, `redactor.ts`.
- Modificar: `app/api/cron/mi-dia/route.ts` y `lib/stock/avisos-servidor.ts` (exportar una variante de consumo de 28 días que incluya los ajustes de conteo, sin cambiar `consumo30PorProducto`).

**Consume:** la Tarea 9 y `demandaSinCargar` (Tarea 3).

**Produce:**
- `itemsParaCompra(ws, ahora): Promise<ItemCompra[]>`: el proveedor sale de `Product.preferredProveedorId`; la demora, de `FotofficeInsumo.demoraDias`; los «siempre» se reconocen por nombre (Kodak 305, Sobre 19x24), con una constante `SIEMPRE` en `compra.ts`.
- `eventosProximos(ws, ahora): Promise<string[]>`: `FotofficePedido.eventDate` de los próximos 30 días, con `eventLabel`. Solo se mencionan en el porqué, sin sumar cantidad (decisión del plan).
- `prepararPropuestaCompra(ws, ahora, deps?): Promise<{creada: boolean; urgente: boolean}>`. Arma la propuesta en dos casos:
  - semanal: el lunes con el conteo HECHO, o el martes desde las 12:00 (en ese caso `sinConteo: true`);
  - urgente: cualquier día, si `esUrgente` y no hay una propuesta abierta.
  Pasos:
  1. Llama a Claude para el porqué de cada renglón.
  2. Guarda la propuesta en `PENDIENTE_SABI`, con `venceEn = ahora + plazo`.
  3. Avisa a Sabi por Telegram con «Ver en Mi día».
  Si no hay renglones, no crea nada.
- `promptDeCompra(renglones, faltantesSemana, eventos, demanda)`: el sistema le pide JSON `{resumen: string; porque: {productId: string; texto: string}[]}`.
- `parsearCompra(texto, productIds)`: devuelve null si los ids no coinciden exactamente.

- [ ] **Paso 1:** pruebas:
  - `parsearCompra` rechaza una respuesta que agrega un producto y una que omite uno;
  - con null se usan `porqueBase` y el resumen «Compras de esta semana: N renglones»;
  - `prepararPropuestaCompra` el lunes sin conteo no crea; el martes 12:30 crea con `sinConteo`;
  - dos llamadas en la misma semana crean una sola.
- [ ] **Paso 2:** implementar y sumar al cron, después de `recordarConteos`.
- [ ] **Paso 3:** commit «Propuesta de compra semanal».

### Task 11 (Tarea 11): Revisión de Sabi, aprobación de Daniel y vencidas

**Archivos:**
- Modificar: `lib/mi-dia/vista.ts` (tipo `"COMPRA"`), `lib/mi-dia/aprobaciones.ts` (`comprasPendientes`), `lib/mi-dia/resolver-aprobacion.ts`, `app/(shell)/mi-dia/acciones.ts`, `app/(shell)/mi-dia/MiDiaCliente.tsx`, `lib/agentes/vencidas.ts` y `lib/agentes/webhook-agentes.ts`.
- Crear: `app/(shell)/mi-dia/TarjetaCompra.tsx`, `lib/agentes/stock/resolver.ts` + `resolver.test.ts`, `lib/agentes/stock/mensaje.ts`.

**Produce:**
- `editarRenglon(ws, renglonId, {cantidad?: number; sacar?: boolean})`
- `agregarRenglon(ws, propuestaId, productId, cantidad)`: con `origen: "SABI"` y porqué «Lo agregó Sabi».
- `mandarADaniel(ws, propuestaId, userId)`: pasa de `PENDIENTE_SABI` a `PENDIENTE_DANIEL` con `updateMany`. Manda el Telegram a Daniel con la lista, el total estimado y los botones `st:a:<id>` / `st:d:<id>`.
- `resolverCompra(id, "APROBAR" | "CORREGIR" | "DESCARTAR", {userId: number | null; nota?: string})`:
  - **APROBAR:** solo desde `PENDIENTE_DANIEL`; avisa a Sabi «Daniel aprobó la compra: hacé el pedido».
  - **CORREGIR:** vuelve a `PENDIENTE_SABI` con `notaDaniel` y un `venceEn` nuevo.
  - **DESCARTAR:** desde cualquier estado pendiente.
- `totalEstimado(renglones): {pesos: number; sinCosto: number}`

- [ ] **Paso 1:** pruebas:
  - aprobar desde `PENDIENTE_SABI` es rechazado;
  - corregir deja `PENDIENTE_SABI` con la nota;
  - aprobar dos veces resuelve una sola;
  - `totalEstimado` con un renglón sin costo cuenta `sinCosto: 1`;
  - la propuesta vencida en `PENDIENTE_SABI` pasa a `PENDIENTE_DANIEL` y le llega a Daniel (rama STOCK en `deQuienEs`).
- [ ] **Paso 2:** la tarjeta en «Para aprobar» tiene:
  - el resumen;
  - los renglones con la cantidad editable y «Sacar»;
  - «Agregar producto» (buscador de `candidatos`);
  - la nota de Daniel, si la hay;
  - los botones «Mandar a Daniel» y «Descartar».
  Para Daniel muestra «Aprobar», «Corregir» y «Descartar». Se agregan `"COMPRA"` a `TIPOS_DE_APROBACION` y las acciones nuevas.
- [ ] **Paso 3:** en Telegram, la rama STOCK en `procesarBoton` atiende `st:a` y `st:d`, y en `procesarRespuesta` la respuesta de Daniel es CORREGIR con la nota. El último `else` ya no puede caer en Saludos para STOCK.
- [ ] **Paso 4:** las pruebas pasan, junto con todo `lib/mi-dia` y `lib/agentes`. Commit «Revisión y aprobación de la compra».

### Task 12 (Tarea 12): Pedido y recepción

**Archivos:**
- Modificar: `lib/agentes/stock/resolver.ts`, `TarjetaCompra.tsx` y `app/api/cron/mi-dia/route.ts`.
- Crear: `lib/agentes/stock/recepcion.ts` + `recepcion.test.ts`.

**Produce:**
- `marcarPedido(ws, renglonId, userId)`: de PROPUESTO a PEDIDO, con `pedidoEn`.
- `renglonesParaRecordar(renglones, recepciones, ahora): {renglonId; tipo: "RECORDAR" | "AVISAR_DANIEL" | "CERRAR"}[]`, donde `demora = demoraDias ?? 3`:
  - **RECORDAR:** pasaron `demora + 2` días desde `pedidoEn` sin una ENTRADA posterior de ese producto, y sin `recordadoEn`.
  - **AVISAR_DANIEL:** pasaron 5 días desde `recordadoEn`, todavía sin ENTRADA y sin `avisoDanielEn`.
  - **CERRAR:** hay una ENTRADA posterior (queda RECIBIDO), o el producto está inactivo o dado de baja (queda SACADO).
- `seguirPedidos(ws, ahora)`: aplica lo anterior en el cron, como tareas de «Mi día» para Sabi y un Telegram a Daniel.

- [ ] **Paso 1:** pruebas:
  - un pedido el 4/1 con demora 3: el 9/1 RECORDAR y el 14/1 AVISAR_DANIEL;
  - con una ENTRADA el 7/1, CERRAR;
  - con el producto dado de baja, CERRAR sin errores (Foco 5).
- [ ] **Paso 2:** la tarjeta aprobada tiene el botón «Pedido» por renglón, y queda visible hasta que todos estén PEDIDO, RECIBIDO o SACADO. Implementar y sumar `seguirPedidos` al cron.
- [ ] **Paso 3:** commit «Seguimiento de lo pedido hasta que llega».

### Task 13 (Tarea 13): Instructivo y cierre

**Archivos:** el instructivo nuevo en `lib/tutoriales/` (ver cómo está armado `mostrador-pedidos-a-proveedores`), visible con `sales.catalog`.

- [ ] **Paso 1:** escribir el instructivo «Falta algo y el conteo de los lunes»: cómo anotar desde «Mi día» y con `/falta`, cómo contar el ribbon (rollos sin abrir + lo que marca la impresora) y qué pasa con la propuesta. En el tono de los instructivos existentes.
- [ ] **Paso 2:** correr `pnpm exec vitest run --config vitest.config.ts lib/agentes lib/mi-dia lib/stock lib/telegram` y `pnpm exec eslint` sobre los archivos tocados. Esperado: todo en verde. El `tsc` completo lo valida el build de Vercel (localmente se cae por memoria).
- [ ] **Paso 3:** commit «Instructivo de Falta algo y conteo», y abrir el PR (lo sube Daniel).

### Puesta en marcha (no se ejecuta sin el OK de Daniel)

1. Aplicar la migración `20270415090000_fotoffice_stock_agente` y registrarla.
2. Cargar sobres 19x24 y bolsas como insumos, con el conteo real, y la demora de cada proveedor.
3. Elegir a Sabi como responsable de «Stock y compras».
4. Correr `configurarComandos` una vez, para el menú del bot.
