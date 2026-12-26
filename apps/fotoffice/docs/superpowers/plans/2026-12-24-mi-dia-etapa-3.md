# «Mi día», etapa 3: agentes con responsable — plan de trabajo

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Objetivo:** que lo que preparan los agentes le llegue a una persona responsable del equipo (en «Mi día» y por su Telegram, con Aprobar / Corregir / Descartar), que lo vencido pase a Daniel, y sumar el agente de Saludos para Cami.

**Arquitectura:** las aprobaciones no se copian: «Para aprobar» se arma leyendo cada tabla de origen (propuestas del Periodista, modelos y respuestas del Vendedor, saludos), igual que hoy se leen las cuotas. Un catálogo fijo de agentes en el código, una tabla de responsables por espacio y un registro de los mensajes de Telegram enviados permiten mandar cada propuesta al chat de su responsable y aceptar sus botones y respuestas. El agente de Saludos corre dentro del cron de «Mi día».

**Tecnología:** Next.js (`apps/fotoffice`, leer `node_modules/next/dist/docs/` antes de tocar páginas o acciones), Prisma (`packages/db/prisma/schema.prisma`), vitest con la base en memoria (`lib/circuitos/base-en-memoria.ts`), Claude con `lib/agentes/claude.ts` (`clienteReal`, `MODELO_CLAUDE`), bot de agentes (`lib/agentes/canal.ts`, `lib/telegram/api.ts`).

**Diseño:** `docs/superpowers/specs/2026-12-22-mi-dia-equipo-agentes-design.md`, sección «Etapa 3: agentes con responsable» y «Decisiones de Daniel → Quién hace qué».

## Lo que encontré y cómo lo resuelvo (decisiones de Claude; Daniel puede corregirlas)

- **No existe un agente de «publicaciones en redes».** El Periodista propone notas para el blog. Responsable por omisión del Periodista: Sabi. Cuando exista un agente de redes, se suma al catálogo.
- **No hay catálogo de agentes.** Se crea uno en el código: `PERIODISTA`, `VENDEDOR`, `SALUDOS`. El presupuesto automático tiene su propio bot y su pantalla «Por aprobar» por espacio: queda fuera de esta etapa.
- **Los agentes de hoy son globales** (un solo chat, el de Daniel). El Periodista y el Vendedor trabajan para DNX Estudio: sus responsables se configuran en ese espacio (`workspacePeriodista()`).
- **Boda o XV no está en ningún campo.** Se deduce del nombre del trabajo («XV de…», «Cumpleaños de 15», «Boda…», «Aniversario…»). Si no se reconoce, no hay saludo automático y sigue saliendo la tarea anual a mano.
- **El saludo no se manda solo.** Al aprobarlo, «Mi día» abre WhatsApp con el texto listo para el número del cliente (y Telegram devuelve el texto con el enlace). Nada sale al cliente sin que una persona lo apruebe y lo mande.
- **Quién es «Daniel» para lo vencido:** la persona de respaldo de «Mi día» (`FotofficeMiDiaAjustes.respaldoUserId`) en pantalla, y el chat de agentes de siempre para el aviso por Telegram.
- **Sin Telegram vinculado:** si la responsable no conectó su Telegram, la propuesta queda solo en su «Mi día». Si el agente no tiene responsable, va como hoy al chat de Daniel.

## Restricciones globales

