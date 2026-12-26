# Tarjetas souvenir automáticas: plan de construcción

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que FOTOFFICE proponga solo las 10 tarjetas souvenir de un XV, que Cami o Sabi las aprueben con el nombre confirmado y que salgan al laboratorio.

**Architecture:** Un armado (`FotofficeTarjetasArmado`) por trabajo guarda fotos, encuadres, nombre, cantidad y estado. El cron de «Mi día» crea el armado cuando hay una selección enviada. Una sola función con sharp dibuja la hoja: con las vistas para la pantalla y con los originales para imprimir. Recién al enviar, las hojas entran en «Archivos del trabajo» y se usa `enviarAlProveedor`.

**Tech Stack:** Next.js, Prisma, sharp, `textoATrazos` de `@repo/design-studio`, vitest.

**Spec:** `apps/fotoffice/docs/superpowers/specs/2026-12-26-tarjetas-souvenir-automaticas-design.md`

## Global Constraints

- Leer la guía de `node_modules/next/dist/docs/` antes de escribir rutas o páginas (AGENTS.md).
- Todo texto visible en español; ninguna dependencia nueva.
- Ninguna foto sale a un servicio externo. No se descartan fotos por calidad ni parecido.
- Nada se guarda en `FotofficeArchivoTrabajo` antes de tocar «Enviar al laboratorio».
- Cantidad por omisión 60; 10 tarjetas por juego; copias por hoja = `ceil(cantidad / 10)`.
- Aprueban Cami (997) y Sabi (995): la lista vive en los ajustes, no en el código.
- La migración es aditiva e idempotente y se corre a mano en FOTOFFICE antes del deploy.
- Con el interruptor apagado, FOTOFFICE queda igual que hoy.

## Review Focus

- El nombre trae espacios, tildes o ñ («  Peñélope ») → se imprime «PEÑÉLOPE XV», centrado en su lugar y sin invadir el Instagram (se achica).
- Dos personas tocan «Enviar» a la vez → sale un solo correo.
- El correo falla con el proveedor ya cargado → el reintento automático lleva las indicaciones con las copias.
- La clienta cambia la selección después del armado → se avisa y una foto que ya no existe no rompe la pantalla.
- Un original girado por EXIF o en Adobe RGB → sale derecho y en sRGB.

---

### Task 1: Reglas puras

**Files:** Create `lib/tarjetas/reglas.ts`; Test `lib/tarjetas/reglas.test.ts` (todo bajo `apps/fotoffice/`).

**Interfaces — Produces:**
```ts
type FotoElegible = { id: string; width: number | null; height: number | null; order: number };
type Encuadre = { zoom: number; x: number; y: number };           // zoom 1..3; x,y en -1..1
type Pieza = { fotoId: string; encuadre: Encuadre; revisar: boolean };
elegirFotos(fotos: FotoElegible[]): Pieza[] | null                 // null si hay menos de 10
copiasPorHoja(cantidad: number): number
textoDeTarjeta(nombre: string): string                            // "  Uma " → "UMA XV"; "Uma XV" → "UMA XV"
nombreSugerido(respuestas: unknown): string | null                // preguntaId "nombre", sección "Datos de la quinceañera"
huellaDeSeleccion(ids: string[]): string                          // no depende del orden
indicaciones(p: { cantidad: number; entrega: string | null }): string
leerPiezas(json: unknown): Pieza[] | null                         // valida 10 piezas distintas y acota el encuadre
```

- [ ] Pruebas que fallan: con 30 horizontales devuelve 10 distintas, en orden, incluidas la primera y la última; con 8 horizontales y 2 verticales devuelve las 10 y sólo las 2 verticales con `revisar: true` y `y: -0.6`; con 9 fotos, `null`; `copiasPorHoja(60) === 6`, `copiasPorHoja(65) === 7`; los dos casos de `textoDeTarjeta`; `nombreSugerido([])` es `null`; las indicaciones dicen «6 COPIAS DE CADA UNA de las 5 hojas» y «30 copias 13x18».
- [ ] Implementar. Reparto: índice `round(i * (n - 1) / 9)`. Las faltantes se completan con verticales repartidas igual y todo se ordena por `order`.
- [ ] `pnpm --filter fotoffice exec vitest run lib/tarjetas` en verde. Commit.

### Task 2: Dibujo de la hoja

**Files:** Create `lib/tarjetas/hoja.ts`; Test `lib/tarjetas/hoja.test.ts`.

**Interfaces — Consumes:** `Encuadre`, `textoDeTarjeta`. **Produces:** `dibujarHoja(p: { fotos: [{ imagen: Buffer; encuadre: Encuadre }, { imagen: Buffer; encuadre: Encuadre }]; nombre: string; escala?: number; trazos?: typeof textoATrazos }): Promise<Buffer>` (JPEG).

Medidas de la hoja aprobada, en 1535×2126 px: fondo blanco; foto en x 153, ancho 1228, alto 749; y 109 y 1158; línea negra de 3 px en y 1061; nombre desde x 164, línea de base 967 (segunda tarjeta +1048), `google:Montserrat` 63 px, espaciado amplio, `#111`; ícono de Instagram de 75 px en x 812, y 909; `DNXFOTOGRAFIA` 53 px terminado en x 1381, línea de base 960.

