# Lista compartida de laboratorios — Plan de construcción (etapas 1 a 3)

> **Para agentes:** SUB-HABILIDAD OBLIGATORIA: usar superpowers:subagent-driven-development (recomendado) o superpowers:executing-plans para ejecutar este plan tarea por tarea. Los pasos usan casillas (`- [ ]`).

**Objetivo:** que el equipo de DNX publique la lista de costos de un laboratorio una sola vez y que llegue sola a todos los estudios de FOTOFFICE vinculados a ese laboratorio. Al llegar, actualiza costos sin tocar precios y deja un aviso con el botón «Actualizar mis precios».

**Arquitectura:** la lista madre vive en la base de CompraMeLaFoto (tablas `LabListaPrecios*`) y se expone por rutas internas con clave compartida. FOTOFFICE guarda una copia por estudio como `FotofficeListaProveedor` con `origen = "COMPARTIDA"`. Cada versión le llega por aviso de CLF y, de respaldo, por un cron diario. El panel propio del laboratorio en CLF (etapa 4 del diseño) queda para un plan aparte.

**Tecnología:** Next.js (leer la guía en `node_modules/next/dist/docs/` antes de escribir rutas, como pide `apps/fotoffice/AGENTS.md`), Prisma con el esquema compartido `packages/db/prisma/schema.prisma`, Vitest en FOTOFFICE, `tsx --test` en CLF.

**Diseño:** `apps/fotoffice/docs/superpowers/specs/2026-12-07-lista-compartida-laboratorios-design.md`. Leelo antes de empezar.

## Restricciones generales

- Todo texto de pantalla en español, sin palabras en inglés.
- La lista compartida lleva **solo costos y productos**: nunca precio de venta ni ganancia de un estudio.
- **El precio de venta de un estudio nunca cambia sin que alguien apriete «Actualizar mis precios».**
- Montos en unidades menores (centavos): `costoMinor`, `precioMinor`. En la base, `Decimal` en pesos (`minorToDecimalString` / `decimalArsToMinor`, como `lib/precios-proveedor/repositorio.ts`).
- Redondeo: los tramos del estudio (`leerTramosWorkspace`); los de DNX son `TRAMOS_POR_OMISION` (<$5.000 → $100, <$20.000 → $500, resto → $1.000, hacia arriba).
- Clave compartida: variable `LABS_SYNC_SECRET` (sensible), solo en los proyectos de Vercel de CLF y FOTOFFICE. Se envía como `Authorization: Bearer <LABS_SYNC_SECRET>`.
- FOTOFFICE llama a CLF con el host con `www` (`CLF_BASE_URL` / `URL_CLF`), `redirect: "error"` y 10 s de espera, igual que `lib/agentes/vendedor/clf.ts`. CLF llama a FOTOFFICE en `FOTOFFICE_BASE_URL` (por omisión `https://fotoffice.com`).
- FOTOFFICE nunca lee CLF para vender: solo para sincronizar, elegir laboratorios del directorio y publicar.
- Migraciones a mano: las tablas `LabLista*` van **solo** a la rama `production` (`br-autumn-rain-ad18wq7y`). Lo de FOTOFFICE va **solo** a `development` (`br-old-rain-adwthzng`). Cada una se registra en `_prisma_migrations` con el SHA-256 del archivo.
- Porcentaje de caída que pide confirmación: una lista nueva con **menos del 80 %** de los renglones de la anterior.
- No agregar dependencias nuevas.

## Puntos a revisar con cuidado

1. **Un aviso de CLF que llega dos veces, o el cron y el aviso a la vez:** recibir la misma versión dos veces no crea otra lista, no repite el aviso y no cambia costos dos veces. Prueba en la tarea 7.
2. **Un producto con costo anterior vacío o cero:** no entra en el botón (no hay ganancia conocida). Prueba en la tarea 6.
3. **Un estudio con una lista privada del mismo proveedor aplicada después de la última compartida:** la compartida no pisa sus costos y el aviso lo dice. Prueba en la tarea 7.
4. **Un laboratorio que se registra con cuenta mientras DNX publica:** CLF rechaza la publicación con 403 y FOTOFFICE muestra «Este laboratorio ya maneja su propia lista». Prueba en la tarea 3.
5. **Dos estudios vinculados al mismo laboratorio:** cada uno recibe su propia copia y su propio aviso, sin mezclar productos. Prueba en la tarea 7.

