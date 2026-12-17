# Design system docente «Cuaderno cálido» — plan de construcción

> **Para agentes:** SUB-SKILL REQUERIDA: usar superpowers:subagent-driven-development (recomendado) o superpowers:executing-plans para ejecutar este plan tarea por tarea. Los pasos usan casillas (`- [ ]`).

**Objetivo:** dar al módulo `registro-docente` de FOTOFFICE un design system propio («Cuaderno cálido») y aplicarlo a todas sus pantallas y al menú lateral de los espacios solo docentes.

**Arquitectura:**
- Tokens CSS `--doc-*` bajo la clase `.fo-docente`, que pone un `layout.tsx` nuevo del módulo.
- Componentes en `components/docente/`.
- Lógica en funciones puras en `lib/registro-docente/ui.ts`, probadas solas.
- Las pantallas se reescriben en su forma, sin cambiar datos ni acciones de servidor.
- El menú se ajusta solo cuando `esEspacioSoloDocente(levels)` es verdadero.

**Tecnología:** Next.js (versión del repo; leer `node_modules/next/dist/docs` antes de escribir código), Tailwind 4, `lucide-react`, `@dnd-kit/core` + `@dnd-kit/sortable` + `@dnd-kit/utilities` (ya instalados) y vitest (entorno `node`, `renderToStaticMarkup`).

**Spec:** `docs/superpowers/specs/2026-12-17-fotoffice-docente-design-system-design.md`. Las maquetas aprobadas están en `/Users/danielcuart/Desktop/PROGRAMACIONES/dnx-suite/.superpowers/brainstorm/1060-1797485417/content/kit-cuaderno.html` y `estilo-docente.html`; **leerlas antes de la tarea 2**. Son la referencia visual.

**Dónde se trabaja:**
- Worktree `apps/fotoffice/.claude/worktrees/registro-docente-diseno`, rama `feat/registro-docente-diseno`, basada en `origin/main`.
- Las rutas de abajo son relativas a `apps/fotoffice/` dentro del worktree.
- Para correr pruebas, primero hay que enlazar `node_modules` como indica la memoria `feedback_worktrees_sin_node_modules` (enlaces al checkout principal; `@repo` apuntando a los paquetes del worktree). **No** correr `pnpm install`.
- Pruebas: `./node_modules/.bin/vitest run <ruta>` desde `apps/fotoffice`.

## Restricciones globales

