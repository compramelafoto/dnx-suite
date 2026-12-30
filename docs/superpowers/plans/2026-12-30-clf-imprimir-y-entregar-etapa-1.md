# «Imprimir y entregar», etapa 1 (mirar): plan de trabajo

> **Para quien lo ejecute:** SUB-SKILL OBLIGATORIA: superpowers:subagent-driven-development o superpowers:executing-plans, tarea por tarea. Los pasos usan casillas (`- [ ]`).

**Objetivo:** una pantalla nueva, visible sólo en la cuenta de Daniel, que junta en cuatro pasos todos los pedidos con copias (eventos y colegios), con filtros y contadores, y sin ningún botón que cambie datos.

**Arquitectura:** la pantalla pide lo que ya entregan las APIs de «Impresiones» y «Pedidos escolares», y una función pura (`juntarFilas`) lo convierte en una sola lista. No se toca ninguna función que escriba. En las APIs actuales sólo se agregan datos y un modo «completo» que las pantallas viejas no piden.

**Tecnología:** Next.js, React, Prisma, `node:test` con `tsx`. Sin dependencias ni migraciones.

**Diseño:** [2026-12-30-clf-pantalla-unica-de-impresion-design.md](../specs/2026-12-30-clf-pantalla-unica-de-impresion-design.md) y su [boceto](../specs/2026-12-30-clf-pantalla-unica-de-impresion-boceto.html).

## Reglas para todas las tareas

- Todo en `apps/compramelafoto`. Rama nueva desde `origin/main`: `feat/clf-imprimir-y-entregar-1`. Releer las APIs antes de empezar: el 30/12 salieron cambios en estas pantallas (PR 1499 y 1501) y el PR 1503 está abierto.
- Textos en español rioplatense, sin jerga. Nombre exacto: **«Imprimir y entregar»**. Pasos: «Para imprimir», «En el laboratorio», «Listos para entregar», «Entregados».
- Esta etapa no hace ningún `POST`, `PATCH`, `PUT` ni `DELETE`.
- «Impresiones» y «Pedidos escolares» tienen que verse y comportarse igual que hoy.
- Controles de 44 px como mínimo; nada se corre de costado a 360 px de ancho.
- Sin nombres, teléfonos ni correos reales en código, pruebas o PR.
- Commits terminan con `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`.

## Qué puede salir mal y nadie pidió probar

1. **El mismo pedido llega por las dos fuentes:** se muestra una sola vez, la escolar, y se avisa. (Tarea 1)
2. **Una de las dos fuentes falla:** se dice cuál y no se muestran contadores a medias. (Tarea 5)
3. **Álbum escolar sin escuela vinculada, o pedido sin álbum:** se puede encontrar igual. (Tareas 1 y 2)
4. **Se llega al tope de lectura:** se avisa; nunca se corta en silencio. (Tareas 3 y 5)
5. **Filtro guardado que ya no existe** (se borró el álbum): vuelve a «Todos», no queda una lista vacía. (Tarea 2)

## Archivos

| Archivo | Para qué |
|---|---|
| `lib/imprimir-y-entregar/filas.ts` | Tipos y `juntarFilas`: de las dos fuentes a una lista |
| `lib/imprimir-y-entregar/filtros.ts` | Opciones y aplicación de filtros, contadores, viejos |
| `lib/imprimir-y-entregar/acceso.ts` | Quién ve la pantalla |
| `lib/imprimir-y-entregar/*.test.ts` | Pruebas |
| `app/api/fotografo/imprimir-y-entregar/acceso/route.ts` | Le dice al menú si se muestra |
| `app/fotografo/imprimir-y-entregar/page.tsx` | Página: sesión, permiso y marco |
| `components/fotografo/imprimir-y-entregar/PanelImprimirYEntregar.tsx` | Carga, filtros, pasos |
| `components/fotografo/imprimir-y-entregar/ListaDeFilas.tsx` | Tarjeta o fila de cada pedido, y lotes |
| `components/fotografo/imprimir-y-entregar/Comparacion.tsx` | Números nuevos contra los actuales |
| Se modifican | `lib/print-batches/{panel,servicio,panel-del-fotografo}.ts`, `app/api/fotografo/{impresiones,school-orders}/route.ts`, `config/navigation.ts`, `components/panels/PhotographerSidebar.tsx`, `package.json`, `.github/workflows/chequeos.yml` |

---

### Tarea 1: juntar las dos fuentes