---

### Task 1: Tablas y migraciones

**Archivos:**
- Modificar: `packages/db/prisma/schema.prisma`
- Crear: `packages/db/prisma/migrations/20270316090000_clf_lista_precios_laboratorios/migration.sql`
- Crear: `packages/db/prisma/migrations/20270316091000_fotoffice_lista_compartida_laboratorios/migration.sql`

**Interfaces que deja:**
- `LabListaPrecios { id Int @id @default(autoincrement()); labId Int; vigencia String; version Int; estado String @default("PUBLICADA") /* PUBLICADA | REEMPLAZADA */; cargadaPor String /* LAB | PLATAFORMA */; cargadaPorUserId Int?; nombreArchivo String?; publicadaAt DateTime @default(now()); renglones LabListaPreciosRenglon[] }`, con `@@unique([labId, version])` y relación a `Lab` con `onDelete: Cascade`.
- `LabListaPreciosRenglon { id Int @id @default(autoincrement()); listaId Int; codigo String; fila Int; tipo String; categoria String; producto String; modelo String?; medida String?; variante String?; cantidadMinima Int?; unidad String; costoArs Decimal @db.Decimal(12,2); codigoProveedor String?; notas String?; clave String }`, con `@@unique([listaId, codigo])`.
- `FotofficeProveedor.labId Int?`, con `@@unique([workspaceId, labId])`.
- `FotofficeListaProveedor.origen String @default("PRIVADA")` (`PRIVADA | COMPARTIDA | PUBLICADA`), `labVersion Int?`, con `@@unique([proveedorId, labVersion])`.
- `FotofficeListaProveedorItem.codigoCompartido String?`.
- `FotofficeAvisoListaLab { id String @id @default(cuid()); workspaceId String; proveedorId String; listaId String @unique; estado String @default("PENDIENTE") /* PENDIENTE | ACTUALIZADO | DEJADO */; resumen Json; createdAt DateTime @default(now()); resueltoAt DateTime?; resueltoPorUserId Int? }`, con `@@index([workspaceId, estado])` y relaciones a `Workspace`, `FotofficeProveedor` y `FotofficeListaProveedor` en cascada.

- [ ] **Paso 1:** Agregar los modelos y columnas de arriba al esquema.
- [ ] **Paso 2:** Escribir las dos migraciones a mano. Cada una toca solo las tablas de su base.
- [ ] **Paso 3:** Validar. Correr `pnpm --filter @repo/db exec prisma validate`. Resultado esperado: «The schema … is valid».
- [ ] **Paso 4:** Probar el SQL en una rama temporal de Neon de cada base, creada con `create_branch` desde `production` y desde `development`. Aplicarlo y borrar las ramas. Resultado esperado: sin errores.
- [ ] **Paso 5:** Commit: `Agregar las tablas de la lista compartida de laboratorios`.

### Task 2: CLF — códigos fijos y control de caída (puro)

**Archivos:**
- Crear: `apps/compramelafoto/lib/labs/lista-compartida/codigos.ts`
- Prueba: `apps/compramelafoto/lib/labs/lista-compartida/codigos.test.ts`
- Modificar: `apps/compramelafoto/package.json` (script `test:lista-labs`, con `tsx --tsconfig ./tsconfig.json --test lib/labs/lista-compartida/*.test.ts`)

**Interfaces que deja:**
- `type RenglonEntrante = { fila: number; tipo: string; categoria: string; producto: string; modelo: string | null; medida: string | null; variante: string | null; cantidadMinima: number | null; unidad: string; costoMinor: number; codigoProveedor: string | null; notas: string | null; clave: string }`. Es el mismo formato que `RenglonLista` de FOTOFFICE (`lib/precios-proveedor/csv.ts`).
- `type RenglonAnterior = { codigo: string; clave: string; producto: string; medida: string | null }`
- `asignarCodigos(anteriores: RenglonAnterior[], nuevos: RenglonEntrante[], uniones: Record<string, string>, generar: () => string): { renglones: (RenglonEntrante & { codigo: string })[]; paresPosibles: { clave: string; producto: string; candidatos: RenglonAnterior[] }[]; cayo: boolean }`
  - Une primero por `clave` igual y después por `uniones[claveNueva] = codigoViejo`.
  - Los nuevos que siguen sin unir reciben `generar()`. Si quedan anteriores sin unir, cada uno de esos nuevos va en `paresPosibles` con los anteriores sin unir de la misma `medida` normalizada.
  - `cayo` es true si `anteriores.length > 0` y `nuevos.length < 0.8 × anteriores.length`.

