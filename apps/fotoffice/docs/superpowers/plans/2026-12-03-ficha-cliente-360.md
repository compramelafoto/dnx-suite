# Ficha del cliente 360: plan de construcción

> **Para quien lo ejecute:** usar superpowers:subagent-driven-development (recomendado) o superpowers:executing-plans, tarea por tarea. Los pasos usan casillas (`- [ ]`).

**Objetivo:** que la ficha del cliente muestre arriba qué pasa ahora con cada trabajo, la deuda y qué falta; debajo, las galerías con sus enlaces, la posventa y una línea de tiempo con proyectos, galerías y testimonios.

**Arquitectura:**
- La lógica (semáforo, orden, frases de «Falta», resumen de galerías, fechas próximas) va en un módulo puro con pruebas.
- Un módulo `server-only` junta los datos de la base, con el `workspaceId` de la sesión y los permisos de cada bloque.
- Tres componentes nuevos se enchufan en la página que ya existe, `app/(shell)/clientes/[clientId]/page.tsx`.
- Tres proveedores nuevos se suman a la línea de tiempo.
- No hay migraciones.

**Tecnología:** Next.js (App Router, componentes de servidor), Prisma (`@repo/db`), Vitest, pnpm.

**Diseño:** `apps/fotoffice/docs/superpowers/specs/2026-12-03-ficha-cliente-360-design.md` (leerlo antes de empezar).

## Restricciones generales

- Todo texto de pantalla en español rioplatense («Debe», «Falta», «Listo para retirar»). Se dice «dinero», nunca «plata», en los textos nuevos.
- «Hoy» es la fecha de Buenos Aires: `new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).format(ahora)`.
- Sin tablas ni columnas nuevas. Sin escrituras nuevas, salvo el evento interno `ENLACE_COPIADO` que ya deja la galería.
- Nada le manda mensajes al cliente.
- Toda consulta lleva `workspaceId`.
- Permisos:
  - «Ahora» y «Después de la entrega»: `puede(acceso, "ver", PROJECTS_MODULE_KEY)` y `proyectosEncendidos`.
  - Deuda: `puede(acceso, "ver", ORDERS_MODULE_KEY)`.
  - «Último pago»: `puede(acceso, "verDinero", CASH_MODULE_KEY)`.
  - Galerías: `puede(acceso, "ver", GALLERY_MODULE_KEY)` (`lib/galerias/acceso.ts`).
  - Testimonios: la ficha ya pide «Ver» en Clientes; no se suma otro permiso.
- Valores fijos del diseño:
  - amarillo = vence en ≤ 2 días (`urgenciaDeEntrega` → `PRONTO`/`HOY`);
  - «Falta» muestra como mucho 4 frases y después «+N más»;
  - posventa mira los últimos 18 meses (548 días), con tope de 30;
  - próximas fechas: 60 días;
  - tope de 50 proyectos en «Ahora».
- Los módulos puros no importan Prisma ni `server-only`. Si un componente cliente usa un tipo, el tipo vive en el módulo puro. Agregar el módulo puro a la lista `puros` de `pantallas.test.ts`.
- El typecheck local se queda sin memoria: confiar en el CI `tipos-y-pruebas`. Las pruebas se corren con `pnpm --filter fotoffice exec vitest run <archivo>`.

## Riesgos a revisar (no los cubre ninguna otra prueba)

1. **Cliente sin nada.** Sin proyectos, sin deuda y sin galerías, la franja dice «Sin trabajos en curso · al día» en una línea, y los bloques plegables no se dibujan. → prueba en la Tarea 1 (`armarAhora` vacío).
2. **Proyecto con flujo sin etapas activas o con la etapa archivada.** No rompe: se muestra sin paso y con el semáforo ⚪. → prueba en la Tarea 1.
3. **Usuario sin permiso de Pedidos ni de Caja.** No aparece la línea de dinero, y «Falta» no incluye «pagar». → prueba en la Tarea 1 (`deuda: null`).
4. **Galería con mínimo y máximo nulos y cero fotos.** El resumen dice «eligió 0», sin «de 0». → prueba en la Tarea 1.
5. **Fecha de evento 29/02.** El aniversario cae el 28/02 en los años que no son bisiestos. → prueba en la Tarea 1.

---

### Tarea 1: Módulo puro de la ficha 360