**Archivos:** crear `lib/imprimir-y-entregar/filas.ts` y `filas.test.ts`; agregar el script `test:imprimir-y-entregar` en `package.json` y su paso en `chequeos.yml`, al lado de `test:lotes-impresion`.

**Usa:** `pasoDeLaEntrada`, `faseDelLote`, `textoDeLaFase`, `textoDeCopiasDelPanel`, `DatosDelPanel` (`lib/print-batches/panel.ts`); `pasoDeEscolar` (`lib/entrega-qr/pasos.ts`); `textoCurso`, `UbicacionEnEmbudo` (`lib/schools/embudo-pedidos-escolares.ts`).

**Entrega:**

```ts
export type PasoUnico = "PARA_IMPRIMIR" | "EN_LABORATORIO" | "LISTOS" | "ENTREGADOS";
export type Previo = "POR_ELEGIR" | "PARA_REVISAR" | "ESPERANDO_CAMBIOS";
export type Lugar = { clave: string; nombre: string; tipo: "COLEGIO" | "EVENTO" };
export type FilaUnica = {
  clave: string;                    // "comun-<pedido>" o "<kind>-<id>"
  origen: "COMUN" | "ESCOLAR";
  pedidoId: number | null;          // Order.id que se imprime (en escolares, redemptionOrderId)
  nombre: string;
  lugar: Lugar;                     // "escuela-<id>", o "album-<id>" si no tiene escuela
  album: { id: number | null; titulo: string };
  curso: string | null;
  detalle: string;                  // "2 copias 15x21", "Librito", "Copias"
  paso: PasoUnico | null;           // null si está en un paso previo
  previo: Previo | null;
  avisado: boolean;                 // sólo tiene sentido en LISTOS
  lote: { nombre: string; laboratorio: string | null; fase: string; armadoSinMandar: boolean } | null;
  motivo: string | null;            // por qué no se puede imprimir
  aparte: boolean;                  // «Se manda aparte»
  esPrueba: boolean;
  desde: string;                    // fecha ISO para los 60 días
  buscable: string[];
};
export function juntarFilas(f: { comunes: DatosDelPanel; escolares: PedidoEscolar[]; lotesEscolares: LoteEscolar[] }):
  { filas: FilaUnica[]; repetidos: number[] };
```

`PedidoEscolar` y `LoteEscolar` declaran sólo los campos que se leen de `GET /api/fotografo/school-orders` y `GET /api/fotografo/escolar/lotes`.

- [ ] **Paso 1: escribir las pruebas**, una por línea, con datos inventados:

| Entrada | Resultado |
|---|---|
| Común sin lote | `PARA_IMPRIMIR` |
| Común en lote `ARMADO` | `PARA_IMPRIMIR`, `lote.armadoSinMandar === true` |
| Común en lote `ENVIADO` con espejo `CREATED` | `EN_LABORATORIO` |
| Común con espejo `READY_TO_PICKUP` en lote abierto | `LISTOS`, `avisado === true` |
| El mismo, en un lote `porFuera` | `LISTOS`, `avisado === false` |
| Común ya entregado en lote abierto (`pasoDeLaEntrada` da `null`) | `ENTREGADOS` |
| Común con `motivo` | `PARA_IMPRIMIR` con su `motivo` |
| Escolar `POR_CANJEAR` / `REVISAR_DISENO` / `CAMBIOS_PEDIDOS` | `paso null`, `previo` `POR_ELEGIR` / `PARA_REVISAR` / `ESPERANDO_CAMBIOS` |
| Escolar `EN_IMPRENTA` | `EN_LABORATORIO` con el lote de su diseño o de sus copias |
| Escolar `PARA_ENTREGAR` / `LISTO_PARA_RETIRAR` | `LISTOS`, `avisado` `false` / `true` |
| Escolar `PAGO_PENDIENTE` o `CANCELADO` | no aparece |
| `TIENDA_ESCOLAR` en `PARA_IMPRIMIR`, sin diseños ni copias | `aparte === true` |
| Lote escolar sin `envio` | fase «Mandado antes, por fuera del sistema» |
| Mismo `Order.id` en las dos fuentes | una fila, la `ESCOLAR`; `repetidos` trae ese número |
| Álbum sin escuela ni evento | `lugar` = `{ clave: "album-<id>", nombre: título, tipo: "EVENTO" }` |
| Escolar sin escuela vinculada | `lugar.clave` = `"album-<id>"`, `tipo: "COLEGIO"` |