- [ ] **Paso 1:** Escribir las pruebas:
  - `misma clave hereda el código`
  - `unión manual hereda el código`
  - `sin unir con anteriores sueltos de la misma medida → par posible`
  - `primera lista: todos códigos nuevos y ningún par`
  - `79 de 100 → cayo true; 80 de 100 → cayo false`
- [ ] **Paso 2:** Correr `pnpm --filter compramelafoto test:lista-labs`. Resultado esperado: FALLA (no existe el módulo).
- [ ] **Paso 3:** Implementar `asignarCodigos`.
- [ ] **Paso 4:** Correr las pruebas. Resultado esperado: PASAN.
- [ ] **Paso 5:** Commit: `Asignar códigos fijos a los renglones de la lista de un laboratorio`.

### Task 3: CLF — rutas internas y aviso a FOTOFFICE

**Archivos:**
- Crear: `apps/compramelafoto/lib/labs/lista-compartida/reglas.ts` (puro) y `reglas.test.ts`
- Crear: `apps/compramelafoto/lib/labs/lista-compartida/repositorio.ts`
- Crear: `apps/compramelafoto/app/api/internal/labs/route.ts` (GET)
- Crear: `apps/compramelafoto/app/api/internal/labs/[id]/lista/route.ts` (GET y POST)

**Interfaces:**
- Usa: `asignarCodigos` (tarea 2).
- Deja (reglas):
  - `duenioDeLista(lab: { userId: number | null; approvalStatus: string }): "LAB" | "PLATAFORMA"`: devuelve `LAB` solo si hay `userId` y `approvalStatus === "APPROVED"`.
  - `autorizadoSync(header: string | null, secreto: string | undefined): boolean`: el secreto vacío o ausente siempre rechaza.
  - `validarRenglonesEntrantes(raw: unknown): { ok: true; renglones: RenglonEntrante[] } | { ok: false; error: string }`: máximo 3000 renglones, `costoMinor` entero mayor que 0.
- Deja (contrato de las rutas):
  - `GET /api/internal/labs` → `{ labs: { id, nombre, ciudad, provincia, email, telefono, logoUrl, duenio, version: number | null }[] }`. Solo devuelve laboratorios `isActive`, sin `isSuspended` y con `email`.
  - `GET /api/internal/labs/[id]/lista` → `{ labId, version, vigencia, renglones: (RenglonEntrante & { codigo })[] }`, o 404 si no hay ninguna publicada.
  - `POST /api/internal/labs/[id]/lista`, con cuerpo `{ vigencia, nombreArchivo, renglones, uniones?, confirmarCaida?, cargadaPorUserId? }`. Responde:
    - 403 `{ error: "LAB_DUENIO" }` si el dueño es el laboratorio;
    - 409 `{ error: "UNIR", paresPosibles }` si hay pares y no vinieron en `uniones`. Para dejar un renglón como nuevo a propósito, se manda `uniones[clave] = ""`;
    - 409 `{ error: "CAIDA", anteriores, nuevos }` si cayó y no viene `confirmarCaida`;
    - 200 `{ version }` si publicó.
  - Al publicar, en una sola transacción: la anterior pasa a `REEMPLAZADA`, se crea la nueva con `version = anterior + 1` y `cargadaPor = "PLATAFORMA"`. Después, sin bloquear la respuesta, se hace `POST {FOTOFFICE_BASE_URL}/api/internal/labs/novedad` con `{ labId, version }`, Bearer y 10 s. Si falla, solo se registra en el log.

- [ ] **Paso 1:** Escribir las pruebas de `reglas.test.ts`:
  - `aprobado con usuario → LAB`
  - `pendiente con usuario → PLATAFORMA`
  - `sin usuario → PLATAFORMA`
  - `secreto vacío rechaza aunque el header coincida`
  - `costo cero rechaza`
  - `3001 renglones rechaza`
