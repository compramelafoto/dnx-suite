# Agente de Cobranzas — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Un agente que cada día propone a Cami un reclamo por WhatsApp para cada pedido con cuotas vencidas (últimos 90 días), con los datos para transferir y el monto, que al aprobarse sale solo desde el número de DNX por la Bandeja.

**Architecture:** Copia el molde del agente de Saludos (`lib/agentes/saludos/*`): tabla propia, propuesta por Telegram y en «Mi día», aprobar/corregir/descartar. El envío copia `avisarPorWhatsapp` de `lib/proyectos/aviso-listo-servidor.ts`: texto libre con la ventana de 24 h abierta, plantilla de Meta si no. La lógica de qué paso toca y el armado del mensaje son módulos PUROS con pruebas; los demás archivos sólo leen, guardan y llaman.

**Tech Stack:** Next.js (app router, ver AGENTS.md), Prisma 7 (`@repo/db`, esquema `packages/db/prisma/schema.prisma`), vitest con `crearBaseEnMemoria` (`lib/circuitos/base-en-memoria.ts`), Claude por `lib/agentes/claude.ts`.

**Spec:** `apps/fotoffice/docs/superpowers/specs/2026-12-27-agente-cobranzas-design.md`

Todas las rutas son relativas a `apps/fotoffice/` salvo las de `packages/`. Pruebas: `pnpm --filter fotoffice exec vitest run <ruta>` (no correr el build completo).

## Global Constraints

- Nada sale al cliente sin aprobación de una persona.
- Claude **nunca** escribe montos ni datos bancarios: el bloque de transferencia y la plantilla los arma el código desde `leerAjustesCobro` y el saldo.
- Sin monto único: se pide el saldo justo. No se crean `FotofficeEsperaPago`.
- Cuotas reclamables: saldo > 0, pedido no `CANCELADO`, no cargo extra (`cuotasDeCargo(items)` de `lib/pedidos/cargos-puro.ts`), vencidas entre hoy − 90 días y ayer (días argentinos).
- Un reclamo por pedido, por la suma de los saldos reclamables.
- Escalera: paso 1 desde el día siguiente al vencimiento; paso 2 y 3 a los 7 días de resuelto el anterior; aviso a Daniel 7 días después de resuelto el paso 3, una sola vez. Resuelto = `ENVIADA`, `DESCARTADA` o `VENCIDA`. Pendiente con 7 días de creada → `VENCIDA`.
- Reinicio: la escalera se agrupa por `vencimientoBase` (el `dueDate` más viejo entre las cuotas reclamables); si cambia, empieza en el paso 1.
- Plantillas: `recordatorio_cuota` (paso 1) y `segundo_aviso_cuota` (paso 2), idioma `es_AR`, cuerpo `[nombre, trabajo, monto, alias, cbuCvu, titular]`.
- Agente `COBRANZAS`: nombre «Cobranzas (cuotas vencidas)», plazo por omisión 48 h, prefijo de botón `co`.
- Hasta 10 propuestas por corrida y por espacio (`COBRANZAS_POR_CORRIDA = 10`), primero las más atrasadas.
- Tope de 5 correcciones (`MAX_CORRECCIONES_COBRANZA = 5`); corregir sólo con la ventana de 24 h abierta.
- Montos: `$150.000` (punto de miles, sin centavos si son cero; con coma si los hay: `$150.000,50`).
- Textos en español rioplatense, cálidos, sin reproche; «dinero», nunca «plata».
- Sin conexión de WhatsApp en `REAL` o sin alias ni CBU/CVU, el espacio no recibe propuestas.
- Fuera de la ventana sólo se propone con `FOTOFFICE_COBRANZA_PLANTILLAS=1` (se enciende cuando Meta aprueba las plantillas).
- Migración SQL a mano, nombre `20270410090000_fotoffice_cobranzas`; no se aplica en este plan.

## Review Focus

1. Cuota pagada entre que se propuso y se aprobó → al aprobar no sale nada, la propuesta queda `PAGADA` y se dice «Ya está paga, no se mandó nada.» (prueba en Tarea 6).
2. Cliente sin teléfono ni chat → la propuesta se crea, aprobar no envía y devuelve el texto para copiar, y cuenta como `ENVIADA` (prueba en Tarea 6).
3. Pedido con una cuota vencida hace 100 días y otra hace 10 → sólo se reclama la de 10, y `vencimientoBase` es su fecha (prueba en Tarea 2).
4. Dos corridas del cron el mismo día → no se duplica la propuesta (restricción única + `P2002` ignorado; prueba en Tarea 5).
5. Meta rechaza el envío de la plantilla → la propuesta vuelve a `PENDIENTE` con `error` y la respuesta lo dice (prueba en Tarea 6).