- **Sin dependencias nuevas.** No se toca `package.json`.
- No se cambia ninguna acción de servidor, consulta ni modelo de datos. La única excepción es la función de lectura `ultimasAsistencias` (tarea 7).
- No cambia nada fuera del módulo, salvo lo de la tarea 12 (menú), que solo actúa si `esEspacioSoloDocente` es verdadero.
- `lib/design-system/botones-con-variante.test.ts` sigue pasando: los componentes del kit no usan la clase `fo-btn`.
- Textos en español, con la terminología de hoy («Borrar», no «Eliminar»).
- Los botones con solo ícono llevan `aria-label` y `title` con el mismo texto.
- En el celular (< 768 px), los botones tocables miden 40×40 px o más. Pasar lista nunca queda con botones más chicos que hoy.
- Las animaciones duran 200 ms o menos y se desactivan con `motion-reduce:`.
- Los colores son exactamente los de la tabla «Tokens» del spec. No se inventan otros.
- No se corre el build completo ni el typecheck de todo el monorepo. Alcanza con vitest de las carpetas tocadas y `tsc --noEmit -p apps/fotoffice` solo si entra en memoria; si muere por memoria, se avisa y no se lo da por bueno.
- Un commit por tarea, con mensaje en español y la línea `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Lo que más probablemente falle (foco de revisión)

1. **Títulos de clase muy largos** (más de 120 caracteres): van en una sola línea con «…» y el título completo en `title`. Ni la fila ni los botones se desarman. Lo prueba la tarea 6.
2. **Soltar un arrastre en el mismo lugar** no llama a ninguna acción. Soltar fuera de la lista tampoco. Lo prueba la tarea 4 (`posicionDestino` devuelve `null`).
3. **Sin permiso para editar** (`puedeEditar=false`): no se dibujan la manija, Duplicar, Borrar ni ⋯. Lo prueban las tareas 6 y 8.
4. **Padrón de 40 estudiantes en el celular** (375 px): no aparece desplazamiento horizontal en la página, y las columnas secundarias se esconden por debajo de `sm`. Lo prueba la tarea 8 (clases `hidden sm:` en las columnas secundarias).
5. **Unidad sin clases o planificación sin unidades**: se muestra Vacío con el botón para agregar, nunca una tarjeta en blanco. Lo prueba la tarea 6.

---

### Tarea 1: Tokens, contenedor y lógica pura

**Archivos:**
- Crear `components/docente/docente.css`: tokens `--doc-*` bajo `.fo-docente` y el fondo crema del contenedor.
- Crear `app/(shell)/registro-docente/layout.tsx`: envuelve a `children` en `<div className="fo-docente">` e importa el CSS.
- Crear `lib/registro-docente/ui.ts` y `lib/registro-docente/ui.test.ts`.

**Interfaces que produce:**
```ts
export type TipoClase = "CLASE" | "TAREA" | "TP";
export function tipoDeClase(c: { tieneTp: boolean; tieneTarea: boolean }): TipoClase;
export function iniciales(nombre: string): string;          // "ALONSO AVILA, GERARDO" -> "AG"
export function colorAvatar(nombre: string): { fondo: string; texto: string }; // determinista
export function cercaDelLimite(faltas: number, limite: number | null): boolean; // >= 80 %
export function posicionDestino(ids: readonly string[], desde: string, hasta: string | null): number | null;
```

- [ ] **Paso 1: enlazar `node_modules`** según la memoria y verificar que `./node_modules/.bin/vitest --version` responde.
- [ ] **Paso 2: escribir `ui.test.ts`**:
  - `tipoDeClase({tieneTp:true,tieneTarea:true})` es `"TP"`; con `({tieneTp:false,tieneTarea:true})` es `"TAREA"`; sin ninguno es `"CLASE"`.
  - `iniciales("ALONSO AVILA, GERARDO ALDAHIR")` es `"AG"`, `iniciales("Gerardo Alonso")` es `"GA"`, `iniciales("  ")` es `"?"`.
  - Con «Apellido, Nombre» se toma la primera letra de cada parte.
  - `colorAvatar("X")` devuelve lo mismo en dos llamadas, siempre de la paleta fija de 5 pares: verde agua `#ccfbf1`/`#0f766e`, coral `#ffe4e6`/`#be123c`, ámbar `#fef3c7`/`#b45309`, celeste `#e0f2fe`/`#0369a1` y piedra `#f5f5f4`/`#57534e`.
  - `cercaDelLimite(12,15)` es `true`, `cercaDelLimite(11,15)` es `false` y `cercaDelLimite(3,null)` es `false`.
  - `posicionDestino(["a","b","c"],"a","c")` es `2`, `posicionDestino(["a","b","c"],"c","a")` es `0`, `posicionDestino(["a","b"],"a","a")` es `null` y `posicionDestino(["a","b"],"a",null)` es `null`.
- [ ] **Paso 3:** correr la prueba y comprobar que falla.
- [ ] **Paso 4:** implementar. `posicionDestino` devuelve el índice de `hasta` en `ids`, que es la posición 0-based que esperan `moverClaseAction` y `moverUnidadAction`.
- [ ] **Paso 5:** comprobar que la prueba pasa.
- [ ] **Paso 6:** commit «Agregar los tokens y la lógica del design system docente».

### Tarea 2: Componentes de presentación

**Archivos (crear, en `components/docente/`):** `boton.tsx`, `boton-icono.tsx`, `etiqueta.tsx`, `tarjeta.tsx`, `avatar.tsx`, `puntos-asistencia.tsx`, `resumen.tsx`, `barra-avance.tsx`, `vacio.tsx`, `ayuda.tsx`, `selector.tsx`, `index.ts` (que reexporta todo) y `presentacion.test.tsx`.