- [ ] **Paso 2:** Correr y ver que fallan. Implementar `reglas.ts`. Correr y ver que pasan.
- [ ] **Paso 3:** Implementar el repositorio y las dos rutas, conectando Prisma como en `app/api/internal/vendedor/route.ts` (`runtime = "nodejs"`, `dynamic = "force-dynamic"`, sin caché).
- [ ] **Paso 4:** Verificar en local contra una rama temporal de Neon de `production` con la migración aplicada:
  - `curl` sin Bearer → 401;
  - GET del Lab 28 sin lista → 404;
  - POST con 3 renglones → 200 `{version:1}`;
  - POST con 1 renglón → 409 `CAIDA`.
- [ ] **Paso 5:** Commit: `Exponer la lista compartida de cada laboratorio a FOTOFFICE`.

### Task 4: FOTOFFICE — cliente de CLF

**Archivos:**
- Crear: `apps/fotoffice/lib/labs-compartidos/clf.ts` (con `import "server-only"`) y `clf.test.ts`
- Crear: `apps/fotoffice/lib/labs-compartidos/tipos.ts`

**Interfaces que deja** (los tipos, en `tipos.ts`):
- `LabDirectorio = { id: number; nombre: string; ciudad: string | null; provincia: string | null; email: string; telefono: string | null; logoUrl: string | null; duenio: "LAB" | "PLATAFORMA"; version: number | null }`
- `RenglonCompartido = RenglonLista & { codigo: string }`, con `RenglonLista` de `lib/precios-proveedor/csv.ts`.
- `ListaLab = { labId: number; version: number; vigencia: string; renglones: RenglonCompartido[] }`
- `type DepsClfLabs = { fetch?: typeof fetch; url?: string; secreto?: string }`
- `listarDirectorio(deps?): Promise<LabDirectorio[] | { error: string }>`
- `leerListaLab(labId: number, deps?): Promise<ListaLab | null | { error: string }>`: devuelve `null` si CLF responde 404.
- `publicarListaLab(labId: number, cuerpo: { vigencia: string; nombreArchivo: string | null; renglones: RenglonLista[]; uniones?: Record<string, string>; confirmarCaida?: boolean; cargadaPorUserId: number }, deps?)`. Devuelve uno de estos:
  - `{ ok: true; version: number }`
  - `{ ok: false; motivo: "LAB_DUENIO" }`
  - `{ ok: false; motivo: "UNIR"; paresPosibles: { clave: string; producto: string; candidatos: { codigo: string; producto: string; medida: string | null }[] }[] }`
  - `{ ok: false; motivo: "CAIDA"; anteriores: number; nuevos: number }`
  - `{ ok: false; motivo: "ERROR"; error: string }`
- Nada lanza excepciones.

- [ ] **Paso 1:** Escribir las pruebas con un `fetch` falso:
  - `sin LABS_SYNC_SECRET → { error }` sin llamar;
  - `manda Bearer y redirect error`;
  - `404 de la lista → null`;
  - `403 → LAB_DUENIO`;
  - `409 UNIR → paresPosibles`;
  - `timeout → ERROR`.
- [ ] **Paso 2:** Correr `pnpm --filter fotoffice test -- lib/labs-compartidos` y ver que fallan. Implementar. Correr y ver que pasan.
- [ ] **Paso 3:** Commit: `Conectar FOTOFFICE con la lista compartida de laboratorios de CLF`.

### Task 5: FOTOFFICE — vincular proveedores con el directorio

**Archivos:**
- Modificar: `apps/fotoffice/lib/proveedores/repositorio.ts`
- Crear: `apps/fotoffice/lib/proveedores/vinculo-lab.test.ts`
- Modificar: `apps/fotoffice/app/workspace/configuracion/proveedores/actions.ts` y `page.tsx`

**Interfaces:**
- Usa: `listarDirectorio` (tarea 4).
- Deja:
  - `agregarLabDelDirectorio(workspaceId: string, lab: LabDirectorio): Promise<ResultadoProveedor>`. Crea el proveedor con `labId`, nombre, correo y teléfono. Si ya hay uno con el mismo nombre, lo vincula en vez de crear otro. Si ya hay uno con ese `labId`, devuelve su id.
  - `vincularProveedorALab(workspaceId: string, proveedorId: string, labId: number | null): Promise<boolean>`.
  - `FilaProveedor` suma `labId: number | null`.