---

### Task 1: Tabla, migración y catálogo

**Files:**
- Modify: `packages/db/prisma/schema.prisma` (modelo nuevo y relación inversa en `Workspace`)
- Create: `packages/db/prisma/migrations/20270410090000_fotoffice_cobranzas/migration.sql`
- Modify: `lib/agentes/catalogo.ts`, `lib/agentes/catalogo.test.ts`
- Modify: `lib/circuitos/base-en-memoria.ts` (valores por omisión de `fotofficeCobranza`)

**Interfaces:**
- Produces: modelo `FotofficeCobranza` (`prisma.fotofficeCobranza`); `"COBRANZAS"` en `AGENTES`.

- [ ] **Step 1: Prueba** en `catalogo.test.ts`: `expect(agenteDelBoton("co:a:abc")).toBe("COBRANZAS")` y `expect(INFO_AGENTE.COBRANZAS).toEqual({ nombre: "Cobranzas (cuotas vencidas)", plazoHorasPorOmision: 48, prefijoBoton: "co" })`.
- [ ] **Step 2:** Correr `pnpm --filter fotoffice exec vitest run lib/agentes/catalogo.test.ts` → FALLA.
- [ ] **Step 3: Modelo** (con comentarios `///` como `FotofficeSaludo`):

```prisma
model FotofficeCobranza {
  id                  String    @id @default(cuid())
  workspaceId         String
  pedidoId            String
  cuotaIds            Json
  montoArs            Decimal   @db.Decimal(12, 2)
  vencimientoBase     DateTime  @db.Date
  /// 1 recordatorio | 2 segundo aviso | 3 llamado
  paso                Int
  /// TEXTO | PLANTILLA (cómo salió; null mientras no salió)
  via                 String?
  texto               String    @default("")
  /// PENDIENTE | ENVIADA | DESCARTADA | PAGADA | VENCIDA
  estado              String    @default("PENDIENTE")
  error               String?
  correcciones        Int       @default(0)
  correccionesPedidas Json      @default("[]")
  venceEn             DateTime
  creadaEn            DateTime  @default(now())
  resueltaEn          DateTime?
  resueltaPor         Int?
  avisoDaniel         DateTime?

  workspace Workspace       @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  pedido    FotofficePedido @relation(fields: [pedidoId], references: [id], onDelete: Cascade)

  @@unique([pedidoId, vencimientoBase, paso])
  @@index([workspaceId, estado])
}
```

  Migración: `CREATE TABLE` equivalente con `CHECK (estado IN (...))`, `CHECK (paso IN (1,2,3))`, `CHECK (via IS NULL OR via IN ('TEXTO','PLANTILLA'))`, el índice único y el índice, las dos FK con `ON DELETE CASCADE` (copiar el estilo de `20270405090000_fotoffice_mi_dia`). Agregar `"COBRANZAS"` a `AGENTES` e `INFO_AGENTE` con los valores de la prueba. En `base-en-memoria.ts`, defaults: `via: null, texto: "", estado: "PENDIENTE", error: null, correcciones: 0, correccionesPedidas: [], creadaEn: new Date(), resueltaEn: null, resueltaPor: null, avisoDaniel: null`.
- [ ] **Step 4:** `pnpm --filter @repo/db exec prisma validate` y `prisma generate`; la prueba del Step 2 → PASA. Correr también `lib/agentes` completo: si algún `Record<Agente, …>` exhaustivo falla al compilar o en prueba, completarlo (en `app/(shell)/equipo/mi-dia/page.tsx` el plazo de COBRANZAS se edita en horas como el resto).
- [ ] **Step 5: Commit** `git commit -m "Cobranzas: tabla, migración y lugar en el catálogo de agentes"`.

### Task 2: Escalera (módulo puro)

**Files:**
- Create: `lib/agentes/cobranzas/escalera.ts`, `lib/agentes/cobranzas/escalera.test.ts`

**Interfaces:**
- Produces:

```ts
export type CuotaParaCobrar = { id: string; dueDate: string; saldo: number; esCargo: boolean };
export type PasoAnterior = { id: string; paso: 1 | 2 | 3; vencimientoBase: string; estado: string; resueltaEn: string | null; avisoDaniel: boolean };
export type Decision =
  | { accion: "PROPONER"; paso: 1 | 2 | 3; vencimientoBase: string; cuotaIds: string[]; montoArs: number }
  | { accion: "AVISAR_DANIEL"; cobranzaId: string }
  | { accion: "NADA" };
export const DIAS_ENTRE_PASOS = 7;
export const DIAS_HACIA_ATRAS = 90;
export function cuotasReclamables(cuotas: CuotaParaCobrar[], hoy: string): CuotaParaCobrar[];
export function decidir(cuotas: CuotaParaCobrar[], historial: PasoAnterior[], hoy: string): Decision;
```

  Fechas `"AAAA-MM-DD"` (día argentino); `resueltaEn` es el día argentino en que se resolvió. `montoArs` en pesos, sumado en centavos (`aCentavos`/`desdeCentavos` de `lib/pedidos/plan-cuotas.ts`).