**Archivos:**
- Crear: `apps/fotoffice/lib/clients/ficha-360-puro.ts`
- Crear: `apps/fotoffice/lib/clients/ficha-360-puro.test.ts`
- Modificar: `apps/fotoffice/lib/proyectos/grupos-puro.ts`: sacar a una función el cálculo que hoy está en línea en `grupo-tablero.ts:79-97`.
- Modificar: `apps/fotoffice/lib/proyectos/grupo-tablero.ts`: usar esa función.
- Modificar: `apps/fotoffice/lib/pantallas.test.ts` (o donde esté la lista `puros`): agregar el módulo nuevo.

**Interfaces que produce:**
```ts
// grupos-puro.ts
export function avanceDeRecorrido(
  grupo: Grupo,
  etapas: readonly { id: string; name: string; color: string; order: number; fase?: string | null; retiraEnLocal?: boolean }[],
  stageId: string | null,
  evento: string | null, hoy: string,
): { paso: number | null; pasos: number; fase: string; etapa: { id: string; nombre: string; retiraEnLocal: boolean } | null };

// ficha-360-puro.ts
export type Semaforo = "ROJO" | "AMARILLO" | "VERDE" | "BLANCO";
export type EsperaCliente = "RETIRAR" | "ENTREGAR" | null;
export type TrabajoAhora = {
  proyectoId: string; nombre: string; grupo: Grupo; fase: string; faseTitulo: string;
  etapaNombre: string | null; paso: number | null; pasos: number;
  entrega: string | null;      // aaaa-mm-dd: entregaPrometida ?? finalDueDate
  evento: string | null;       // aaaa-mm-dd
  etapaVence: string | null;   // aaaa-mm-dd (stageDueAt en hora AR)
  espera: EsperaCliente; semaforo: Semaforo; diasAtraso: number;
};
export type FaltaFrase = { texto: string; quien: "cliente" | "nosotros" };
export type GaleriaInvitado = { nombre: string; esTitular: boolean; primeraVisita: string | null; ultimaVisita: string | null;
  elegidas: number; total: number; min: number | null; max: number | null; entregada: boolean; cerrada: boolean };
export type GaleriaResumen = { id: string; nombre: string; proyectoNombre: string; publicada: boolean; ajena: string | null; // nombre del titular si el cliente es invitado de otro proyecto
  invitados: GaleriaInvitado[] };
export type DatosAhora = { trabajos: TrabajoAhora[]; suspendidos: number; paraRevisar: number;
  deuda: { aCobrar: number; vencido: number } | null; ultimoPago: string | null;
  galerias: GaleriaResumen[]; cuestionariosPendientes: string[] };
export function semaforoDe(t: { espera: EsperaCliente; entrega: string | null; etapaVence: string | null; fase: string; grupo: Grupo }, hoy: string): { semaforo: Semaforo; diasAtraso: number };
export function esperaDe(grupo: Grupo, fase: string, retiraEnLocal: boolean): EsperaCliente;
export function ordenarTrabajos(ts: TrabajoAhora[]): TrabajoAhora[];
export function frasesFalta(d: DatosAhora, pesos: (n: number) => string): { frases: FaltaFrase[]; mas: number };
export function resumenDeInvitado(i: GaleriaInvitado): string;   // «última visita 02/12 · eligió 42 de 80 · enviada»
export type FechaProxima = { fecha: string; texto: string };
export function fechasProximas(eventos: { nombre: string; fecha: string }[], cumpleanos: string | null, hoy: string, dias?: number): FechaProxima[];
export type EstadoTestimonio = { tipo: "DEJO"; estrellas: number | null } | { tipo: "INVITADO"; enviada: string } | { tipo: "SIN_PEDIR" };
export function textoTestimonio(e: EstadoTestimonio): string;
```

**Reglas que fija esta tarea:**
- `esperaDe`:
  - MOSTRADOR + fase `LISTO` o `retiraEnLocal` → `RETIRAR`;
  - EVENTOS con fase `ENTREGA`/`TERMINADO`, o DISENO con `ENTREGADO` → `ENTREGAR`;
  - el resto → `null`.