- Todo texto de pantalla y de Telegram en español rioplatense, claro, sin jerga. Horas siempre en hora de Argentina.
- Sin staging: va directo a producción detrás de un interruptor apagado por omisión (`FotofficeMiDiaAjustes.agentesEncendido`). Apagado, todo funciona exactamente como hoy.
- Cinco bases comparten el esquema: conjuntos cerrados como TEXT con CHECK en el SQL, no enums nuevos. La migración se aplica a mano, antes del deploy, en cada base que tenga las tablas de «Mi día».
- «Algo sale al cliente sin aprobación: nunca.»
- Daniel deja de recibir las aprobaciones de rutina: solo le llega lo vencido y lo de agentes sin responsable.
- Pruebas con `./node_modules/.bin/vitest run <ruta>`; lint con `./node_modules/.bin/eslint <ruta>`. El `tsc` completo no entra en memoria en esta máquina: los tipos los controla el CI.
- Commits en español, terminando con `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Revisión: casos que más pueden fallar

1. Una persona toca un botón de una propuesta de un agente del que no es responsable (o de un mensaje viejo, después de que cambió la responsable): se rechaza con «Esto ya no está a tu cargo» y no cambia nada. → prueba en la tarea 4.
2. La misma pareja tiene trabajo de foto y de video del mismo evento: sale un solo saludo por año. → prueba en la tarea 7.
3. Se resuelve en «Mi día» y después se toca el botón viejo en Telegram: contesta «Ya estaba resuelta» y no repite la acción. → prueba en la tarea 6.
4. Cambia la responsable de un agente con propuestas pendientes: aparecen en el «Mi día» de la nueva y dejan de verse en el de la anterior. → prueba en la tarea 5.
5. Evento un 29 de febrero: en años no bisiestos el saludo sale el 28. Cliente sin teléfono: el saludo se prepara igual y al aprobarlo se ofrece copiar el texto con el aviso «No tiene teléfono cargado». → pruebas en la tarea 7.

---

### Task 1: tablas, interruptor y catálogo de agentes

**Archivos:**
- Modificar: `packages/db/prisma/schema.prisma` (modelos nuevos y una columna en `FotofficeMiDiaAjustes`)
- Crear: `packages/db/prisma/migrations/20270407090000_fotoffice_agentes_responsables/migration.sql`
- Crear: `apps/fotoffice/lib/agentes/catalogo.ts` (puro)
- Prueba: `apps/fotoffice/lib/agentes/catalogo.test.ts`

**Interfaces:**
- Produce:
  - `type Agente = "PERIODISTA" | "VENDEDOR" | "SALUDOS"`; `AGENTES: readonly Agente[]`.
  - `INFO_AGENTE: Record<Agente, { nombre: string; plazoHorasPorOmision: number | null; prefijoBoton: string }>` con: PERIODISTA `{ nombre: "Periodista (notas del blog)", plazoHorasPorOmision: 24, prefijoBoton: "pe" }`, VENDEDOR `{ nombre: "Vendedor (correos a contactos)", plazoHorasPorOmision: 48, prefijoBoton: "ve" }`, SALUDOS `{ nombre: "Saludos (aniversarios y cumpleaños)", plazoHorasPorOmision: null, prefijoBoton: "sa" }` (null = vence al terminar el día del saludo).
  - `agenteDelBoton(data: string | null): Agente | null` (por el prefijo antes de `:`).
  - Modelos Prisma:
    - `FotofficeAgenteResponsable { id, workspaceId, agente String, userId Int?, plazoHoras Int?, updatedAt }`, único `[workspaceId, agente]`.
    - `FotofficeAgenteMensaje { id, workspaceId, agente String, refId String, chatId String, messageId Int, tipo String, creadoEn DateTime @default(now()) }`, único `[chatId, messageId]`, índice `[agente, refId, tipo]`. `tipo` ∈ `PROPUESTA | VENCIDA`.
    - `FotofficeSaludo { id, workspaceId, proyectoId, clientId, fechaEvento DateTime @db.Date, anio Int, tipo String, texto String, estado String @default("PENDIENTE"), correcciones Int @default(0), correccionesPedidas Json @default("[]"), venceEn DateTime, creadoEn DateTime @default(now()), resueltoEn DateTime?, resueltoPor Int? }`, único `[workspaceId, clientId, fechaEvento, anio]`. `tipo` ∈ `BODA | XV`; `estado` ∈ `PENDIENTE | APROBADO | DESCARTADO`.
    - `FotofficeMiDiaAjustes.agentesEncendido Boolean @default(false)`.
  - Todos con relación a `Workspace` y `onDelete: Cascade`, como `FotofficeTelegramPersona`.

- [ ] **Paso 1: prueba que falla** — `catalogo.test.ts`: `agenteDelBoton("pe:p:abc")` → `"PERIODISTA"`, `agenteDelBoton("ve:a:x")` → `"VENDEDOR"`, `agenteDelBoton("sa:a:x")` → `"SALUDOS"`, `agenteDelBoton("ap:1")` → `null`, `agenteDelBoton(null)` → `null`; `AGENTES` tiene los tres y cada `prefijoBoton` es distinto.
- [ ] **Paso 2:** correr `./node_modules/.bin/vitest run lib/agentes/catalogo.test.ts` → falla (no existe el módulo).
- [ ] **Paso 3:** escribir `catalogo.ts`, los modelos y la migración. El SQL crea las tres tablas con sus únicos e índices, agrega la columna con `DEFAULT false`, y los CHECK: `agente IN ('PERIODISTA','VENDEDOR','SALUDOS')` en las dos tablas que lo tienen, `tipo IN ('PROPUESTA','VENCIDA')`, `tipo IN ('BODA','XV')`, `estado IN ('PENDIENTE','APROBADO','DESCARTADO')`. Correr `pnpm --filter @repo/db exec prisma generate` (o el script del paquete) para que la base en memoria y los tipos vean los modelos.
- [ ] **Paso 4:** la prueba pasa.
- [ ] **Paso 5: commit** — «Agentes con responsable: tablas, interruptor y catálogo».

### Task 2: responsables en Equipo

**Archivos:**
- Crear: `apps/fotoffice/lib/agentes/responsables.ts` (server-only)
- Modificar: `apps/fotoffice/app/(shell)/equipo/mi-dia/page.tsx` (sección nueva «Agentes»), `apps/fotoffice/app/(shell)/equipo/mi-dia/actions.ts` o el archivo de acciones que ya usa esa página
- Modificar: `apps/fotoffice/lib/mi-dia/ajustes.ts` (leer y guardar `agentesEncendido`)
- Prueba: `apps/fotoffice/lib/agentes/responsables.test.ts`, `apps/fotoffice/lib/mi-dia/ajustes.test.ts`

**Interfaces:**
- Consume: `Agente`, `AGENTES`, `INFO_AGENTE` (tarea 1).
- Produce:
  - `type ResponsableAgente = { agente: Agente; userId: number | null; plazoHoras: number | null }`.
  - `leerResponsables(workspaceId: string): Promise<ResponsableAgente[]>`: siempre los tres agentes, con `null` si no hay fila; `plazoHoras` cae al de `INFO_AGENTE` si la fila no lo trae.
  - `responsableDe(workspaceId: string, agente: Agente): Promise<ResponsableAgente>`.
  - `cambiarResponsable(ctx: CtxAjustesMiDia, agente: Agente, userId: number | null, plazoHoras: number | null): Promise<Resultado>`: solo dueño o administrador (mismo control que `cambiarRol`), `userId` tiene que ser miembro del equipo del espacio, `plazoHoras` entre 1 y 168 o null.
  - `AjustesMiDia.agentesEncendido: boolean`, guardado por `guardarAjustesMiDia`.

- [ ] **Paso 1: pruebas que fallan** — `responsables.test.ts`: sin filas devuelve los tres con `userId: null` y plazos 24 / 48 / null; `cambiarResponsable` guarda y `responsableDe` lo devuelve; un usuario que no es del equipo → `{ ok: false }`; plazo 0 o 200 → `{ ok: false }`; alguien sin permiso → `{ ok: false }`. En `ajustes.test.ts`: guardar `agentesEncendido: true` y leerlo.
- [ ] **Paso 2:** correrlas → fallan.
- [ ] **Paso 3:** implementar. En la página, debajo de «Quién hace cada parte»: un interruptor «Agentes con responsable» y una fila por agente con su nombre, un selector de persona (los mismos miembros que «Quién hace cada parte», más «Daniel (como hoy)» = null) y «Plazo para aprobar (horas)» (oculto para Saludos, que dice «Vence el mismo día del saludo»).
- [ ] **Paso 4:** las pruebas pasan; eslint sin errores en los archivos tocados.
- [ ] **Paso 5: commit** — «Equipo: elegir el responsable y el plazo de cada agente».

### Task 3: cada propuesta va al chat de su responsable

**Archivos:**
- Modificar: `apps/fotoffice/lib/agentes/canal.ts`
- Modificar: los lugares que hoy llaman a `destinoAgentes()` para mandar algo con botones: `lib/agentes/periodista/flujo.ts` y los envíos de `lib/agentes/vendedor/*` (modelos y respuestas). Los avisos sin botones del Buscador no cambian.
- Prueba: `apps/fotoffice/lib/agentes/canal.test.ts` (o el archivo de pruebas existente de canal), y las pruebas del Periodista y del Vendedor que verifican el envío

**Interfaces:**
- Consume: `responsableDe` (tarea 2), `FotofficeAgenteMensaje` (tarea 1), `FotofficeTelegramPersona`.
- Produce:
  - `destinoDelAgente(agente: Agente): Promise<{ token: string; chatId: string; esDeDaniel: boolean } | null>`:
    - interruptor apagado o sin responsable → el chat de agentes de siempre (`esDeDaniel: true`);
    - con responsable y su Telegram vinculado en el espacio del agente → su chat (`esDeDaniel: false`);
    - con responsable sin Telegram → `null` (queda solo en su «Mi día»).
  - `registrarMensaje(d: { workspaceId: string; agente: Agente; refId: string; chatId: string; messageId: number; tipo: "PROPUESTA" | "VENCIDA" }): Promise<void>`: no falla si ya existe.
  - `espacioDeLosAgentes(): string` = `workspacePeriodista()` (un solo lugar para el espacio de los agentes globales).

- [ ] **Paso 1: pruebas que fallan** — `destinoDelAgente`: apagado → chat de Daniel; encendido sin responsable → chat de Daniel; encendido con Sabi vinculada → chat de Sabi; encendido con Sabi sin vincular → `null`. Periodista: con Sabi responsable y vinculada, la propuesta se manda a su chat y queda registrada como `PROPUESTA`; con `null`, no se manda por Telegram y la propuesta queda `PENDIENTE` igual.
- [ ] **Paso 2:** correrlas → fallan.
- [ ] **Paso 3:** implementar y reemplazar las llamadas. Cada envío con botones registra su `messageId`. `destinoAgentes()` queda solo para el aviso de vencidas y los mensajes sin botones.
- [ ] **Paso 4:** pasan las pruebas nuevas y todas las de `lib/agentes`.
- [ ] **Paso 5: commit** — «Agentes: cada propuesta va al Telegram de su responsable».

### Task 4: el bot acepta botones y respuestas de la responsable

**Archivos:**
- Modificar: `apps/fotoffice/lib/agentes/webhook-agentes.ts`
- Modificar: `apps/fotoffice/lib/agentes/periodista/flujo.ts` y `apps/fotoffice/lib/agentes/vendedor/modelos.ts` (entradas por id para corregir)
- Prueba: `apps/fotoffice/lib/agentes/webhook-agentes.test.ts`

**Interfaces:**
- Consume: `agenteDelBoton`, `FotofficeAgenteMensaje`, `responsableDe`, `FotofficeTelegramPersona`.
- Produce:
  - `corregirPropuestaPorId(propuestaId: string, pedido: string, deps?): Promise<ResultadoAccion>` y `corregirVendedorPorId(tipo: "MODELO" | "HILO", id: string, pedido: string, deps?): Promise<ResultadoAccion>`. Las versiones de hoy por `messageId` pasan a buscar el id y llamar a estas. `ResultadoAccion = { ok: boolean; texto: string }` (la misma forma que ya devuelven publicar y descartar).
  - La nueva versión corregida se manda al mismo chat del que vino el pedido y se registra.
  - Regla del webhook (en orden): el chat de Daniel sigue funcionando como hoy, para cualquier agente. Un chat de persona es válido si está en `FotofficeTelegramPersona` del espacio de los agentes y esa persona es hoy la responsable del agente del botón (por `agenteDelBoton`) o del mensaje citado (por `FotofficeAgenteMensaje` con `chatId` y `messageId`). Si no, contesta «Esto ya no está a tu cargo.» y no hace nada. Toda respuesta y confirmación va a `update.chatId`, no a `canal.chatId`. Una respuesta citando un mensaje que no está en el registro → «No encontré esa propuesta.»
  - Los botones `sa:` (Saludos) se dirigen a la función de la tarea 7 (`resolverSaludo`); hasta que exista la tarea 7, esta tarea deja el enrutamiento con una dependencia inyectable.

- [ ] **Paso 1: pruebas que fallan** — Sabi responsable del Periodista: su «Publicar» publica y la confirmación va a su chat; su respuesta a un mensaje registrado corrige esa propuesta; Cami (no responsable) toca «Publicar» → «Esto ya no está a tu cargo.» y la propuesta sigue `PENDIENTE`; después de cambiar la responsable a Cami, el botón viejo de Sabi se rechaza; un chat que no es de nadie se ignora sin contestar (como hoy); el chat de Daniel sigue pudiendo todo. La misma `messageId` en dos chats distintos no se confunde.
- [ ] **Paso 2:** correrlas → fallan.
- [ ] **Paso 3:** implementar.
- [ ] **Paso 4:** pasan las nuevas y todas las de `webhook-agentes.test.ts`, `periodista` y `vendedor`.
- [ ] **Paso 5: commit** — «Bot de agentes: la responsable aprueba, corrige y descarta desde su Telegram».

### Task 5: qué tiene cada persona para aprobar

**Archivos:**
- Crear: `apps/fotoffice/lib/mi-dia/aprobaciones.ts` (server-only) y `apps/fotoffice/lib/mi-dia/aprobaciones-puro.ts` (plazo y vencimiento, puro)
- Modificar: `apps/fotoffice/lib/mi-dia/vista.ts` (tipo nuevo), `apps/fotoffice/lib/mi-dia/datos.ts` (`MiDia.paraAprobar`), `apps/fotoffice/lib/mi-dia/telegram.ts` (el resumen cuenta las aprobaciones en vez del 0 fijo)
- Prueba: `apps/fotoffice/lib/mi-dia/aprobaciones.test.ts`, `apps/fotoffice/lib/mi-dia/telegram.test.ts`

**Interfaces:**
- Consume: `leerResponsables`, `INFO_AGENTE`, `FotofficeSaludo`.
- Produce:
  - En `vista.ts`: `type ItemAprobacion = { agente: Agente; tipo: "NOTA" | "MODELO" | "RESPUESTA" | "SALUDO"; id: string; titulo: string; detalle: string | null; creadaEn: string; venceEn: string; vencida: boolean; responsableNombre: string | null }` y `MiDia.paraAprobar: ItemAprobacion[]` (vacía con el interruptor apagado).
  - `venceLaAprobacion(creadaEn: Date, plazoHoras: number): Date` y `estaVencida(venceEn: Date, ahora: Date): boolean` (puras).
  - `aprobacionesDe(d: { workspaceId: string; userId: number; respaldoUserId: number | null }, ahora: Date): Promise<ItemAprobacion[]>`:
    - Fuentes: `FotofficeAgentePropuesta` en `PENDIENTE` (agente PERIODISTA), `DnxVendedorModelo` en `PROPUESTO`, `DnxVendedorHilo` en `ESPERA_DANIEL`, `FotofficeSaludo` en `PENDIENTE` del espacio. Las tres primeras solo cuando el espacio es `espacioDeLosAgentes()`.
    - Le toca a la persona si es la responsable del agente; a quien es respaldo le tocan además las de agentes sin responsable y todas las vencidas.
    - Orden: vencidas primero, después por `venceEn`.
  - `contarAprobaciones(...)`, misma regla, para el resumen de Telegram.

- [ ] **Paso 1: pruebas que fallan** — Sabi responsable del Periodista ve la nota pendiente y Cami no; con Cami responsable de Saludos, Cami ve el saludo; una nota de hace 30 horas con plazo 24 aparece vencida y la ve también el respaldo; el Vendedor sin responsable lo ve el respaldo; **al cambiar la responsable del Periodista de Sabi a Cami, la nota pasa al «Mi día» de Cami y desaparece del de Sabi**; con el interruptor apagado, lista vacía; el resumen dice «hoy tenés 1 para aprobar…».
- [ ] **Paso 2:** correrlas → fallan.
- [ ] **Paso 3:** implementar.
- [ ] **Paso 4:** pasan, y las de `lib/mi-dia` siguen en verde.
- [ ] **Paso 5: commit** — «Mi día: lo que cada persona tiene para aprobar».

### Task 6: sección «Para aprobar» con Aprobar, Corregir y Descartar

**Archivos:**
- Crear: `apps/fotoffice/lib/mi-dia/resolver-aprobacion.ts` (server-only)
- Modificar: `apps/fotoffice/app/(shell)/mi-dia/MiDiaCliente.tsx`, `apps/fotoffice/app/(shell)/mi-dia/acciones.ts`
- Prueba: `apps/fotoffice/lib/mi-dia/resolver-aprobacion.test.ts`

**Interfaces:**
- Consume: `ItemAprobacion`, `aprobacionesDe` (tarea 5), `publicarPropuesta`, `descartarPropuesta`, `corregirPropuestaPorId`, `procesarBotonVendedor`, `corregirVendedorPorId` (tarea 4), `resolverSaludo` (tarea 7, inyectable).
- Produce:
  - `resolverAprobacion(ctx: { workspaceId: string; userId: number; respaldoUserId: number | null }, p: { agente: Agente; tipo: ItemAprobacion["tipo"]; id: string; accion: "APROBAR" | "CORREGIR" | "DESCARTAR"; pedido?: string }, ahora: Date): Promise<{ ok: boolean; texto: string; abrir?: string }>`:
    - Primero verifica que el ítem esté en `aprobacionesDe` de esa persona; si no → `{ ok: false, texto: "Esto ya no está a tu cargo." }`.
    - Mapa de acciones: NOTA → publicar / corregir / descartar; MODELO → aprobar / corregir / descartar del Vendedor; RESPUESTA → «Enviar» / corregir / «Lo contesto yo»; SALUDO → `resolverSaludo`.
    - CORREGIR sin `pedido` (vacío o solo espacios) → `{ ok: false, texto: "Escribí qué querés cambiar." }`.
    - `abrir` = enlace para abrir en otra pestaña (el WhatsApp del saludo).
  - Al resolver en pantalla, al mensaje de Telegram registrado se le sacan los botones (con `cambiarBotones`), si existe.
  - En pantalla: sección «Para aprobar» entre «Atrasadas» y «Para hacer hoy», con una tarjeta por ítem (agente, título, detalle, «vence …», marca «Vencida»), botones Aprobar y Descartar, y Corregir que despliega un cuadro de texto y «Mandar corrección». Las vencidas también se cuentan en «Atrasadas».

- [ ] **Paso 1: pruebas que fallan** — aprobar una nota la publica; descartar la descarta; corregir sin texto pide el texto; corregir con texto llama a la corrección con ese pedido; **resolver algo que ya estaba resuelto (por ejemplo, publicado desde Telegram) devuelve `ok: false` con «Ya estaba resuelta.» y no repite la acción**; Cami no puede resolver la nota de Sabi; el botón viejo de Telegram, después de resolver en pantalla, contesta «Ya estaba resuelta.».
- [ ] **Paso 2:** correrlas → fallan.
- [ ] **Paso 3:** implementar la función, las acciones de servidor (que revalidan `/mi-dia`) y la sección. Si alguna de las funciones de los agentes no distingue «ya resuelta», se agrega ese control en esa función.
- [ ] **Paso 4:** pasan; eslint sin errores.
- [ ] **Paso 5: commit** — «Mi día: aprobar, corregir y descartar lo que preparan los agentes».

### Task 7: agente de Saludos

**Archivos:**
- Crear: `apps/fotoffice/lib/agentes/saludos/clasificar.ts` (puro), `.../saludos/prompt.ts` (puro), `.../saludos/preparar.ts`, `.../saludos/resolver.ts`, `.../saludos/mensaje.ts` (texto y botones de Telegram, puro)
- Modificar: `apps/fotoffice/app/api/cron/mi-dia/route.ts` (llama a `prepararSaludos` antes de los resúmenes; el reporte suma `saludos`), `apps/fotoffice/lib/agentes/webhook-agentes.ts` (conecta `sa:` y las respuestas a saludos)
- Prueba: `.../saludos/clasificar.test.ts`, `.../saludos/preparar.test.ts`, `.../saludos/resolver.test.ts`, `app/api/cron/mi-dia/route.test.ts`

**Interfaces:**
- Consume: `destinoDelAgente`, `registrarMensaje` (tarea 3), `clienteReal`, `MODELO_CLAUDE` (`lib/agentes/claude.ts`), `aniversarioProximo` o la lógica equivalente de `lib/mi-dia/plazos.ts`.
- Produce:
  - `clasificarEvento(nombre: string): "BODA" | "XV" | null`: XV si el nombre tiene `XV`, `15` como número suelto o «quince»; BODA si tiene «boda», «casamiento», «civil» o «aniversario»; si no, null. XV gana si están las dos.
  - `fechaDelSaludo(fechaEvento: string, anio: number): string`: mismo día y mes en ese año; el 29/02 cae el 28/02 en años no bisiestos.
  - `prepararSaludos(workspaceId: string, ahora: Date, deps?): Promise<{ preparados: number; fallidos: number }>`:
    - Solo con el interruptor encendido.
    - Busca trabajos con `eventDate` de circuitos cuyo nombre contiene «evento», con año del evento menor al actual, y cuyo saludo de este año cae hoy o mañana (día argentino). El trabajo puede estar cerrado.
    - Clasifica por nombre; los null se saltean.
    - Un saludo por `[clientId, fechaEvento, anio]` (foto y video del mismo evento = uno).
    - Tope `SALUDOS_POR_CORRIDA = 10`.
    - Redacta con Claude: un mensaje de WhatsApp corto, cálido y en rioplatense, para el aniversario número N (boda) o el cumpleaños número 15+N (XV), firmado por el estudio. En el pedido van las últimas 10 correcciones pedidas a saludos del espacio y los últimos 3 textos aprobados, como «lo que aprendimos».
    - Guarda el saludo con `venceEn` = fin del día del saludo en hora argentina.
    - Lo manda a `destinoDelAgente("SALUDOS")` con el texto y los botones ✅ Aprobar (`sa:a:<id>`) y ❌ Descartar (`sa:d:<id>`), más «Para corregir, respondé a este mensaje», y lo registra.
    - Si Claude falla, no crea nada y lo intenta en la corrida siguiente.
  - `resolverSaludo(id: string, accion: "APROBAR" | "CORREGIR" | "DESCARTAR", d: { userId: number | null; pedido?: string }, deps?): Promise<{ ok: boolean; texto: string; abrir?: string }>`:
    - Si no está `PENDIENTE` → «Ya estaba resuelta.».
    - APROBAR → `APROBADO`, `resueltoPor`, y `abrir` = `https://wa.me/<número>?text=<texto>` con el teléfono del cliente normalizado (usar el normalizador que ya usa la Bandeja para WhatsApp). Si no hay teléfono: sin `abrir` y el texto «No tiene teléfono cargado: copiá el saludo y mandalo a mano.».
    - CORREGIR → reescribe con Claude siguiendo el pedido, suma 1 a `correcciones` (tope 5, como el Periodista), agrega el pedido a `correccionesPedidas` y manda la nueva versión con botones al mismo chat.
    - DESCARTAR → `DESCARTADO`.
    - En Telegram, APROBAR contesta con el texto y el enlace para abrir WhatsApp.
  - Con el interruptor encendido, `sincronizarTareas` deja de crear las tareas `ANUAL` para los trabajos que `clasificarEvento` reconoce (las cubre el agente); los no reconocidos siguen con su tarea a mano.

- [ ] **Paso 1: pruebas que fallan** —
  - `clasificar`: «XV de Orne · Proof 2018» → XV; «Fotografía o Video de Cumpleaños de 15 - Video Backstage» → XV; «Boda Sofía y Franco» → BODA; «10 Aniversario Marula y Franco» → BODA; «Ffiesta sorpresa cumple de 78 años de una abuela» → null; `fechaDelSaludo("2020-02-29", 2027)` → `"2027-02-28"`, y en 2028 → `"2028-02-29"`.
  - `preparar`: un XV de 2020-12-25 el 24/12/2026 prepara un saludo de 21 años (15+6) con `venceEn` = 2026-12-26T02:59:59.999Z; **un trabajo de foto y otro de video del mismo cliente y fecha preparan uno solo**; correr dos veces no duplica; un evento de este año no prepara nada; un nombre no reconocido no prepara nada; si Claude falla no queda nada guardado; con el interruptor apagado no hace nada; el pedido a Claude incluye las correcciones anteriores.
  - `resolver`: aprobar devuelve el enlace de WhatsApp con el texto; **sin teléfono, aprueba igual y devuelve el aviso**; corregir con pedido manda la versión nueva y suma la corrección; la sexta corrección se rechaza; resolver dos veces → «Ya estaba resuelta.».
  - `sincronizar`: encendido, un XV no recibe la tarea anual y un trabajo no reconocido sí.
  - `route.test.ts`: el cron llama a `prepararSaludos` en cada espacio encendido y suma `saludos` al reporte; si falla, sigue con lo demás.
- [ ] **Paso 2:** correrlas → fallan.
- [ ] **Paso 3:** implementar.
- [ ] **Paso 4:** pasan las nuevas y todas las de `lib/agentes`, `lib/mi-dia` y el cron.
- [ ] **Paso 5: commit** — «Agente de Saludos: aniversarios y cumpleaños de XV para Cami».

### Task 8: lo vencido pasa a Daniel

**Archivos:**
- Crear: `apps/fotoffice/lib/agentes/vencidas.ts`
- Modificar: `apps/fotoffice/app/api/cron/mi-dia/route.ts` (llama a `avisarVencidas` después de `prepararSaludos`; el reporte suma `vencidas`)
- Prueba: `apps/fotoffice/lib/agentes/vencidas.test.ts`, `apps/fotoffice/app/api/cron/mi-dia/route.test.ts`

**Interfaces:**
- Consume: `aprobacionesDe` / la regla de vencimiento (tarea 5), `destinoAgentes()`, `registrarMensaje` con `tipo: "VENCIDA"`.
- Produce: `avisarVencidas(workspaceId: string, ahora: Date, deps?): Promise<{ avisadas: number }>`:
  - Para cada aprobación vencida que todavía no tiene un registro `VENCIDA`, manda al chat de Daniel una sola vez: «⏰ Se venció sin aprobar: <título> (de <responsable>, vencía <fecha y hora>).», con los mismos botones del agente, y la registra.
  - Las de agentes sin responsable no se avisan: ya le llegaron a Daniel.
  - Solo con el interruptor encendido.

- [ ] **Paso 1: pruebas que fallan** — una nota de Sabi vencida → un aviso a Daniel con botones; la corrida siguiente no repite; una nota no vencida no avisa; un agente sin responsable no avisa; desde ese aviso, el chat de Daniel puede publicarla (cubierto por la regla de la tarea 4); apagado → nada.
- [ ] **Paso 2:** correrlas → fallan.
- [ ] **Paso 3:** implementar.
- [ ] **Paso 4:** pasan.
- [ ] **Paso 5: commit** — «Agentes: lo que se vence sin aprobar le llega a Daniel».

### Task 9: puesta en marcha (solo con el visto bueno de Daniel)

No se ejecuta sin que Daniel lo apruebe en el chat.

- [ ] Abrir el PR, esperar el CI en verde y fusionar.
- [ ] Antes del deploy: aplicar la migración a mano en las bases que tienen las tablas de «Mi día» (primero confirmar en cuáles están `FotofficeMiDiaAjustes` y `FotofficeTelegramPersona`) y registrarla en `_prisma_migrations` con su checksum.
- [ ] En DNX Estudio (`cmv5z6qxwwmmhf0q5gp8qja1j`), desde Equipo: Periodista → Sabi (995), plazo 24 h; Saludos → Cami (997); Vendedor → Daniel (como hoy).
- [ ] Pedirles a Sabi y a Cami que toquen «Conectar Telegram» en su «Mi día». Sin eso, las propuestas les quedan solo en pantalla.
- [ ] Encender «Agentes con responsable» y verificar con una corrida del Periodista (botón de `/admin/agentes`) que la nota le llega a Sabi y no a Daniel.
- [ ] Verificar en la base, al día siguiente, los saludos preparados y que no se crearon tareas anuales para esos trabajos.