- [ ] **Step 1: Pruebas** (`hoy = "2026-12-27"`):
  - `cuotasReclamables`: excluye saldo 0, `esCargo`, `dueDate` = hoy, `dueDate` = `"2026-09-27"` (hace 91 días); incluye `"2026-09-28"` (90) y `"2026-12-26"`.
  - sin reclamables → `{ accion: "NADA" }`.
  - una cuota del `"2026-12-26"` con saldo 150000 y sin historial → `{ accion: "PROPONER", paso: 1, vencimientoBase: "2026-12-26", cuotaIds: [id], montoArs: 150000 }`.
  - dos cuotas (`"2026-12-01"` 100000,10 y `"2026-12-20"` 50000) → paso 1, `vencimientoBase: "2026-12-01"`, `montoArs: 150000.1`, `cuotaIds` ordenados por fecha.
  - cuota de hace 100 días + cuota de hace 10 → `vencimientoBase` = la de hace 10 (Review Focus 3).
  - historial con un PENDIENTE de la misma base → `NADA`.
  - paso 1 `ENVIADA` resuelto `"2026-12-21"` → `NADA`; resuelto `"2026-12-20"` → `PROPONER` paso 2.
  - paso 1 `DESCARTADA` y paso 1 `VENCIDA` cuentan igual que `ENVIADA`.
  - paso 2 resuelto hace 7 días → paso 3.
  - paso 3 resuelto hace 7 días sin aviso → `{ accion: "AVISAR_DANIEL", cobranzaId }`; con `avisoDaniel: true` → `NADA`.
  - historial con pasos de otra `vencimientoBase` no cuenta: base nueva → paso 1.
  - un paso `PAGADA` de la misma base no cuenta como resuelto (si vuelve a haber deuda con esa base, se sigue desde el último resuelto).
- [ ] **Step 2:** Correr → FALLA.
- [ ] **Step 3:** Implementar. El paso siguiente sale del mayor `paso` resuelto de la base; la espera se cuenta con `sumarDias(resueltaEn, 7) <= hoy` (`lib/equipo/fechas.ts`).
- [ ] **Step 4:** Correr → PASA.
- [ ] **Step 5: Commit** `"Cobranzas: qué paso de la escalera toca a cada pedido"`.

### Task 3: Mensajes (módulo puro)

**Files:**
- Create: `lib/agentes/cobranzas/mensaje.ts`, `lib/agentes/cobranzas/mensaje.test.ts`

**Interfaces:**
- Consumes: `DatosTransferencia` (`lib/cobro-ajustes/datos.ts`), `Plantilla` (`lib/bandeja/plantilla-meta.ts`, sólo el tipo), `TecladoTelegram`, `escaparHtml` (`lib/agentes/periodista/mensaje.ts`).
- Produces:

```ts
export function montoCobranza(pesos: number): string;
export function bloqueTransferencia(montoArs: number, d: DatosTransferencia): string;
export function textoParaEnviar(textoClaude: string, montoArs: number, d: DatosTransferencia): string;
export const PLANTILLAS_COBRANZA: { 1: "recordatorio_cuota"; 2: "segundo_aviso_cuota" };
export function plantillaDeCobranza(paso: 1 | 2, x: { nombre: string; trabajo: string; montoArs: number; datos: DatosTransferencia }): Plantilla;
export type DatosMensajeCobranza = { paso: 1 | 2 | 3; nombre: string; trabajo: string; telefono: string | null; montoArs: number; diasDeAtraso: number; contenido: string; via: "TEXTO" | "PLANTILLA" | "LLAMADO"; version?: number };
export function mensajeDeCobranza(d: DatosMensajeCobranza): string;   // HTML de Telegram
export function tecladoDeCobranza(id: string, paso: 1 | 2 | 3): TecladoTelegram;
```