- `semaforoDe`:
  - con `espera` → `BLANCO`;
  - si `etapaVence < hoy` o `entrega < hoy` → `ROJO`, y `diasAtraso` son los días desde la fecha más vieja de las dos;
  - si alguna de las dos da `HOY`/`PRONTO` en `urgenciaDeEntrega` → `AMARILLO`;
  - con alguna fecha → `VERDE`;
  - sin fechas → `BLANCO`.
- `ordenarTrabajos`: ROJO, AMARILLO, VERDE, BLANCO. Dentro de cada color, por `entrega` ascendente (los null al final) y después por nombre.
- `frasesFalta`: en este orden, primero las del cliente y después las nuestras.
  - Del cliente:
    1. «elegir fotos de {galería}» por cada invitado publicado y ni entregado ni cerrado (si no es el titular: «{invitado} tiene que elegir fotos de {galería}»);
    2. «pagar {pesos(vencido)} vencido»;
    3. «retirar {proyecto}» por cada `RETIRAR`;
    4. «responder el cuestionario {nombre}».
  - Nuestras:
    5. «publicar la galería de {proyecto}» si la fase es `ELECCION` y el proyecto no tiene ninguna galería publicada;
    6. «entregar {proyecto}» por cada `ENTREGAR`;
    7. «{faseTitulo} de {proyecto}» por cada ROJO sin `espera`.
  - Se cortan las 4 primeras y `mas` es el resto.

- [ ] **Paso 1: escribir las pruebas que fallan** en `ficha-360-puro.test.ts`:
  - `esperaDe("MOSTRADOR","LISTO",false)` es `"RETIRAR"`; `esperaDe("MOSTRADOR","EN_PROCESO",true)` es `"RETIRAR"`; `esperaDe("EVENTOS","ENTREGA",false)` es `"ENTREGAR"`; `esperaDe("EVENTOS","EDICION",false)` es `null`.
  - Con `hoy="2026-12-03"`:
    - `entrega:"2026-11-28"` da `{semaforo:"ROJO", diasAtraso:5}`;
    - `entrega:"2026-12-05"` da `AMARILLO`;
    - `entrega:"2026-12-20"` da `VERDE`;
    - sin fechas da `BLANCO`;
    - `espera:"RETIRAR"` con `entrega` vencida da `BLANCO`.
  - `ordenarTrabajos` deja un ROJO primero aunque su entrega sea posterior a la de un VERDE.
  - `frasesFalta`:
    - con 3 invitados sin entregar, deuda vencida 15000 y un ROJO, devuelve 4 frases (todas `quien:"cliente"`) y `mas:1`;
    - la segunda frase es `"pagar $ 15.000 vencido"` con `pesosPedido`;
    - con `deuda:null` no hay frase de pago.
  - Cliente vacío (Riesgo 1): `frasesFalta` devuelve `{frases:[], mas:0}`, y `ordenarTrabajos([])` devuelve `[]`.
  - Riesgo 2: `avanceDeRecorrido` con `stageId` que no está entre las etapas devuelve `{paso:null, etapa:null}` sin tirar error.
  - Riesgo 4: `resumenDeInvitado({elegidas:0,total:0,min:null,max:null,...})` contiene `"eligió 0"` y no contiene `"de 0"`.
  - `resumenDeInvitado` con `entregada:true` termina en `"enviada"`; con `ultimaVisita:null` dice `"todavía no entró"`.
  - `fechasProximas`:
    - `[{nombre:"boda", fecha:"2025-01-15"}]` con `hoy="2026-12-03"` da `[{fecha:"2027-01-15", texto:"2 años de su boda el 15/01"}]`;
    - con una fecha a 61 días, nada;
    - el cumpleaños `"1990-12-10"` da `"Cumpleaños el 10/12"`;
    - Riesgo 5: el evento `"2024-02-29"` con `hoy="2027-02-01"` cae en `"2027-02-28"`.
  - `textoTestimonio`: `{tipo:"DEJO",estrellas:5}` da `"Dejó testimonio ★★★★★"`; `{tipo:"INVITADO",enviada:"2026-11-20"}` da `"Invitación enviada el 20/11, sin respuesta"`; `SIN_PEDIR` da `"Sin pedir"`.