**Interfaces que produce** (props mínimas; se aceptan `className` y los atributos nativos):
```ts
Boton({ variante: "primario" | "secundario" | "peligro", icono?: LucideIcon, children, ...button })
BotonIcono({ icono: LucideIcon, etiqueta: string, peligro?: boolean, ...button })
Etiqueta({ tono: "celeste" | "coral" | "ambar" | "verde" | "piedra", children })
Tarjeta({ titulo?: ReactNode, punto?: "verde" | "coral" | "ambar" | "celeste", acciones?: ReactNode, children })
Avatar({ nombre: string })
PuntosAsistencia({ estados: ("P" | "T" | "A" | null)[] })
Resumen({ items: { valor: string; leyenda: string; tono: "verde" | "ambar" | "coral" }[] })
BarraAvance({ actual: number; total: number; leyenda: string })
Vacio({ icono: LucideIcon, titulo: string, texto: string, accion?: ReactNode })
Ayuda({ resumen: string, children })   // <details> nativo con «Más info»
Selector(props de <select>)            // ancho w-full en celular, sm:w-auto sm:min-w-[220px] sm:max-w-[320px]
```

- [ ] **Paso 1: pruebas** (`renderToStaticMarkup`):
  - `BotonIcono` pone `aria-label` y `title` con el mismo texto, y no usa `fo-btn`.
  - Con `peligro`, lleva el color `--doc-peligro`.
  - `BotonIcono` es de 40 px en celular y 30 px desde `sm` (clases `size-10 sm:size-[30px]`).
  - `Avatar` muestra `"AG"`.
  - `PuntosAsistencia` dibuja un elemento por estado, con `aria-label` «Presente», «Tarde», «Ausente» o «Sin dato».
  - `Selector` contiene `sm:w-auto` y no contiene `sm:w-full`.
  - `Vacio` muestra el título y la acción.
  - `BarraAvance(4,12)` tiene `role="progressbar"` con `aria-valuenow="4"` y `aria-valuemax="12"`.
- [ ] **Paso 2:** comprobar que fallan.
- [ ] **Paso 3:** implementar según la maqueta `kit-cuaderno.html`, usando solo `var(--doc-*)`.
- [ ] **Paso 4:** comprobar que pasan, junto con `lib/design-system/botones-con-variante.test.ts`.
- [ ] **Paso 5:** commit.

### Tarea 3: Piezas interactivas: ConfirmarBorrado, MenuAcciones, Aviso, Pestanas

**Archivos:**
- Crear `components/docente/confirmar-borrado.tsx`, `menu-acciones.tsx`, `aviso.tsx` y `pestanas.tsx`, y la prueba `interactivos.test.tsx`.
- Modificar `app/(shell)/registro-docente/planificaciones/_componentes/boton-borrar.tsx`: mantiene la misma API (`etiqueta`, `pregunta`, `onConfirmar`, `pendiente`), y por dentro pasa a usar `BotonIcono` (cesto) + `ConfirmarBorrado`. Así sus usos actuales cambian solos.

**Interfaces que produce:**
```ts
ConfirmarBorrado({ abierto: boolean; titulo: string; detalle?: string; pendiente?: boolean; onConfirmar(): void; onCancelar(): void })
// <dialog> nativo con showModal(); Escape = cancelar; el foco va a «Cancelar» al abrir.
MenuAcciones({ etiqueta?: string /* "Más acciones" */; items: { texto: string; icono?: LucideIcon; peligro?: boolean; onClick(): void }[] })
// botón ⋯ (BotonIcono) + lista desplegable; se cierra con Escape y con un clic afuera.
AvisoProvider + useAviso(): { mostrar(texto: string, deshacer?: () => void): void } // 5 s, aria-live="polite"
Pestanas({ items: { href: string; texto: string; activa: boolean }[]; etiqueta: string }) // server-safe, <nav>, aria-current="page"
```

- [ ] **Paso 1: pruebas.**
  - `ConfirmarBorrado` abierto dibuja el título, el detalle, «Cancelar» y «Borrar».
  - El botón Borrar está `disabled` si `pendiente`.
  - `Pestanas` pone `aria-current="page"` solo en la activa.
  - `BotonBorrar` cerrado dibuja un botón con `aria-label` igual a `etiqueta`, y no dibuja la palabra suelta sin ícono.