- [ ] **Step 1: Pruebas:**
  - `montoCobranza(150000) === "$150.000"`, `montoCobranza(150000.5) === "$150.000,50"`, `montoCobranza(1234567.89) === "$1.234.567,89"`.
  - `bloqueTransferencia(150000, { alias: "dnx.estudio", cbuCvu: "0000003100012345678901", titular: "Daniel Cuart", cuit: "20123456789", banco: "Mercado Pago" })` es exactamente:
    ```
    Monto a transferir: $150.000
    Alias: dnx.estudio
    CBU/CVU: 0000003100012345678901
    Titular: Daniel Cuart · CUIT: 20123456789 · Banco: Mercado Pago
    Cuando transfieras, mandanos el comprobante por acá. 🙌
    ```
    Con `cbuCvu: null` no hay línea de CBU; con titular, CUIT y banco nulos no hay esa línea; con sólo alguno, se unen los presentes con ` · `.
  - `textoParaEnviar("Hola Ana…", …)` = texto + `"\n\n"` + bloque.
  - `plantillaDeCobranza(1, …)` → `{ nombre: "recordatorio_cuota", idioma: "es_AR", cuerpo: ["Ana", "XV de Ana", "$150.000", "dnx.estudio", "0000003100012345678901", "Daniel Cuart"] }`; un dato nulo va como `"—"`.
  - `tecladoDeCobranza("x", 1)` → botones `✅ Aprobar y enviar` (`co:a:x`) y `❌ Descartar` (`co:d:x`); con paso 3 → `📞 Ya llamé` (`co:a:x`) y `❌ Descartar`.
  - `mensajeDeCobranza` escapa el HTML del nombre y del contenido; con `via: "PLANTILLA"` incluye «Sale con el texto fijo aprobado por Meta: no se puede corregir.»; con `via: "TEXTO"` incluye «Para corregir, respondé a este mensaje.»; con paso 3 incluye el teléfono o «Sin teléfono cargado».
- [ ] **Step 2:** Correr → FALLA.
- [ ] **Step 3:** Implementar. `montoCobranza` con `Intl.NumberFormat("es-AR", { minimumFractionDigits: 0|2, maximumFractionDigits: 2 })` según tenga centavos, precedido de `$` sin espacio.
- [ ] **Step 4:** Correr → PASA.
- [ ] **Step 5: Commit** `"Cobranzas: el texto del reclamo, la plantilla y el mensaje de Telegram"`.

### Task 4: Redacción con Claude

**Files:**
- Create: `lib/agentes/cobranzas/prompt.ts`, `lib/agentes/cobranzas/redactor.ts`, `lib/agentes/cobranzas/prompt.test.ts`

**Interfaces:**
- Consumes: `conversar`, `DepsClaude`, `ResultadoParseo` (`lib/agentes/claude.ts`); mismo patrón que `lib/agentes/saludos/prompt.ts` y `redactor.ts`.
- Produces:

```ts
export type DatosRedaccionCobranza = { paso: 1 | 2; nombre: string; trabajo: string; fechaEvento: string | null; cuotasPagadas: number; cuotasTotales: number; diasDeAtraso: number };
export type Aprendido = { correcciones: string[]; aprobados: string[] };
export type EntradaCobranza = { estudio: string; datos: DatosRedaccionCobranza; aprendido: Aprendido; anterior?: { texto: string; pedido: string } };
export const MAX_LARGO_COBRANZA = 600;
export function sistemaDeCobranzas(estudio: string): string;
export function pedidoDeCobranza(e: EntradaCobranza): string;
export function parsearCobranza(texto: string): ResultadoParseo<string>;
export type RedactarCobranza = (e: EntradaCobranza, hasta: number) => Promise<{ ok: true; texto: string } | { ok: false; motivo: string }>;
export function redactorDeCobranzas(deps?: DepsClaude): RedactarCobranza;
```

- [ ] **Step 1: Pruebas** de las funciones puras:
  - `sistemaDeCobranzas("DNX Estudio")` menciona: de 3 a 5 líneas; sin montos, sin números de cuenta ni alias («los agrega el sistema»); paso 1 amable, paso 2 más claro y pide una fecha de pago; nunca «plata»; firma como el estudio.
  - `pedidoDeCobranza` incluye nombre, trabajo, `cuotasPagadas` de `cuotasTotales`, días de atraso, el paso, las correcciones aprendidas y, si hay `anterior`, el texto y lo pedido.
  - `parsearCobranza`: vacío → error; más de `MAX_LARGO_COBRANZA` → error; un texto con `$` seguido de dígitos o con 22 dígitos seguidos → error («El texto no puede traer montos ni datos bancarios»); un texto normal → ok recortado.
- [ ] **Step 2:** Correr → FALLA.
- [ ] **Step 3:** Implementar; `redactorDeCobranzas` es una copia de `redactorDeClaude` de Saludos con estas funciones.
- [ ] **Step 4:** Correr → PASA.
- [ ] **Step 5: Commit** `"Cobranzas: Claude redacta el recordatorio sin cifras"`.