- Pantalla, en Configuración → Proveedores:
  - botón «Agregar del directorio de laboratorios», que lista nombre, ciudad y provincia de lo que devuelve `listarDirectorio`;
  - en cada proveedor, la marca «Laboratorio del directorio», o el enlace «Vincular con el directorio» si no tiene `labId`;
  - si CLF no responde: «No pudimos leer el directorio de laboratorios. Probá de nuevo en un rato.»

- [ ] **Paso 1:** Escribir las pruebas con un Prisma falso o la base de prueba del proyecto, siguiendo el patrón de pruebas vecinas de `lib/proveedores`:
  - `crea con labId y datos del directorio`
  - `mismo nombre → vincula sin duplicar`
  - `mismo labId → devuelve el existente`
- [ ] **Paso 2:** Correr y ver que fallan. Implementar. Correr y ver que pasan.
- [ ] **Paso 3:** Agregar las acciones y la pantalla. Verificar en el navegador integrado con `preview_start`, logueado en el Estudio Demo: agregar «Dicrocolor» y ver la marca.
- [ ] **Paso 4:** Commit: `Elegir proveedores del directorio de laboratorios`.

### Task 6: FOTOFFICE — el cálculo del botón (puro)

**Archivos:**
- Crear: `apps/fotoffice/lib/labs-compartidos/precios.ts` y `precios.test.ts`

**Interfaces que deja:**
- `type ProductoAfectado = { productId: string; nombre: string; precioMinor: number; costoAntesMinor: number | null; costoNuevoMinor: number; precioAMano: boolean }`. `precioAMano` es `marginPct === null`.
- `type FilaActualizacion = { productId: string; nombre: string; gananciaPct: number; precioAntesMinor: number; precioNuevoMinor: number; tildado: boolean; motivo: "SUBE" | "BAJA" | "A_MANO" }`
- `armarActualizacion(productos: readonly ProductoAfectado[], tramos: readonly TramoRedondeo[]): FilaActualizacion[]`. La ganancia es `calibrarMargenPct(precioMinor, costoAntesMinor)` y el precio nuevo es `precioSugeridoMinor(costoNuevoMinor, gananciaPct, tramos)` (`lib/precios-proveedor/margen.ts`). Quedan afuera los productos sin costo anterior o con costo anterior 0, y los que tienen el costo igual. `tildado` es true solo si sube y no es de precio a mano.
- `margenTrasCosto(precioMinor: number, costoNuevoMinor: number): number | null`: es `calibrarMargenPct` con el costo nuevo, y lo usa la tarea 7.
- `resumirCambios(cambios: readonly { costoAntesMinor: number; costoNuevoMinor: number }[]): { productos: number; promedioPct: number; sube: boolean }`. Es el promedio simple de las variaciones porcentuales, redondeado a entero.

- [ ] **Paso 1:** Escribir las pruebas, con los tramos `TRAMOS_POR_OMISION`:
  - `precio 3_000_000, costo 1_000_000 → 1_050_000: ganancia 200, precio nuevo 3_200_000, tildado`
  - `precio 3_000_000, costo 1_000_000 → 1_100_000: precio nuevo 3_300_000`
  - `baja de costo: motivo BAJA, destildado`
  - `precio a mano: motivo A_MANO, destildado`
  - `costo anterior null o 0: no aparece`
  - `costo igual: no aparece`
  - `resumirCambios de +10 % y +20 % → { productos: 2, promedioPct: 15, sube: true }`
- [ ] **Paso 2:** Correr y ver que fallan. Implementar. Correr y ver que pasan.
- [ ] **Paso 3:** Commit: `Calcular la actualización de precios que conserva la ganancia`.

### Task 7: FOTOFFICE — recibir una versión (aviso y cron)

**Archivos:**
- Crear: `apps/fotoffice/lib/labs-compartidos/recibir.ts` (con `import "server-only"`) y `recibir.test.ts`
- Crear: `apps/fotoffice/app/api/internal/labs/novedad/route.ts` (POST)
- Crear: `apps/fotoffice/app/api/cron/labs-compartidos/route.ts`
- Modificar: `apps/fotoffice/vercel.json`, sumando `{ "path": "/api/cron/labs-compartidos", "schedule": "0 9 * * *" }` (6 h de Argentina)
- Modificar: `apps/fotoffice/lib/precios-proveedor/clave.ts`, sumando `claveCompartida(codigo: string): string`, que devuelve `` `lab:${codigo}` ``