`desde`: en comunes `pagadoAt` (o `createdAt` del lote); en escolares, el `approvedAt` más nuevo de sus diseños y, si no hay, `createdAt`.

- [ ] **Paso 2:** correr `pnpm --filter compramelafoto test:imprimir-y-entregar`. Esperado: falla porque no existe `juntarFilas`.
- [ ] **Paso 3:** escribir `juntarFilas`, sin Prisma, red ni `server-only`.
- [ ] **Paso 4:** correr de nuevo. Esperado: todas pasan.
- [ ] **Paso 5:** commit «ComprameLaFoto: una sola lista de pedidos para imprimir».

### Tarea 2: filtros y contadores

**Archivos:** crear `lib/imprimir-y-entregar/filtros.ts` y `filtros.test.ts`.

**Usa:** `FilaUnica` (tarea 1); `indiceDeBusqueda`, `coincideConLaBusqueda` (`lib/busqueda/buscar-en-todo.ts`); `pasaElFiltroDeCursos`, `ordenarCursos` (`lib/schools/filtro-de-cursos.ts`).

**Entrega:**

```ts
export const DIAS_VIEJO = 60;
export type Filtros = { lugar: string | null; albumId: number | null; cursos: string[]; busqueda: string; verViejos: boolean; verPruebas: boolean };
export function opciones(filas: FilaUnica[], lugar: string | null):
  { colegios: Lugar[]; eventos: Lugar[]; albumes: Array<{ id: number; titulo: string }>; cursos: string[] };
export function filtrosValidos(f: Filtros, filas: FilaUnica[]): Filtros;
export function filtrar(filas: FilaUnica[], f: Filtros, ahora: Date): { visibles: FilaUnica[]; viejosOcultos: number; pruebasOcultas: number };
export function contar(visibles: FilaUnica[]): { pasos: Record<PasoUnico, number>; previos: Record<Previo, number> };
```

- [ ] **Paso 1: escribir las pruebas.**
  - Elegir un colegio trae sus packs y las copias sueltas de sus álbumes.
  - Un curso elegido deja afuera las filas sin curso; sin curso elegido, entran.
  - Buscar encuentra por nombre, número de pedido, correo y nombre de lote, sin importar tildes ni mayúsculas.
  - 61 días en `PARA_IMPRIMIR` y sin lote: oculto y sumado a `viejosOcultos`; con `verViejos`, visible. 59 días: visible. En cualquier otro paso, o con lote, la antigüedad no cuenta.
  - Una búsqueda escrita también encuentra pedidos viejos.
  - Las pruebas quedan ocultas y contadas en `pruebasOcultas`; con `verPruebas`, visibles.
  - `contar` no suma en `PARA_IMPRIMIR` las filas con `motivo` ni las `aparte`.
  - `filtrosValidos` cambia a `null` un lugar o álbum que ya no está, y saca los cursos que no existen.
  - `opciones` ordena por nombre en español y no repite lugares.
- [ ] **Paso 2:** correr y ver que fallan.
- [ ] **Paso 3:** escribir las cuatro funciones.
- [ ] **Paso 4:** correr. Esperado: pasan.
- [ ] **Paso 5:** commit «ComprameLaFoto: filtros y contadores de la pantalla única».

### Tarea 3: completar lo que entregan las APIs

**Archivos:** modificar `lib/print-batches/panel.ts` (tipos), `servicio.ts` (`cargarCandidatos`, `listarParaImprimir`), `panel-del-fotografo.ts` (`datosDelPanel`), `app/api/fotografo/impresiones/route.ts` y `app/api/fotografo/school-orders/route.ts`.

**Entrega:**

```ts
// panel.ts: opcionales, así las pantallas y pruebas actuales no cambian
export type AlbumDelPedido = { id: number; escuela: { id: number; nombre: string } | null };
// PedidoDelPanel y EntradaDelPanel suman: albumInfo?: AlbumDelPedido | null
// DatosDelPanel suma: recortado?: boolean
export const MAX_COMPLETO = 1000;
export const DIAS_DE_ENTREGADOS_COMPLETO = 365;
listarParaImprimir(photographerId: number, opciones?: { completo?: boolean })
datosDelPanel(photographerId: number, ahora?: Date, opciones?: { completo?: boolean })
```