### Task 5: Preparar las propuestas (cron)

**Files:**
- Create: `lib/agentes/cobranzas/preparar.ts`, `lib/agentes/cobranzas/preparar.test.ts`

**Interfaces:**
- Consumes: Tareas 2–4; `agentesVigentesEn` (`lib/mi-dia/ajustes.ts`); `planesDe`, `fechaDeBase`, `pesosDeBase` (`lib/pedidos/plan.ts`); `imputadoPorCuota` (`lib/pedidos/estado.ts`); `cuotasDeCargo`; `leerAjustesCobro`, `datosTransferenciaPublicos`; `leerConexion` (`lib/bandeja/conexion.ts`); `puedeResponderLibre` (`lib/bandeja/reglas.ts`); `waIdDe`; `nombreDeContacto`; `destinoDelAgente`, `mandarMensaje`, `registrarMensaje`, `destinoAgentes` (`lib/agentes/canal.ts`); `espacioDeLosAgentes`; `nombreDelEstudio`, `listaDeTextos` (de `saludos/preparar.ts`); `diaYMinuto`.
- Produces:

```ts
export const COBRANZAS_POR_CORRIDA = 10;
export type DepsCobranzas = { redactar?: RedactarCobranza; claude?: DepsClaude; telegram?: DepsTelegramApi; plantillasAprobadas?: boolean };
export function plantillasAprobadas(): boolean; // process.env.FOTOFFICE_COBRANZA_PLANTILLAS === "1"
export async function whatsappDelCliente(workspaceId: string, clientId: string | null, telefono: string | null): Promise<string | null>; // mover desde aviso-listo-servidor.ts a lib/bandeja/whatsapp-del-cliente.ts y reusar en los dos
export async function contextoDeCobranza(id: string): Promise<{ fila: FilaCobranza; datos: DatosMensajeCobranza; entrada: EntradaCobranza | null; waId: string | null; ventanaAbierta: boolean; transferencia: DatosTransferencia }>;
export async function mandarCobranza(fila: FilaCobranza, datos: DatosMensajeCobranza, destino: { token: string; chatId: string } | null, telegram?: DepsTelegramApi): Promise<void>;
export async function prepararCobranzas(workspaceId: string, ahora: Date, deps?: DepsCobranzas): Promise<{ preparados: number; fallidos: number; avisos: number }>;
```

  `prepararCobranzas`, en orden:
  1. Sale con ceros si `!agentesVigentesEn`, si la conexión no es `REAL`, o si `datosTransferenciaPublicos(ajustes)` es null.
  2. Pendientes con `creadaEn` de hace 7 días o más → `VENCIDA`, `resueltaEn = ahora`.
  3. Pedidos no cancelados con alguna cuota de `dueDate` entre hoy − 90 y ayer; leer planes, items (para `cuotasDeCargo`) y el historial de `FotofficeCobranza` de esos pedidos.
  4. Pendientes cuyo pedido ya no tiene reclamables → `PAGADA` si todas sus `cuotaIds` tienen saldo 0; si no, `VENCIDA`.
  5. `decidir` por pedido; ordenar las `PROPONER` por `vencimientoBase` ascendente y tomar `COBRANZAS_POR_CORRIDA`.
  6. Por cada `PROPONER`: si paso 1 o 2 y la ventana está cerrada (o no hay chat) y `!plantillasAprobadas` → saltear. Si la ventana está abierta, redactar con Claude (si falla, no se guarda nada, `fallidos++`). Si está cerrada, `texto` queda `""`. El paso 3 no redacta. Crear la fila con `venceEn = creadaEn + plazo del responsable` (`responsableDe`); con `P2002` → `continue`. Mandar a Telegram con `destinoDelAgente("COBRANZAS")`, sólo si el espacio es `espacioDeLosAgentes()`.
  7. Por cada `AVISAR_DANIEL`: mensaje a `destinoAgentes()` («⚠️ X sigue debiendo $Y del pedido N° Z después del llamado. Conviene que hables vos.»), y `avisoDaniel = ahora` aunque no haya Telegram.