**Interfaces:**
- Usa: `leerListaLab` (tarea 4), y `margenTrasCosto` y `resumirCambios` (tarea 6).
- Deja:
  - `recibirListaEnEstudio(workspaceId: string, proveedorId: string, lista: ListaLab): Promise<{ ok: true; listaId: string; avisoId: string | null } | { ok: true; repetida: true }>`
  - `procesarNovedadLab(labId: number, deps?): Promise<{ estudios: number; repetidas: number; errores: number }>`: lee la lista una sola vez y la recibe en cada `FotofficeProveedor` con ese `labId` y `active`.
  - `ponerseAlDia(deps?): Promise<{ labs: number }>`: para cada `labId` vinculado, compara la `version` del directorio con la `labVersion` más alta que tiene cada proveedor, y procesa los que están atrasados.
  - Forma de `FotofficeAvisoListaLab.resumen`: `{ proveedorNombre: string; version: number; cambios: { productId: string; nombre: string; costoAntesMinor: number; costoNuevoMinor: number }[]; promedioPct: number; sube: boolean; nuevos: number; desaparecidos: { productId: string; nombre: string }[]; privadaManda: boolean }`

`recibirListaEnEstudio` hace esto, en una transacción y en este orden:
1. Si ya existe una lista con ese `proveedorId` y esa `labVersion`, devuelve `repetida`. El `@@unique` cubre la carrera entre aviso y cron: atrapar `P2002` como `repetida`.
2. Crea `FotofficeListaProveedor` con `origen: "COMPARTIDA"`, `labVersion`, `estado: "APLICADA"`, `aplicadaAt: now` y `creadaPorUserId: null`. Copia los ítems con `codigoCompartido` y `clave` (`claveRenglon`).
3. Empareja: primero las equivalencias del proveedor con `clave = claveCompartida(codigo)`. Si no hay, las de `claveEquivalencia(item)` (primera llegada). Crea los `Emparejamiento` con su `factor`.
4. `privadaManda` es true si existe una lista del mismo proveedor con `origen = "PRIVADA"` y `estado = "APLICADA"` cuyo `aplicadaAt` es más nuevo que el de la última `COMPARTIDA` anterior. En ese caso no se tocan costos y se salta al paso 6.
5. Para cada emparejado cuyo `preferredProveedorId` es este proveedor y cuyo costo nuevo (`costo × factor`) es distinto del actual:
   - actualiza `costArs` y `costUpdatedAt`;
   - si `marginPct !== null`, guarda `marginPct = margenTrasCosto(precio, costoNuevo)`;
   - **no toca `priceArs`**;
   - lo suma a `cambios`.
6. Guarda las equivalencias con `clave = claveCompartida(codigo)` (upsert como `aplicarLista`). Como la equivalencia es única por producto, eso reemplaza la clave privada de ese producto. Si el estudio vuelve a cargar una lista privada de ese proveedor, la empareja con las sugerencias de siempre. Se acepta así.
7. `nuevos` son los renglones sin emparejar. `desaparecidos` son los productos con equivalencia `lab:*` de este proveedor cuyo código no vino.
8. Crea el aviso solo si hay `cambios`, `nuevos` o `desaparecidos`, o si `privadaManda`.

- [ ] **Paso 1:** Escribir las pruebas de `recibir.test.ts`, contra la base de prueba con el patrón de pruebas de `lib/precios-proveedor` si existe y, si no, con un `tx` falso:
  - `aplica costo y no toca precio`
  - `guarda marginPct con la ganancia real nueva`
  - `misma versión dos veces → repetida, sin segundo aviso`
  - `privada más nueva → no cambia costos y aviso con privadaManda`
  - `dos estudios con el mismo lab → dos listas y dos avisos`
  - `renglón sin emparejar cuenta en nuevos`
  - `código que no vino → desaparecidos`
  - `sin cambios ni nuevos → sin aviso`
- [ ] **Paso 2:** Correr y ver que fallan. Implementar. Correr y ver que pasan.
- [ ] **Paso 3:** Agregar la ruta `novedad` (autoriza con `LABS_SYNC_SECRET`; cuerpo `{ labId: number; version: number }`; llama a `procesarNovedadLab`) y el cron (autoriza como `app/api/cron/impresiones/route.ts`; llama a `ponerseAlDia`).
- [ ] **Paso 4:** Commit: `Recibir en cada estudio la lista nueva de un laboratorio`.