- [ ] **Paso 2:** comprobar que fallan.
- [ ] **Paso 3:** implementar.
- [ ] **Paso 4:** comprobar que pasan, junto con las pruebas existentes de `app/(shell)/registro-docente`.
- [ ] **Paso 5:** commit.

### Tarea 4: ListaOrdenable con manija

**Archivos:** crear `components/docente/lista-ordenable.tsx` y su prueba.

**Interfaces:**
- Consume `posicionDestino` (tarea 1).
- Produce:
```ts
ListaOrdenable<T extends { id: string }>({
  items: T[];
  habilitada: boolean;                    // false: sin manija ni arrastre
  onMover(id: string, posicion: number): void;
  render(item: T, manija: ReactNode): ReactNode;
})
```
- Por dentro: `DndContext` con `PointerSensor` (distancia de activación de 6 px) y `KeyboardSensor` con `sortableKeyboardCoordinates`.
- La manija es un `button` con `aria-label="Arrastrar para reordenar"` y el ícono `GripVertical`.
- Al soltar: `const p = posicionDestino(ids, active.id, over?.id ?? null); if (p !== null) onMover(active.id, p)`.
- Mientras se espera al servidor, el orden se muestra de forma optimista (`arrayMove` local), y se vuelve atrás si el padre avisa un error volviendo a mandar `items`.

- [ ] **Paso 1: pruebas** (estáticas):
  - con `habilitada`, dibuja una manija por ítem con su `aria-label`;
  - sin `habilitada`, no dibuja ninguna;
  - la lógica de soltar ya está cubierta por la prueba de `posicionDestino`.
- [ ] **Paso 2:** comprobar que fallan.
- [ ] **Paso 3:** implementar.
- [ ] **Paso 4:** comprobar que pasan.
- [ ] **Paso 5:** commit.

### Tarea 5: Ficha de clase y cabecera de unidad

**Archivos:** crear `components/docente/ficha-clase.tsx`, `encabezado-unidad.tsx` y `planificacion.test.tsx`.

**Interfaces:**
```ts
FichaClase({ numero: number; titulo: string; subtitulo?: string; tipo: TipoClase; href?: string;
             manija?: ReactNode; acciones?: ReactNode })
EncabezadoUnidad({ numero: number; titulo: string; clases: number; descripcion?: string | null; acciones?: ReactNode })
```
- La franja izquierda y la etiqueta salen de `tipo`, según la tabla del spec. `CLASE` no lleva etiqueta.
- El título lleva `truncate` y `title={titulo}`.
- La cabecera usa el degradé de `#0f766e` a `#14b8a6`, con el texto blanco y la etiqueta «Unidad N · X clases» (singular «1 clase»).

- [ ] **Paso 1: pruebas.**
  - Con un título de 150 caracteres, el HTML tiene la clase `truncate` y `title` con el texto completo.
  - `tipo="TP"` muestra «TP» y `tipo="CLASE"` no muestra etiqueta.
  - `EncabezadoUnidad(clases=1)` dice «1 clase».
- [ ] **Paso 2:** comprobar que fallan.
- [ ] **Paso 3:** implementar.
- [ ] **Paso 4:** comprobar que pasan.
- [ ] **Paso 5:** commit.

### Tarea 6: Pantallas de planificación

**Archivos (modificar):**
- `planificaciones/_componentes/editor-unidades.tsx`;
- `planificaciones/[pid]/page.tsx`;
- `planificaciones/page.tsx`;
- `planificaciones/_componentes/copiar-planificacion.tsx`, `borrar-planificacion.tsx`, `datos-planificacion.tsx`, `editor-clase.tsx`, `materiales.tsx`;
- `planificaciones/[pid]/clases/[cid]/page.tsx`;
- `planificaciones/[pid]/publicar/*`.

Todas viven bajo `app/(shell)/registro-docente/`.