- `GET /api/fotografo/impresiones?completo=1`: sin la ventana de 60 días y con tope `MAX_COMPLETO`; lotes cerrados de los últimos 365 días. `recortado` es `true` si la consulta llegó al tope. Sin el parámetro, mismas ventanas y topes que hoy.
- `GET /api/fotografo/school-orders`: cada diseño suma `approvedAt`. Si la tienda llegó a 200 o los packs a 1000, responde además el encabezado `X-Recortado: 1`. El cuerpo sigue siendo la misma lista.
- `ids` en `cargarCandidatos` (armar y enviar lotes) no cambia.

- [ ] **Paso 1:** agregar en `panel.test.ts` una prueba de que `conteoDelPanel` da lo mismo con y sin `albumInfo` y `recortado`.
- [ ] **Paso 2:** hacer los cambios.
- [ ] **Paso 3:** correr `test:lotes-impresion`, `test:embudo-escolar` y `test:produccion-escolar`. Esperado: todas pasan.
- [ ] **Paso 4:** medir en la cuenta con más pedidos, sólo lectura, cuánto tarda el modo completo. Si pasa de 5 segundos, bajar `MAX_COMPLETO` antes de seguir: `cargarCandidatos` lee los diseños pedido por pedido.
- [ ] **Paso 5:** commit «ComprameLaFoto: datos de escuela y modo completo para la pantalla única».

### Tarea 4: quién la ve

**Archivos:** crear `lib/imprimir-y-entregar/acceso.ts` y la ruta `acceso/route.ts`; modificar `config/navigation.ts` y `PhotographerSidebar.tsx`.

**Usa:** `parseCampaignAccess` y `campaignAccessAllows` (`lib/email-marketing/campaign-access-rules.ts`); como modelo, `campaign-access.ts` y `api/fotografo/campanias/acceso/route.ts`.

**Entrega:** `ACCESO_KEY = "clf_imprimir_y_entregar_access"`; `puedeVerImprimirYEntregar(userId: number): Promise<boolean>`; `GET /api/fotografo/imprimir-y-entregar/acceso` → `{ enabled: boolean }`.

- [ ] **Paso 1: escribir las pruebas** (`acceso.test.ts`, con la lectura del ajuste inyectada): sin ajuste, nadie; con `{"mode":"pilot","userIds":[7]}`, sólo el 7; con el ajuste apagado (`isActive: false`), nadie; con texto roto, nadie.
- [ ] **Paso 2:** correr y ver que fallan.
- [ ] **Paso 3:** escribir la función y la ruta. Si algo falla, la ruta responde `{ enabled: false }`.
- [ ] **Paso 4:** en el menú, «Imprimir y entregar» → `/fotografo/imprimir-y-entregar`, arriba de «Impresiones», sólo con `enabled`. «Impresiones» y «Escolar» quedan donde están.
- [ ] **Paso 5:** correr las pruebas. Esperado: pasan. Commit «ComprameLaFoto: acceso de prueba a Imprimir y entregar».

### Tarea 5: la pantalla

**Archivos:** crear `page.tsx`, `PanelImprimirYEntregar.tsx` y `ListaDeFilas.tsx`.

**Usa:** todo lo anterior; `BarraDePasos`; `FiltroDeCursos`; `useEstadoGuardado` y `useRefrescoAutomatico` (`hooks/usePanelVivo.ts`); el marco y la sesión de `app/fotografo/impresiones/page.tsx`.

- [ ] **Paso 1: página.** Sin sesión, va al ingreso. Sin permiso, muestra «Esta pantalla todavía está en prueba» y un enlace a `/fotografo/impresiones`.
- [ ] **Paso 2: carga.** Pide en paralelo `impresiones?completo=1`, `school-orders` y `escolar/lotes`. Si una falla: «No pudimos cargar los pedidos de colegio» (o «de eventos») con «Probar de nuevo», sin contadores. Si ya había datos, un refresco fallido los deja y avisa.
- [ ] **Paso 3: filtros.** Buscar; «Colegio o evento» con dos grupos; «Curso» y «Álbum» sólo con un colegio elegido. Se guardan con claves `imprimir-y-entregar:<filtro>` y pasan por `filtrosValidos`.
- [ ] **Paso 4: pasos.** Franja «Antes de imprimir» sólo si algún previo es mayor que cero, con enlaces a `/fotografo/escuelas/pedidos?paso=…`. Debajo, `BarraDePasos`; con menos de 760 px, dos filas de dos botones.
- [ ] **Paso 5: listas.** Tabla en pantalla ancha, tarjetas en celular.
  - Paso 1: los lotes armados arriba («Armado, sin mandar»); `motivo` en gris; `aparte` con «Se manda aparte».
  - Paso 2: una tarjeta por lote. Con filtro: «3 de 12 pedidos son de este colegio», contando el lote entero.
  - Paso 3: «Falta avisarles» y «Ya avisados».
  - Se muestran de a 50 con «Ver más».