- [ ] **Step 1: Pruebas** con `crearBaseEnMemoria` (copiar el arranque de `saludos/preparar.test.ts`), `AHORA = ar("2026-12-27T10:00:00")`:
  - con agentes apagados → `{ preparados: 0 }` y sin filas.
  - sin alias ni CBU → sin filas.
  - pedido con una cuota del 2026-12-26 de $150.000 sin pagos, con chat con `ultimoEntranteEn` hace 2 h → una fila paso 1, `estado: "PENDIENTE"`, `texto` = lo que devuelve el `redactar` falso, `montoArs` 150000; Telegram recibe un `sendMessage` con `co:a:<id>`.
  - el mismo pedido sin chat y `plantillasAprobadas: false` → sin filas; con `true` → fila con `texto: ""` y el redactor no se llamó.
  - dos corridas seguidas → una sola fila (Review Focus 4).
  - pendiente creada hace 7 días → queda `VENCIDA`.
  - pendiente cuya cuota se pagó (cobro imputado) → queda `PAGADA`.
  - cuota de cargo extra vencida → sin filas.
  - pedido `CANCELADO` → sin filas.
  - paso 3 `ENVIADA` resuelto el 2026-12-20 y la deuda sigue → `avisoDaniel` queda puesto y Telegram recibió el aviso; una segunda corrida no repite.
  - 12 pedidos candidatos → 10 filas, las de vencimiento más viejo.
- [ ] **Step 2:** Correr → FALLA.
- [ ] **Step 3:** Implementar; mover `whatsappDelCliente` a `lib/bandeja/whatsapp-del-cliente.ts` y hacer que `aviso-listo-servidor.ts` lo importe.
- [ ] **Step 4:** Correr esta prueba y `lib/proyectos` → PASA.
- [ ] **Step 5: Commit** `"Cobranzas: la corrida diaria arma las propuestas y avisa a Daniel"`.

### Task 6: Enviar y resolver

**Files:**
- Create: `lib/agentes/cobranzas/resolver.ts`, `lib/agentes/cobranzas/resolver.test.ts`

**Interfaces:**
- Consumes: Tareas 3–5; `enviarAvisoPorWhatsapp` (`lib/bandeja/aviso-sistema.ts`); `enviarPlantilla`; `cambiarBotones`, `tokenAgentes`; `TEXTO_YA_RESUELTA`.
- Produces:

```ts
export const MAX_CORRECCIONES_COBRANZA = 5;
export const TEXTOS_COBRANZA: {
  noExiste: "No encontré ese reclamo.";
  pagada: "Ya está paga, no se mandó nada.";
  enviado: "✅ Enviado por WhatsApp desde el número del estudio.";
  enviadoPlantilla: "✅ Enviado por WhatsApp con el texto aprobado por Meta.";
  llamado: "📞 Anotado: ya llamaste.";
  sinTelefono: "No tiene WhatsApp cargado: copiá el mensaje y mandalo por otro lado.";
  fallo: "WhatsApp no aceptó el mensaje. Quedó pendiente para reintentar.";
  sinPlantillas: "Pasaron más de 24 horas desde que el cliente escribió y las plantillas todavía no están aprobadas: queda pendiente.";
  descartado: "❌ Descartado: este paso no se manda.";
  faltaPedido: "Escribí qué querés cambiar.";
  noSeCorrige: "Este reclamo sale con el texto fijo de Meta: no se puede corregir. Aprobalo o descartalo.";
  tope: "Este reclamo ya se corrigió 5 veces (es el tope). Aprobalo o descartalo.";
  corregido: "✏️ Listo, ya está la versión nueva.";
  cambio: "El reclamo cambió mientras tanto: revisalo y aprobalo de nuevo.";
};
export type ResultadoResolverCobranza = { ok: boolean; texto: string; copiar?: string };
export type DepsResolverCobranza = DepsCobranzas & { chat?: { token: string; chatId: string }; destino?: () => Promise<{ token: string; chatId: string } | null>; ahora?: () => Date; enviarTexto?: typeof enviarAvisoPorWhatsapp; enviarPlantilla?: typeof enviarPlantilla };
export async function resolverCobranza(id: string, accion: "APROBAR" | "CORREGIR" | "DESCARTAR", d: { userId: number | null; pedido?: string }, deps?: DepsResolverCobranza): Promise<ResultadoResolverCobranza>;
```

  APROBAR (en este orden):
  1. Si no es `PENDIENTE` → `TEXTO_YA_RESUELTA`.
  2. Releer los saldos de `cuotaIds`; si suman 0 → `PAGADA`, `TEXTOS_COBRANZA.pagada`.
  3. Paso 3 → `ENVIADA`, `via: null`, `llamado`.
  4. Sin `waId` → `ENVIADA` y `copiar` = `textoParaEnviar` (con ventana) o el cuerpo de la plantilla armado como texto; respuesta `sinTelefono`.
  5. Con la ventana abierta y `texto` no vacío → `enviarAvisoPorWhatsapp(workspaceId, waId, textoParaEnviar(...), { autor: "Cobranzas" })`; `ENVIADO` → `ENVIADA`, `via: "TEXTO"`.
  6. Si la ventana está cerrada (o el aviso devolvió `VENTANA_CERRADA`) → con `!plantillasAprobadas` responde `sinPlantillas` sin cambiar nada. Si no, `enviarPlantilla(conexion, waId, plantillaDeCobranza(...))` y se guarda el mensaje en el chat como en `avisarPorWhatsapp` (`autorLabel: "Cobranzas"`, `tipo: "PLANTILLA"`); ok → `ENVIADA`, `via: "PLANTILLA"`.
  7. Si falla → queda `PENDIENTE` con `error` = código, y `fallo`.

  El cambio a `ENVIADA` se hace con `updateMany({ where: { id, estado: "PENDIENTE", correcciones } })`, **antes** de enviar: si el envío falla se vuelve a `PENDIENTE`. Así dos aprobaciones a la vez no mandan dos mensajes. Después de un envío que salió y con chat existente, la conversación queda tomada por quien aprobó, con el bot en pausa: agregar en `lib/bandeja/acciones.ts` `export async function tomarDesdeElSistema(workspaceId: string, chatId: string, userId: number, nombre: string): Promise<void>`, que hace lo mismo que `tomar` en el caso común (no venta) —`alTomar(aEstado(chat), userId, nombre)` aplicado con el mismo mecanismo interno (`transicion`)— sin pedir contexto de sesión; si la tomó otra persona, no hace nada. Además deja la nota del sistema «Reclamo de cuota enviado por <nombre>» con `escribirSistema`. El nombre sale de `nombreDe(workspaceId, userId)` (`lib/mi-dia/nombre.ts`). Prueba propia en `acciones.test.ts`: chat del bot → queda `HUMANO` asignado a ese userId, con la nota; chat de otra persona → sin cambios.

  CORREGIR: si es plantilla (`texto === ""` o la ventana está cerrada) → `noSeCorrige`; si `correcciones >= 5` → `tope`; si no, redacta con `anterior`, guarda con `correcciones + 1`, agrega el pedido a `correccionesPedidas` y manda la versión nueva (al `chat`, al `destino()` o al destino del agente), sacando los botones del mensaje anterior (como `saludos/resolver.ts`).

  DESCARTAR → `DESCARTADA`, `descartado`.