### Task 8: FOTOFFICE — el aviso y el botón en pantalla

**Archivos:**
- Crear: `apps/fotoffice/lib/labs-compartidos/avisos.ts` (con `import "server-only"`)
- Crear: `apps/fotoffice/app/(shell)/ventas/costos/avisos/[avisoId]/page.tsx` y `actions.ts`
- Modificar: `apps/fotoffice/app/(shell)/ventas/costos/page.tsx` (cartel de avisos pendientes)
- Modificar: el tablero del estudio (la tarjeta va donde el tablero muestra sus avisos; ubicarlo desde `app/(shell)/page.tsx`)
- Modificar: `apps/fotoffice/lib/precios-proveedor/repositorio.ts`: `emparejarProducto` también acepta listas con `origen = "COMPARTIDA"` ya aplicadas. En ese caso aplica el costo del producto en el momento (sin tocar el precio, con la misma regla de `marginPct` de la tarea 7) y guarda la equivalencia `lab:<codigo>`.

**Interfaces:**
- Usa: `armarActualizacion` (tarea 6) y el `resumen` (tarea 7).
- Deja:
  - `avisosPendientes(workspaceId): Promise<{ id: string; texto: string; listaId: string }[]>`
  - `actualizarPreciosDelAviso(workspaceId, avisoId, productIds: string[], userId): Promise<{ ok: true; actualizados: number } | { ok: false; error: string }>`. Recalcula con `armarActualizacion` usando los precios y costos actuales, y aplica solo los `productIds` elegidos: `priceArs = precioNuevo` y `marginPct = gananciaPct`. Pasa el aviso a `ACTUALIZADO` con una condición de estado para que no se aplique dos veces.
  - `dejarAvisoAsi(workspaceId, avisoId, userId): Promise<boolean>`: pasa el aviso a `DEJADO`.
- Textos exactos:
  - Título si sube: «{proveedor} subió {promedioPct} % promedio en {n} productos. Tu ganancia bajó.»
  - Título si baja: «{proveedor} bajó {promedioPct} % promedio en {n} productos.»
  - Si hay nuevos: «{n} productos nuevos del laboratorio», con el enlace «Ver productos nuevos» a `/ventas/costos/listas/{listaId}`.
  - Si hay desaparecidos: «Ya no están en la lista del laboratorio: …»
  - Si `privadaManda`: «Tenés una lista propia de {proveedor} más nueva. No cambiamos tus costos.», con el botón «Usar la lista compartida». Ese botón aplica los costos como en el paso 5 de la tarea 7 y vuelve a armar el aviso.
  - Botones: «Actualizar mis precios» y «Dejar así». La vista previa muestra cada producto con su precio actual, el nuevo y la casilla.
- Permiso: `sales.catalog` (`lib/sales/access.ts`), para ver los avisos y para resolverlos.

- [ ] **Paso 1:** Escribir pruebas para `actualizarPreciosDelAviso`:
  - `solo aplica los elegidos`
  - `no aplica dos veces`
  - `otro workspace → error`
- [ ] **Paso 2:** Correr y ver que fallan. Implementar `avisos.ts`. Correr y ver que pasan.
- [ ] **Paso 3:** Hacer la página, el cartel, la tarjeta del tablero y el cambio en `emparejarProducto`.
- [ ] **Paso 4:** Verificar en el navegador integrado, logueado en el Estudio Demo con una rama temporal de Neon: forzar un aviso con `recibirListaEnEstudio`, ver el cartel, destildar uno, actualizar y comprobar en la base que solo cambiaron los tildados.
- [ ] **Paso 5:** Commit: `Avisar a cada estudio cuando su laboratorio cambia la lista`.

### Task 9: FOTOFFICE — «Publicar para todos los estudios»

**Archivos:**
- Crear: `apps/fotoffice/lib/labs-compartidos/publicar.ts` (con `import "server-only"`) y `publicar.test.ts`
- Modificar: `apps/fotoffice/app/(shell)/ventas/costos/listas/[listaId]/page.tsx` y su `actions.ts`