- [ ] **Paso 6: avisos**, con estos textos:
  - «Estás probando la pantalla nueva: por ahora es sólo para mirar. Para mandar o entregar usá «Impresiones» o «Pedidos escolares».» Cada nombre es un enlace.
  - «Hay N pedidos de más de 60 días» con «Ver».
  - «Hay N pedidos de prueba» con «Ver».
  - Si hubo recorte: «Tenés más pedidos de los que podemos mostrar acá. Elegí los más viejos desde las pantallas actuales.»
- [ ] **Paso 7: probar** en el navegador, con una base que no sea la de producción: sólo eventos, sólo colegios, las dos cosas y sin pedidos; a 1280 y 360 px. Confirmar en la red que todos los pedidos son `GET`.
- [ ] **Paso 8:** commit «ComprameLaFoto: pantalla Imprimir y entregar, sólo para mirar».

### Tarea 6: comparar con las pantallas actuales

**Archivos:** crear `lib/imprimir-y-entregar/comparar.ts`, `comparar.test.ts` y `Comparacion.tsx`.

**Usa:** `conteoDelPanel` y `contarPorPaso`, que son los contadores que hoy usan las dos pantallas.

**Entrega:**

```ts
export type LineaComparada = { paso: PasoUnico; hoy: number; nueva: number; explicadas: Array<{ motivo: string; cantidad: number }>; sinExplicar: number };
export function comparar(f: { impresiones: DatosDelPanel; escolares: PedidoEscolar[]; filas: FilaUnica[]; ahora: Date }): LineaComparada[];
```

`hoy` sale de la API de «Impresiones» **sin** `completo`, para comparar con lo que de verdad se ve ahí, más el embudo escolar. `sinExplicar = nueva - hoy - suma(explicadas)`.

Diferencias esperadas: pedidos de más de 60 días; entregados de un lote abierto; lotes cerrados hace más de 30 días; pedidos de prueba; «Se manda aparte»; repetidos.

- [ ] **Paso 1: escribir las pruebas:** sin diferencias, todo da cero; un caso por cada diferencia esperada queda explicado; una fila perdida a propósito da `sinExplicar === -1`.
- [ ] **Paso 2:** correr y ver que fallan.
- [ ] **Paso 3:** escribir `comparar` y el cuadro plegado «Comparar con las pantallas actuales», al pie. Los datos se piden al abrirlo. Compara siempre sin filtros. `sinExplicar` distinto de cero va en rojo.
- [ ] **Paso 4:** correr las pruebas. Esperado: pasan. Commit «ComprameLaFoto: comparar la pantalla nueva con las actuales».

### Tarea 7: revisar y publicar

- [ ] **Paso 1:** correr `test:imprimir-y-entregar`, `test:lotes-impresion`, `test:embudo-escolar`, `test:produccion-escolar`, `test:entrega-qr` y el control de estilo de los archivos tocados.
- [ ] **Paso 2:** abrir el PR y esperar los controles de GitHub (ahí corre el control de tipos). La descripción lleva la línea «Bot: no cambia: pantalla en prueba, visible sólo en una cuenta», que exige el control `guia-del-bot`. **No fusionar sin el sí de Daniel.**
- [ ] **Paso 3:** publicado, y con el sí de Daniel para ese cambio en producción, crear el ajuste `clf_imprimir_y_entregar_access` con su número de usuario.
- [ ] **Paso 4:** abrir la comparación en su cuenta. Investigar cada diferencia sin explicar; revisar también si algún pedido de prueba se colaba en «mandar todo».
- [ ] **Paso 5:** Daniel la usa para mirar. La etapa 2 se planifica recién cuando no queden diferencias sin explicar y la apruebe.

**Vuelta atrás:** apagar el ajuste saca la pantalla del menú y le cierra el paso. No hay datos que deshacer.

## Fuera de esta etapa

Mandar, recibir, avisar, entregar, volver atrás y etiquetas (etapa 2); elegir fotos y revisar diseños adentro (etapa 3); abrirla a otros fotógrafos, cambiar menú, bot y tutoriales (etapa 4).