- [ ] **Step 1: Pruebas** (base en memoria, envíos falsos):
  - aprobar con la ventana abierta → `enviarTexto` se llamó una vez con un texto que termina en el bloque de transferencia; fila `ENVIADA`, `via: "TEXTO"`, `resueltaPor` = userId.
  - aprobar con la ventana cerrada y plantillas aprobadas → `enviarPlantilla` con `nombre: "recordatorio_cuota"`; mensaje `PLANTILLA` guardado en el chat; fila `ENVIADA`, `via: "PLANTILLA"`.
  - aprobar con la ventana cerrada y sin plantillas → `sinPlantillas`, fila `PENDIENTE`, sin envíos.
  - cuota pagada antes de aprobar → `pagada`, fila `PAGADA`, sin envíos (Review Focus 1).
  - sin teléfono ni chat → `ok: true`, `copiar` contiene `"Monto a transferir: $150.000"`, fila `ENVIADA` (Review Focus 2).
  - `enviarPlantilla` devuelve `{ ok: false, codigo: "132001" }` → fila `PENDIENTE`, `error: "132001"`, texto `fallo` (Review Focus 5).
  - dos `APROBAR` en paralelo (`Promise.all`) → un solo envío.
  - aprobar el paso 3 → `llamado`, sin envíos.
  - aprobar una ya `ENVIADA` → `TEXTO_YA_RESUELTA`.
  - corregir un reclamo de plantilla → `noSeCorrige`; corregir con 5 correcciones → `tope`; corregir normal → `correcciones: 1`, `texto` nuevo, Telegram recibió la versión nueva.
  - descartar → `DESCARTADA`.
- [ ] **Step 2:** Correr → FALLA.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** Correr → PASA.
- [ ] **Step 5: Commit** `"Cobranzas: aprobar manda el reclamo por la Bandeja, corregir y descartar"`.

### Task 7: Conectar con el cron, Telegram y «Mi día»

**Files:**
- Modify: `app/api/cron/mi-dia/route.ts` (+ `route.test.ts`)
- Modify: `lib/agentes/webhook-agentes.ts` (+ test)
- Modify: `lib/agentes/vencidas.ts` (+ test)
- Modify: `lib/mi-dia/vista.ts`, `lib/mi-dia/aprobaciones.ts` (+ test), `lib/mi-dia/resolver-aprobacion.ts` (+ test)
- Modify: `app/(shell)/mi-dia/acciones.ts`, `app/(shell)/mi-dia/MiDiaCliente.tsx`