- [ ] **Paso 2: correrlas y confirmar que fallan:** `pnpm --filter fotoffice exec vitest run lib/clients/ficha-360-puro.test.ts` termina con FAIL (el módulo no existe).
- [ ] **Paso 3: implementar** `avanceDeRecorrido` (que `grupo-tablero.ts` pase a usarlo, sin cambiar su resultado) y el módulo `ficha-360-puro.ts`.
- [ ] **Paso 4: correr las pruebas** `lib/clients/ficha-360-puro.test.ts lib/proyectos/grupos-puro.test.ts lib/pantallas.test.ts`. Esperado: PASS.
- [ ] **Paso 5: commit** «Ficha 360: reglas del semáforo, lo que falta y la posventa».

### Tarea 2: Lectura de datos (servidor)

**Archivos:**
- Crear: `apps/fotoffice/lib/clients/ficha-360.ts` (`import "server-only"`)

**Interfaces:**
- Usa: todo lo de la Tarea 1; `CtxProyectos` (`lib/proyectos/acceso`); `nombreDeContacto`.
- Produce:
```ts
export async function cargarAhora(ctx: CtxProyectos, clientId: string, ahora: Date, hoy: string): Promise<Pick<DatosAhora, "trabajos" | "suspendidos" | "paraRevisar">>;
export async function cargarUltimoPago(workspaceId: string, clientId: string): Promise<string | null>; // aaaa-mm-dd del último ingreso de Caja del cliente
export async function cargarGalerias(workspaceId: string, clientId: string): Promise<GaleriaResumen[]>;
export type EnlaceTrabajo = { proyectoNombre: string; tipo: "CARPETA" | "GALERIA" | "DRIVE" | "YOUTUBE"; etiqueta: string; galeriaClienteId?: string; url?: string };
export async function cargarEnlaces(workspaceId: string, clientId: string, ahora: Date): Promise<EnlaceTrabajo[]>;
export type EntregadoPosventa = { proyectoId: string; nombre: string; grupo: Grupo; entregado: string; testimonio: EstadoTestimonio };
export async function cargarPosventa(workspaceId: string, clientId: string, ahora: Date, hoy: string): Promise<{ entregados: EntregadoPosventa[]; fechas: FechaProxima[]; ultimoEntregado: string | null }>;
```

**Qué lee cada función:**
- `cargarAhora`:
  - proyectos del cliente (`clientId`, `workspaceId`) con recorrido abierto (`closedAt: null`, `stageId` no nulo), tope de 50;
  - los que tienen `suspendedAt` o `revisarDesde` sólo se cuentan;
  - el grupo sale de `circuit.grupo`;
  - las etapas, con `archivedAt: null` y ordenadas por `order`;
  - `etapaVence` es `stageDueAt` pasado a fecha AR.
- `cargarUltimoPago`: el movimiento de Caja más nuevo de entrada con `clientId`. Usar el mismo modelo y el mismo criterio de «ingreso» que `listMovements` (`lib/cash/repository`).
- `cargarGalerias`:
  - las galerías (sin `archivedAt`) de los proyectos del cliente, con todos sus invitados sin `revokedAt`;
  - más los `FotofficeGaleriaCliente` con `clientId` del cliente cuya galería es de un proyecto de otro cliente; en esas sólo va ese invitado y `ajena` lleva el nombre del titular;
  - `elegidas` = `_count` de `selecciones`; `total` = fotos de la galería;
  - `esTitular` = `invitado.clientId === clientId`.
- `cargarEnlaces`:
  - carpeta del cliente si `carpetaClienteEmitida` y (`carpetaVence` es null o mayor que `ahora`); la URL la arma la misma función que hoy usa la ficha del proyecto para ese enlace;
  - una entrada `GALERIA` por invitado titular de galerías publicadas (sin URL: se pide al copiar);
  - **Drive y YouTube:** buscar si hay un lugar fijo (adjunto de tipo enlace o campo de «Más datos»). Si no hay, no devolver nada de esos tipos y anotarlo en la descripción del PR.
- `cargarPosventa`:
  - recorridos de proyectos del cliente con `outcome: "TERMINADO"` y `closedAt >= ahora − 548 días`, tope de 30;
  - el testimonio se busca por `FotofficeTestimonio` / `FotofficeTestimonioInvitacion` con `clientId` y `proyectoId`; primero el que lo dejó, después la invitación más nueva;
  - las fechas salen de `eventDate` de los proyectos EVENTOS del cliente y de `FotofficeContactoPerfil.birthday`;
  - `ultimoEntregado` = el `closedAt` más nuevo.