**Consume:** tareas 1 a 5. Acciones de hoy, sin cambiarlas: `moverUnidadAction(pid, unidadId, posicion)`, `moverClaseAction(pid, claseId, { unidadId, posicion })`, `duplicarClaseAction`, `borrarClaseAction` y `borrarUnidadAction`.

**Cambios:**
- **Unidad:**
  - `EncabezadoUnidad` con Editar (lápiz) y ⋯ («Borrar unidad», con confirmación).
  - Las unidades se reordenan con `ListaOrdenable`.
- **Clase:**
  - `FichaClase` dentro de una `ListaOrdenable` por unidad;
  - Duplicar (`Copy`) y Borrar (cesto) como `BotonIcono`;
  - ⋯ con «Mover a otra unidad…», que abre un submenú con las otras unidades y llama a `moverClaseAction` con `posicion` igual a la cantidad de clases de la unidad destino, o sea al final;
  - al duplicar, `useAviso().mostrar("Clase duplicada")`.
- **Se borran** las flechas ↑ ↓, la constante `BTN` y el `<select>` «Mover a…». La regla de hoy de «pasar al borde de la unidad vecina» se reemplaza por el ⋯.
- **Unidad vacía:** muestra Vacío con «Agregar clase». Planificación sin unidades: muestra Vacío con «Agregar unidad».
- **Lista de planificaciones:**
  - tarjetas con materia, año, clases y cursos que la siguen;
  - «Nueva planificación» como `Boton` primario que despliega el formulario actual;
  - sin planificaciones, muestra Vacío («Todavía no hay planificaciones», «Armá la primera o copiá una de la biblioteca.»).
- **Cabecera:** «Publicar en la biblioteca» (`Upload`) y «Hacer una copia» (`Copy`) pasan a `Boton` secundario. El texto largo de la página pasa a `Ayuda`.

- [ ] **Paso 1: pruebas** en `planificaciones/_componentes/editor-unidades.test.tsx`, con `renderToStaticMarkup` y las acciones simuladas con `vi.mock`:
  - con `puedeEditar`, aparecen manijas, `aria-label="Duplicar"` y `aria-label="Borrar"`, y no aparece ni «↑» ni «↓» ni `<select`;
  - con `puedeEditar=false`, no aparecen manija, Duplicar, Borrar ni «Más acciones»;
  - una unidad sin clases muestra «Agregar clase» dentro de Vacío;
  - una clase con `tieneTp` muestra la etiqueta «TP».
- [ ] **Paso 2:** comprobar que fallan.
- [ ] **Paso 3:** implementar.
- [ ] **Paso 4:** comprobar que pasan, junto con todo `app/(shell)/registro-docente` y `lib/registro-docente`.
- [ ] **Paso 5:** commit.

### Tarea 7: Lectura de las últimas asistencias y del resumen del curso

**Archivos:** modificar `lib/registro-docente/servidor.ts` (o `asistencia.ts`, donde vivan las lecturas de asistencia) y su prueba.

**Produce:**
```ts
ultimasAsistencias(workspaceId: string, cursoId: string, n: number): Promise<Map<string /*estudianteId*/, ("P"|"T"|"A"|null)[]>>
// las n últimas clases con asistencia del curso, de la más vieja a la más nueva; null si no hay registro
resumenCurso(workspaceId: string, cursoId: string): Promise<{ asistenciaPct: number | null; cercaDelLimite: number }>
```
- Usa las tablas y los nombres de estado que ya existen. El builder lee `asistencia.ts` para ver cómo se guarda presente, tarde y ausente, y los mapea a `P`, `T` y `A`.
- Siempre filtra por `workspaceId`, igual que las otras lecturas.
- `cercaDelLimite` usa la función de la tarea 1 con el límite de faltas que ya calcula el padrón.

- [ ] **Paso 1: prueba** con el patrón de pruebas de `servidor` que haya en `lib/registro-docente` (prisma simulado):
  - con 3 clases y un estudiante P, A, T, devuelve `["P","A","T"]`;
  - con `n=6` y 3 clases, devuelve 3 elementos;
  - un curso sin clases da `asistenciaPct: null`.