**Interfaces:**
- Consumes: `prepararCobranzas`, `resolverCobranza`, `tecladoDeCobranza`, `TEXTOS_COBRANZA`.
- Produces: tipo de aprobación `"COBRANZA"` en `ItemAprobacion["tipo"]`; `ItemAprobacion` gana `copiar?: string`, que sólo usa este agente (y el resultado de `resolverAprobacion` también puede traerlo).

- [ ] **Step 1: Pruebas** (extender las existentes, con el mismo estilo que los casos de Saludos):
  - cron: llama a `prepararCobranzas` por espacio después de `prepararSaludos` y suma `reporte.cobranzas`; si tira error, sigue con el siguiente espacio.
  - webhook: `co:a:<id>` llama a `resolverCobranza(id, "APROBAR", …)`; `co:d:<id>` a `"DESCARTAR"`; responder a un mensaje registrado de `COBRANZAS` llama a `"CORREGIR"` con el texto.
  - vencidas: un item `COBRANZA` usa `tecladoDeCobranza(id, paso)`.
  - aprobaciones: una `FotofficeCobranza` `PENDIENTE` aparece con `agente: "COBRANZAS"`, `tipo: "COBRANZA"`, `titulo` «Reclamo de cuota a Ana Pérez (paso 1)» (paso 3: «Llamar a Ana Pérez por la cuota vencida»), `detalle` «Debe $150.000 · 12 días de atraso», `contenido` = texto a enviar o «Plantilla de Meta: …», y `venceEn` de la fila.
  - aprobaciones, paso 3: `contenido` lleva «Teléfono: …» (o «Sin teléfono cargado») y «Ya se le mandó: recordatorio el 20/12, segundo aviso el 27/12» (de los pasos `ENVIADA` de la misma base).
  - avisos: `export async function avisosDeCobranzas(workspaceId: string): Promise<string[]>` en `lib/agentes/cobranzas/preparar.ts` devuelve «Cargá los datos para transferir en Configuración → Presupuestos» si faltan alias y CBU, y «Esperando que Meta apruebe las plantillas de cobranza» si `!plantillasAprobadas()` y hay pedidos con reclamables sin propuesta; `[]` con los agentes apagados. Se muestran arriba de «Para aprobar» en «Mi día» sólo al responsable de COBRANZAS.
  - resolver-aprobacion: `COBRANZA` delega en `resolverCobranza`; `yaEstabaResuelta` reconoce las no pendientes; `copiar` pasa al resultado.
- [ ] **Step 2:** Correr las pruebas de esos archivos → FALLAN.
- [ ] **Step 3:** Implementar. En `MiDiaCliente.tsx`, para `tipo === "COBRANZA"`:
  - el botón principal dice «Aprobar y enviar» (paso 3: «Ya llamé»);
  - «Corregir» se oculta si el contenido empieza con «Plantilla de Meta»;
  - si el resultado trae `copiar`, se muestra en un `<textarea readOnly>` con un botón «Copiar».

  Agregar `"COBRANZA"` a `TIPOS_DE_APROBACION`.
- [ ] **Step 4:** Correr `lib/agentes lib/mi-dia app/api/cron/mi-dia` → PASA. Correr `pnpm --filter fotoffice exec tsc --noEmit -p .` (si muere por memoria, no confiar en el «éxito»: ver la memoria `feedback_typecheck_muere_por_memoria_y_devuelve_exito`).
- [ ] **Step 5: Commit** `"Cobranzas: el cron, los botones de Telegram y «Mi día»"`.

### Task 8: Puesta en marcha (NO ejecutar sin el OK de Daniel)

- [ ] Aplicar `20270410090000_fotoffice_cobranzas` en producción de FOTOFFICE (Neon `divine-hall-10689679`, rama `br-old-rain-adwthzng`) **antes** del deploy, y registrarla en `_prisma_migrations` con su checksum.
- [ ] Abrir el PR, esperar el CI en verde y fusionar.
- [ ] Presentar a Meta (WABA `288314434371834`) las plantillas `recordatorio_cuota` y `segundo_aviso_cuota`, categoría «Utilidad», `es_AR`, con el texto de la spec y las 6 variables. Cuando estén aprobadas, crear `FOTOFFICE_COBRANZA_PLANTILLAS=1` en Vercel (sólo el proyecto fotoffice, Production) y redesplegar.
- [ ] En Equipo → «Mi día» → «Agentes», poner a Cami como responsable de Cobranzas con 48 h.
- [ ] Ver la primera corrida real y la primera propuesta en Telegram y en «Mi día».