- [ ] **Paso 1: implementar las cinco funciones.** Todas las consultas de un bloque van en paralelo con `Promise.all`.
- [ ] **Paso 2: probar contra la base de producción en modo lectura**, con un script en el scratchpad (no en el repo) que llame a las funciones con el workspace DNX `cmv5z6qxwwmmhf0q5gp8qja1j` y el cliente con más proyectos. Se encuentra con:
  ```sql
  SELECT "clientId", count(*) FROM "FotofficeProyecto" WHERE "workspaceId"='cmv5z6qxwwmmhf0q5gp8qja1j' GROUP BY 1 ORDER BY 2 DESC LIMIT 1;
  ```
  Esperado: datos coherentes con la ficha del proyecto y del tablero, y cada función por debajo de los 300 ms.
- [ ] **Paso 3: commit** «Ficha 360: lectura de trabajos, galerías, enlaces y posventa».

### Tarea 3: Pantalla

**Archivos:**
- Crear: `apps/fotoffice/components/clientes/franja-ahora.tsx` (servidor)
- Crear: `apps/fotoffice/components/clientes/galerias-y-enlaces.tsx` (servidor) + `copiar-enlace.tsx` (cliente)
- Crear: `apps/fotoffice/components/clientes/despues-de-la-entrega.tsx` (servidor)
- Modificar: `apps/fotoffice/app/(shell)/clientes/[clientId]/page.tsx`

**Interfaces:**
- Usa: las Tareas 1 y 2; `Desplegable` (`components/ficha/desplegable`); `PedirTestimonioFicha` (`components/website/testimonios/pedir-testimonio-ficha`, con `clientId` y `proyectoId`); `hrefFichaCliente` para `?ver=proyecto:<id>`; `infoDeFase`, `GRUPO_INFO`.
- `FranjaAhora({ datos, pesos, clientId })`:
  - frases de «Falta» con la marca «(cliente)» o «(nosotros)»;
  - un renglón por trabajo con punto de color, nombre, `GRUPO_INFO[grupo].corto`, fase, «paso N de M», «entrega dd/mm» o «Evento dd/mm» y [Abrir];
  - la línea de dinero;
  - la línea gris «Además: N suspendidos · N para revisar»;
  - el caso vacío en una sola línea: «Sin trabajos en curso · al día».
- `GaleriasYEnlaces`: `Desplegable` cerrado. En el título, la cantidad y el resumen del primer invitado. Un renglón por galería y por invitado, con `resumenDeInvitado`. Debajo, los enlaces, cada uno con `CopiarEnlace`.
- `CopiarEnlace`:
  - para `GALERIA` llama a la server action que ya usa la pantalla de la galería para copiar el enlace del invitado (la que envuelve `enlaceDeCliente`, `lib/galerias/clientes.ts:205`);
  - para la carpeta copia la URL que viene armada;
  - usa `navigator.clipboard.writeText` y muestra «Copiado».
- `DespuesDeLaEntrega`: `Desplegable` cerrado. La línea «Último trabajo entregado hace N meses». Un renglón por entregado, con `textoTestimonio` y `PedirTestimonioFicha` cuando dice «Sin pedir». Al final, las fechas próximas.

**Orden en la página:**
- En la prop `resumen` de `<Ficha>`: primero `FranjaAhora`, después `ResumenDesplegable` (envolver los dos en un fragmento).
- En la prop `principal`: `GaleriasYEnlaces`, `DespuesDeLaEntrega` y el `Consumo` de hoy. Cada bloque se dibuja sólo con su permiso y si tiene algo.
- La deuda reusa `pedidos` (ya cargados en la página): suma `aCobrar` y `vencido` de los no cancelados.
- Los cuestionarios pendientes salen de `cuestionarios` (ya cargados): los envíos con `estado !== "RESPONDIDO"`.

- [ ] **Paso 1: crear los componentes y conectarlos en la página.**
- [ ] **Paso 2: correr `pnpm --filter fotoffice exec vitest run lib/pantallas.test.ts`.** Esperado: PASS. Ningún componente cliente importa un módulo `server-only`.
- [ ] **Paso 3: commit** «Ficha 360: franja Ahora, galerías y enlaces, después de la entrega».