- [ ] **Paso 2:** comprobar que falla.
- [ ] **Paso 3:** implementar.
- [ ] **Paso 4:** comprobar que pasa.
- [ ] **Paso 5:** commit.

### Tarea 8: Pantalla del curso: pestañas, resumen, planificación y padrón

**Archivos (modificar):**
- `_componentes/curso-nav.tsx`;
- `cursos/[id]/page.tsx`;
- `cursos/[id]/periodo/[clave]/page.tsx`;
- `planificaciones/_componentes/elegir-planificacion.tsx`;
- `_componentes/pegar-padron.tsx`;
- la página del estudiante, solo en el borrado del padrón (`cursos/[id]/estudiantes/[eid]/page.tsx`).

**Cambios:**
- **`CursoNav` pasa a usar `Pestanas`**, con: Padrón · Notas · Trimestres · Nota final · Reglas · Datos.
  - «Trimestres» lleva a `periodo/<clave del primer período>` y queda activa para cualquier período que no sea `FINAL`.
  - La página del período muestra arriba unas `Pestanas` chicas con los períodos (1.er, 2.º, 3.er…).
  - Se quita «Pasar lista ↗» de las pestañas.
  - La firma de `CursoNav` no cambia.
- **Cabecera del curso:** «Libro de temas» como `Boton` secundario y «Pasar lista» como `Boton` primario (`CalendarCheck`), que lleva a `/registro-docente/asistencia`.
- **`Resumen`:** «Asistencia del curso» (verde, `asistenciaPct %`, o «—» sin clases) y «Cerca del límite de faltas» (ámbar). Usa `resumenCurso` (tarea 7).
- **Tarjeta «Planificación que sigue el curso»:** `Selector` compacto + «Usar esta». Si hay avance, `BarraAvance` («Va por la clase N de M»).
- **Padrón:**
  - `Tarjeta` con `Avatar`, el nombre, la condición como `Etiqueta` (Regular en celeste; Libre u otras en ámbar), las faltas «x / y» (en coral y negrita si `cercaDelLimite`), `PuntosAsistencia` (últimas 6) y ⋯ con «Ver ficha» y «Borrar del padrón».
  - «Borrar del padrón» pide confirmación con el detalle de hoy, «sólo si se cargó por error».
  - Las columnas DNI, Condición y Últimas llevan `hidden sm:table-cell` (o su equivalente).
  - Se dejan de mostrar las columnas que hoy salen todas con «—».

- [ ] **Paso 1: pruebas** (estáticas, sobre `CursoNav` y una pieza de fila del padrón extraída a `cursos/[id]/fila-padron.tsx`):
  - hay 6 pestañas y no aparece «Pasar lista ↗»;
  - con `activa="periodo"` y `periodoActivo="T2"`, «Trimestres» lleva `aria-current`;
  - la fila con 13 de 15 faltas tiene el color coral;
  - la fila tiene `hidden sm:` en las columnas secundarias;
  - la fila sin permiso de gestión no muestra el ⋯.
- [ ] **Paso 2:** comprobar que fallan.
- [ ] **Paso 3:** implementar.
- [ ] **Paso 4:** comprobar que pasan.
- [ ] **Paso 5:** commit.

### Tarea 9: Pasar lista y marcar la clase

**Archivos (modificar):** `asistencia/page.tsx`, `asistencia/pasar-lista.tsx`, `cursos/[id]/clase/page.tsx` y `cursos/[id]/clase/marcar-clase.tsx`.

**Cambios:**
- Los botones de presente, tarde y ausente quedan con los colores de asistencia: P `#14b8a6`, T `#fbbf24`, A `#fb7185`, y el seleccionado relleno.
- Miden **44 px o más de alto** en el celular, y nunca menos que hoy.
- Un contador fijo arriba de la lista: «N de M cargados».
- Cada fila lleva el `Avatar`.
- Toda la lógica sin conexión (`cola-asistencia`) queda igual.

- [ ] **Paso 1: pruebas** sobre la fila de pasar lista:
  - los botones tienen `min-h-11` o más;
  - el seleccionado tiene `aria-pressed="true"`;
  - el contador dice «3 de 34 cargados».
  - Antes de cambiar nada, el builder anota el alto actual de los botones en el informe, para comparar.