- [ ] Pruebas que fallan: mide 1535×2126, 300 ppp, sRGB, con una esquina blanca y el centro de cada foto del color esperado; `escala: 0.5` da 768×1063; un JPEG con orientación EXIF 6 sale derecho; un nombre de 30 letras termina antes de x 780.
- [ ] Implementar con `sharp(...).rotate()`, `toColourspace("srgb")` y calidad 95 en 4:4:4. El ajuste del encuadre usa la misma cuenta que `ubicarFoto` de `lib/fotolibro/modo/caras.ts`.
- [ ] Verde. Comparar a ojo con la hoja 1 mandada a Fotolag. Commit.

### Task 3: Tablas y armado automático

**Files:** Modify `packages/db/prisma/schema.prisma`; Create `packages/db/prisma/migrations/20270407090000_fotoffice_tarjetas_souvenir/migration.sql`, `lib/tarjetas/armar.ts`; Modify `app/api/cron/mi-dia/route.ts`; Test `lib/tarjetas/armar.test.ts` y el test del cron.

**Tablas:** `FotofficeTarjetasAjustes` (`workspaceId` único, `encendido` false, `circuitId`, `aprobadores Int[]`, `proveedorId?`) y `FotofficeTarjetasArmado` (`id`, `workspaceId`, `proyectoId` único, `galeriaClienteId`, `huella`, `piezas Json`, `nombre?`, `cantidad` 60, `estado` CHECK `PARA_APROBAR|APROBADO|ENVIANDO|ENVIADO`, `aprobadoPorUserId?`, `aprobadoAt?`, `enviadoAt?`, `version` 0, fechas).

**Interfaces — Produces:** `armarPendientes(workspaceId: string, ahora: Date): Promise<{ armados: number; avisos: number }>`; `armarTrabajo(workspaceId: string, proyectoId: string, ahora: Date): Promise<{ ok: true; armadoId: string } | { ok: false; error: string }>`; `CLAVE_TAREA = (armadoId, userId) => "tarjetas:" + armadoId + ":" + userId`.

- [ ] Pruebas que fallan: crea un armado y una tarea por aprobador; una segunda corrida no duplica; apagado no hace nada; con dos galerías del pedido usa la de «Sesión Fotográfica»; con 9 fotos no arma y deja una sola nota; no toma selecciones sin enviar ni trabajos ya enviados al proveedor.
- [ ] Implementar. La tarea lleva `required: true`, `journeyId` nulo, título «Aprobar las tarjetas souvenir» y vence al día siguiente. Llamarlo en el cron con su propio `try`.
- [ ] `pnpm prisma generate`, verde y typecheck. Commit.

### Task 4: Revisar, aprobar y enviar

**Files:** Create `lib/tarjetas/aprobar.ts`, `app/actions/tarjetas.ts`, `app/api/proyectos/[id]/tarjetas/[hoja]/route.ts`; Modify `app/(shell)/mi-dia/acciones.ts`, `lib/circuitos/tareas.ts`; Tests al lado.

**Interfaces — Produces:** acciones `guardarTarjetas(proyectoId, { piezas, nombre, cantidad, version })`, `aprobarTarjetas(proyectoId, { version, nombreConfirmado })`, `enviarTarjetas(proyectoId, { proveedorId })`, `rearmarTarjetas(proyectoId)`; `GET …/tarjetas/1..5?v=<version>` devuelve la vista previa.

- [ ] Pruebas que fallan: no aprueba con nombre vacío, sin `nombreConfirmado: true`, con una `version` vieja ni quien no es aprobador, dueño o administrador; guardar vuelve a `PARA_APROBAR` y borra la aprobación; aprobar cierra las tareas de las dos; una tarea `tarjetas:` no se puede tildar a mano; sin aprobar no se envía; dos envíos a la vez mandan un solo correo; si falla vuelve a `APROBADO`; una foto fuera de la selección se rechaza; la vista previa de otro espacio da 404.
- [ ] Implementar el envío en este orden: pasar de `APROBADO` a `ENVIANDO` con escritura condicional; dibujar las 5 desde los originales; guardar `indicaciones(...)` en `proveedorMensaje`; reemplazar las hojas anteriores del armado; `enviarAlProveedor`; `ENVIADO`; tildar «Diseñar las tarjetas souvenir y mandarlas a imprimir».
- [ ] Verde. Commit.

### Task 5: Pantalla

**Files:** Create `components/tarjetas/tarjetas-del-trabajo.tsx`, `lib/tarjetas/vista.ts`; Modify `app/(shell)/proyectos/[id]/page.tsx`; Test `lib/tarjetas/vista.test.ts`.

- [ ] Mostrar en la ficha del trabajo, sólo con el interruptor encendido y en ese circuito: las 5 hojas en grande, «Cambiar foto» (de la selección), encuadre con zoom y posición, nombre, cantidad con el cálculo de copias, casilla «Confirmé el nombre con la familia», «Aprobar» y «Enviar al laboratorio». Marcas: «Revisar encuadre» y «La clienta cambió su selección» con «Rearmar». Sin armado, el botón «Armar tarjetas».
- [ ] Prueba de `vistaDeTarjetas`: qué botones van en cada estado.
- [ ] Verificar en el navegador en computadora y celular. Commit.

### Task 6: Puesta en marcha

- [ ] Pruebas, typecheck, lint y una revisión independiente de toda la rama.
- [ ] PR; esperar los controles en verde.
- [ ] Con el OK de Daniel: migración en producción y registro, fusión y deploy.
- [ ] Encender en DNX Estudio con aprobadores 995 y 997 y proveedor Fotolag.
- [ ] Prueba con la selección de Uma sin enviar correo: 8 horizontales, 2 marcadas y hojas iguales a la vista a las del 25/12.