### Tarea 4: Línea de tiempo con proyectos, galerías y testimonios

**Archivos:**
- Modificar: `apps/fotoffice/lib/ficha/linea-de-tiempo.ts`: sumar `"proyectos" | "galerias" | "testimonios"` a `TIPOS_EVENTO`.
- Crear: `apps/fotoffice/lib/ficha/proveedores/proyectos.ts`, `galerias.ts`, `testimonios.ts`.
- Modificar: `apps/fotoffice/lib/ficha/proveedores/index.ts`: registrarlos. Agregar a `MODULO_DE_PROVEEDOR` el de proyectos → `PROJECTS_MODULE_KEY` y el de galerías → `GALLERY_MODULE_KEY`.
- Modificar: el componente del filtro de la línea (`components/ficha/linea-de-tiempo.tsx`): etiquetas «Proyectos», «Galerías» y «Testimonios».
- Test: `apps/fotoffice/lib/ficha/proveedores/proveedores.test.ts` (seguir el patrón que ya tiene).

**Reglas:**
- Cada proveedor usa `whereCorte` con su prefijo (`proyecto-paso:`, `galeria-evento:`, `testimonio:`) y devuelve `id` = `<prefijo><id>`.
- **Proyectos:** `FotofficeJourneyStep` de recorridos `subjectType:"PROYECTO"` cuyos `subjectId` son proyectos del cliente. Títulos:
  - «{proyecto}: pasó de {desde} a {hasta}»;
  - «{proyecto}: se cerró como entregado» / «se canceló»;
  - si `fromStageId === toStageId` y hay nota, el texto de la nota.
  - `actor` = `actorLabel`; `enlace` = `?ver=proyecto:<id>`.
- **Galerías:** `FotofficeGaleriaEvento` de las galerías de la Tarea 2, sólo con `type` en `PUBLICADA, ENTRO, SELECCION_ENVIADA, SELECCION_FINALIZADA, SELECCION_REACTIVADA, ALBUM_REACTIVADO, RONDA_ABIERTA, COMPRA_PAGADA`. Títulos en español, uno por tipo, por ejemplo «{invitado} entró a la galería {galería}».
- **Testimonios:** la invitación enviada («Se le pidió un testimonio», con el canal) y el testimonio recibido («Dejó un testimonio», con las estrellas).
- Las pruebas usan el mismo armado de dobles que `proveedores.test.ts`.

- [ ] **Paso 1: escribir las pruebas que fallan:**
  - `proveedoresParaWorkspace` deja afuera el proveedor de proyectos con el módulo de proyectos apagado;
  - `armarLinea` con `filtro:"galerias"` sólo consulta el proveedor de galerías;
  - el título de un paso con `fromStageId` distinto de `toStageId` es `"XV Sofía: pasó de Captura a Edición"`.
- [ ] **Paso 2: correrlas y confirmar que fallan:** `pnpm --filter fotoffice exec vitest run lib/ficha/proveedores/proveedores.test.ts` termina con FAIL.
- [ ] **Paso 3: implementar los tres proveedores y registrarlos.**
- [ ] **Paso 4: correr `lib/ficha`.** Esperado: PASS.
- [ ] **Paso 5: commit** «Ficha 360: proyectos, galerías y testimonios en la línea de tiempo».

### Tarea 5: Publicar y verificar

- [ ] **Paso 1: abrir el PR contra `main`** (título y descripción en español), esperar el CI `tipos-y-pruebas` en verde y fusionar.
- [ ] **Paso 2: esperar a que termine el despliegue de fotoffice.com** y abrir la ficha del cliente de la Tarea 2 en el navegador:
  - la franja coincide con el tablero de su grupo (fase, paso y semáforo);
  - la deuda coincide con el cuadro «Por cobrar»;
  - los bloques abren;
  - «Copiar» copia;
  - el filtro «Proyectos» de la línea muestra pasos.
- [ ] **Paso 3: medir.** El tiempo de respuesta del documento de la ficha antes y después, con el mismo cliente; tiene que estar debajo de 1,5 s. Revisar también una ficha de un cliente sin nada (Riesgo 1).
- [ ] **Paso 4: actualizar la memoria** `project_fotoffice_proyectos_por_grupos.md`: etapa 2 hecha y su PR.