- [ ] **Paso 2:** comprobar que fallan.
- [ ] **Paso 3:** implementar.
- [ ] **Paso 4:** comprobar que pasan, junto con las pruebas de `cola-asistencia` y `asistencia`.
- [ ] **Paso 5:** commit.

### Tarea 10: Notas y períodos

**Archivos (modificar):** `cursos/[id]/notas/page.tsx`, `cursos/[id]/notas/planilla.tsx`, `cursos/[id]/periodo/[clave]/tabla.tsx` y `_componentes/avisos.tsx`.

**Cambios:**
- Las tablas pasan al estilo del kit: encabezado en mayúscula chica gris, filas con separador punteado y `Avatar`.
- Cada nota se colorea con la escala de las reglas que ya usa el módulo (`lib/registro-docente/notas.ts` / `reglas.ts`): aprobada en verde agua, en riesgo en ámbar y desaprobada en coral.
- El builder usa la función de aprobación que ya existe. No se inventa un umbral.
- «Bajar planilla» va con el ícono `Download`.

- [ ] **Paso 1: prueba:** una celda con una nota desaprobada según las reglas de ejemplo de los tests existentes tiene la clase coral, y una aprobada tiene la clase verde.
- [ ] **Paso 2:** comprobar que falla.
- [ ] **Paso 3:** implementar.
- [ ] **Paso 4:** comprobar que pasa.
- [ ] **Paso 5:** commit.

### Tarea 11: Biblioteca, inicio, escuelas, estudiante, libro de temas, reglas y datos

**Archivos (modificar):**
- `biblioteca/page.tsx`, `biblioteca/[vid]/page.tsx`, `biblioteca/enlace/[token]/page.tsx` y `biblioteca/_componentes/*.tsx`;
- `page.tsx`, `escuelas/[id]/page.tsx`, `cursos/[id]/estudiantes/[eid]/page.tsx`;
- `cursos/[id]/libro-de-temas/*`, `cursos/[id]/reglas/page.tsx`, `cursos/[id]/datos/page.tsx`;
- `_componentes/reglas-editor.tsx`.

**Cambios:**
- `Tarjeta` y filas con hover.
- «Copiar a mi cuenta» (`CopyPlus`) y «Copiar enlace» (`Link`) como `Boton`. Al copiar el enlace, `useAviso` con «Enlace copiado».
- En el inicio, cada escuela es una `Tarjeta` y sus cursos, filas con el año y la cantidad de estudiantes en una `Etiqueta`.
- Los textos de ayuda largos pasan a `Ayuda`.
- Las listas vacías usan `Vacio`.
- `libro-de-temas/imprimir.tsx` **no se toca**: es para imprimir.

- [ ] **Paso 1: prueba:**
  - la página de la biblioteca sin versiones muestra Vacío;
  - `EnlaceParaCopiar` tiene un `aria-label` o texto «Copiar enlace» y el ícono.
- [ ] **Paso 2:** comprobar que falla.
- [ ] **Paso 3:** implementar.
- [ ] **Paso 4:** comprobar que pasan todas las pruebas del módulo.
- [ ] **Paso 5:** commit.

### Tarea 12: Menú del espacio solo docente

**Archivos:**
- Crear `lib/registro-docente/espacio-docente.ts` y su prueba.
- Crear `lib/shell/items-institucion.ts`, que extrae de `shell-nav.tsx` la lista de ítems de la sección Institución sin cambiar su contenido ni sus condiciones.
- Crear `app/(shell)/registro-docente/configuracion/page.tsx`.
- Modificar `lib/modules/submodules.ts` (bloque `REGISTRO_DOCENTE`), `components/shell/shell-nav.tsx`, `components/shell/shell-sidebar.tsx` (solo para pasar la prop), `components/shell/shell-frame.tsx` y `components/shell/admin-shell.tsx`.