**Interfaces:**
- Usa: `publicarListaLab` y `listarDirectorio` (tarea 4).
- Deja: `publicarParaTodos(workspaceId, listaId, user: AuthUser, opciones: { uniones?: Record<string, string>; confirmarCaida?: boolean })`. Devuelve lo mismo que `publicarListaLab`, más `{ ok: false; motivo: "NO_PERMITIDO" }`.
  - Exige `user.globalRole === "SUPER_ADMIN"`, una lista con `origen = "PRIVADA"` (borrador o aplicada) y un proveedor con `labId`.
  - Arma los renglones desde los ítems de la lista.
  - Si CLF responde ok, pasa la lista a `origen = "PUBLICADA"`. Así deja de contar como «privada más nueva» y la copia compartida que llega le aplica los costos a DNX como a cualquier estudio.
- Pantalla:
  - El botón «Publicar para todos los estudios» solo se ve si el usuario es super admin, el proveedor tiene `labId` y el directorio dice `duenio = "PLATAFORMA"`.
  - Con `UNIR`, muestra cada par: «¿"{producto nuevo}" es el mismo que…?», con los candidatos y la opción «Es un producto nuevo» (`""`). Al confirmar, reenvía con `uniones`.
  - Con `CAIDA`: «La lista nueva trae {nuevos} productos y la anterior tenía {anteriores}. ¿Publicar igual?»
  - Con `LAB_DUENIO`: «Este laboratorio ya maneja su propia lista.»
  - Con éxito: «Publicada como versión {version}. Les va a llegar a todos los estudios que trabajan con {proveedor}.»

- [ ] **Paso 1:** Escribir las pruebas con el cliente falso:
  - `no super admin → NO_PERMITIDO sin llamar`
  - `proveedor sin labId → NO_PERMITIDO`
  - `ok → origen PUBLICADA`
  - `UNIR → no cambia origen`
- [ ] **Paso 2:** Correr y ver que fallan. Implementar. Correr y ver que pasan.
- [ ] **Paso 3:** Hacer la pantalla. Verificar en el navegador integrado contra ramas temporales de las dos bases.
- [ ] **Paso 4:** Commit: `Publicar la lista de un laboratorio para todos los estudios`.

### Task 10: Salida a producción y puesta en marcha

Sin código nuevo. Se hace con Daniel avisado y **en este orden**: al fusionar, Vercel despliega FOTOFFICE con un cliente Prisma que ya espera las columnas nuevas; si la base todavía no las tiene, se caen proveedores, listas de costos y todo lo que lee esos modelos. Por eso las migraciones van ANTES de fusionar.

- [ ] **Paso 1 (antes de fusionar):** Cargar `LABS_SYNC_SECRET` (el mismo valor, sensible) en los proyectos de Vercel de CLF y FOTOFFICE. Cargar `FOTOFFICE_BASE_URL=https://fotoffice.com` en CLF.
- [ ] **Paso 2 (antes de fusionar):** Aplicar y registrar las dos migraciones, cada una en su base: la de FOTOFFICE en `development` (`br-old-rain-adwthzng`) y la de CLF en `production` (`br-autumn-rain-ad18wq7y`). Antes, confirmar el endpoint de cada `DATABASE_URL` de Vercel con `list_postgres_endpoints`. Las dos son aditivas (tablas y columnas nuevas, opcionales o con valor por defecto) y conviven con el código viejo que está en producción.
- [ ] **Paso 2b:** Recién con las dos migraciones aplicadas y registradas, fusionar el PR y esperar que Vercel termine de desplegar CLF y FOTOFFICE.
- [ ] **Paso 3:** Dar de alta Fotolag en CLF como `Lab` con la etiqueta `solo-directorio`, con los datos del proveedor de DNX.
- [ ] **Paso 4:** En DNX Estudio, Configuración → Proveedores, vincular La Isla → Lab 22, Román → Lab 20, Copy Express → Lab 21, Dicro Color → Lab 28 y Fotolag → el nuevo. Estudio Demo: agregar los mismos desde el directorio.
- [ ] **Paso 5:** Publicar para todos la última lista aplicada de La Isla, Fotolag y Román de DNX. Comprobar en la base que **ningún `priceArs` de DNX cambió** y que no quedaron avisos de suba.
- [ ] **Paso 6:** Verificar que el cron aparece en Vercel y correrlo una vez a mano. Resultado esperado: `{ labs: 0 }` (todo al día).