**Produce:**
```ts
export const MODULOS_COMPATIBLES_CON_DOCENTE: readonly string[] = ["website"];
export function esEspacioSoloDocente(levels: ModuleLevels): boolean;
// true si REGISTRO_DOCENTE_MODULE_KEY tiene VIEW o más y todo otro módulo con nivel distinto de NONE
// está en MODULOS_COMPATIBLES_CON_DOCENTE.
```
- `website` es compatible porque el espacio de Belén (`ws_belen_docente`) tiene encendidos solamente `registro-docente` y `website`. «Presencia pública» sigue en su menú porque es su sitio profebelen.com.ar.
- **`submodules.ts`:** después de «Pasar lista», agregar «Planificaciones» (`/registro-docente/planificaciones`, ícono `NotebookPen`, `requiresManage:false`, `activeMatch:"under"`) y «Biblioteca» (`/registro-docente/biblioteca`, ícono `Library`, `requiresManage:false`, `activeMatch:"under"`).
  - «Escuelas y cursos» tiene `activeMatch:"rest"`. El builder verifica que ya no se marque activa en Planificaciones ni en Biblioteca, y lo cubre con una prueba de `activeMatch`, siguiendo el patrón existente en `lib/modules`.
  - Esto también suma esas dos tarjetas al inicio del workspace para todos los que tienen el módulo, y es lo buscado.
- **`shell-nav.tsx`**, con la prop nueva `soloDocente?: boolean` (por defecto `false`): si es verdadera, la sección Institución se reemplaza por una sección sin título con un único ítem «Configuración» (`Settings`, `/registro-docente/configuracion`), y solo si `canManageWorkspaceSettings`. «Plataforma» no se toca: solo la ven los super admins.
- **`/registro-docente/configuracion`:** una grilla de `Tarjeta`s con ícono, título y descripción, generada desde `items-institucion.ts` con las mismas condiciones de permiso. Sin permiso de configuración, redirige a `/registro-docente`.
- **`shell-frame.tsx`:** la prop nueva `navFija?: boolean`. Si es verdadera, en `md:` la barra lateral usa `md:sticky md:top-0 md:h-screen md:overflow-y-auto` en lugar de `md:static md:overflow-visible`. Si es falsa, queda idéntico a hoy.
- **`admin-shell.tsx`:** calcula `const soloDocente = esEspacioSoloDocente(levels)` y lo pasa como `navFija` y `soloDocente`.

- [ ] **Paso 1: pruebas.**
  - `esEspacioSoloDocente`:
    - con `registro-docente` en MANAGE y `website` en MANAGE, el resto en NONE, da `true`;
    - si además `sales` está en VIEW, da `false`;
    - con `registro-docente` en NONE, da `false`.
  - `submodulesFor(REGISTRO_DOCENTE…)` incluye las cuatro rutas, en el orden: Escuelas y cursos, Pasar lista, Planificaciones, Biblioteca.
  - Igualdad de `items-institucion`: la lista que produce, con permisos completos, tiene las mismas `href` que la sección Institución de hoy, en el mismo orden. El builder copia las `href` actuales en la prueba antes de extraer.
- [ ] **Paso 2:** comprobar que fallan.
- [ ] **Paso 3:** implementar.
- [ ] **Paso 4:** comprobar que pasan, junto con todas las pruebas de `components/shell` y `lib/modules`.
- [ ] **Paso 5:** commit.

### Tarea 13: Verificación final

- [ ] Correr vitest de `lib/registro-docente`, `app/(shell)/registro-docente`, `components/docente`, `components/shell`, `lib/modules` y `lib/design-system`. Todo en verde.
- [ ] `grep -rn "↑\|↓\|fo-btn" "app/(shell)/registro-docente" components/docente` no debe devolver usos en pantallas del módulo, salvo los que justifique el informe.
- [ ] `git diff origin/main --stat -- . ':!app/(shell)/registro-docente' ':!components/docente' ':!lib/registro-docente' ':!docs'` muestra solo los archivos del shell y de los módulos que nombra la tarea 12.
- [ ] La prueba visual (escritorio y 375 px) la hace el controlador después, en la vista previa del PR o en producción con la cuenta de Daniel. No forma parte de esta tarea.
