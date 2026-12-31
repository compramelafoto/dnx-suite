# FOTOFFICE · Design system docente «Cuaderno cálido»

Fecha: 17/12/2026 · Módulo: `registro-docente` (perfil escolar) · Estado: estilo aprobado en maquetas; documento pendiente de aprobación.

## Por qué

Daniel pidió que la parte educativa de FOTOFFICE «empiece a verse con una mejor UX/UI»: hoy es «muy mala», con fallas básicas. Entre ellas:

- el botón de borrar es la palabra «Borrar» y no un cesto rojo;
- «Duplicar» no tiene ícono;
- las clases se reordenan con flechas de texto;
- falta color y falta sombra para separar secciones;
- los menús de selección son demasiado anchos.

Lo usa una docente real, Belén (`ws_belen_docente`). Además, FOTOFFICE se va a ofrecer a otros docentes (ver los PDF de precios y funciones). La pantalla tiene que verse profesional y moderna, minimalista y con identidad.

**Cómo se ve que salió bien:** una docente abre la planificación o el curso y entiende de un vistazo qué es cada cosa y qué puede hacer, sin leer los textos de ayuda.

## Qué se encontró (análisis del 17/12 sobre `origin/main` y la cuenta de Belén)

1. Hay unos 50 archivos en `app/(shell)/registro-docente`, sin un solo ícono. El resto de FOTOFFICE usa `lucide-react` (unos 220 archivos).
2. Todos los botones son de texto: «Borrar», «Duplicar», «Editar», «Hacer una copia», «Borrar del padrón (sólo si se cargó por error)».
3. Las flechas ↑ ↓ para reordenar son caracteres de texto (`planificaciones/[pid]`, unidades y clases).
4. En cada clase, el `<select>` «Mover a…» ocupa todo el ancho y aprieta el título a una columna angosta (se parte en 4 líneas). Hay 84 `w-full` y 15 `<select>`.
5. Todo es blanco sobre gris con la misma `fo-card`. No se distingue una unidad de sus clases.
6. No hay color por tipo de contenido ni por estado.
7. El menú lateral muestra a la docente secciones que no son suyas (Cobros, Proveedores, Circuitos, Migración desde Alboom…). Al bajar la página, además, el menú se corta.
8. El padrón es una tabla plana de texto, con columnas llenas de «—».
9. El curso tiene 9 pestañas iguales y de poco contraste.
10. Los textos de ayuda son largos y grises, y van arriba de cada pantalla.
11. Las pantallas vacías no traen guía.

## Metas

- Un design system propio de lo docente, llamado **«Cuaderno cálido»** (estilo B de las maquetas): tokens + componentes reutilizables.
- Aplicarlo a **todas** las pantallas del módulo `registro-docente` que hoy están en `origin/main`.
- Menú lateral reducido a lo docente en los espacios que son solo docentes.
- Arrastrar para reordenar, íconos en las acciones, confirmación al borrar y menús compactos.

## Lo que no se busca

- No se rediseña el resto de FOTOFFICE (socios, ventas, coberturas, etc.).
- No hay modo oscuro.
- No se cambia qué hace cada pantalla: mismos datos, mismas acciones y mismas reglas. Solo cambian la forma y el orden visual.
- No se tocan aún las pantallas de las etapas 2 y 3 (TP y corrección automática), que viven en los PR 1403 y 1405 sin fusionar. Se adaptan después, cuando entren a `main`.

## Lo que sería un fracaso aunque «funcione»

- Que pasar lista en el celular, en el aula, quede más lento o con botones más chicos. Belén lo usa parada y con una mano.
- Que se rompa o cambie de aspecto cualquier pantalla de otro módulo.
- Que se pierda una acción que existía, aunque quede escondida en un menú ⋯ que nadie encuentra. Las acciones frecuentes quedan a la vista.
- Que haga falta instalar una librería nueva: ya pasó que una dependencia rompiera otras apps del monorepo.

## Restricciones

- Next.js de esta versión (leer `node_modules/next/dist/docs` antes de escribir código), Tailwind 4 y las variables `--fo-*` de `app/globals.css`.
- **Sin dependencias nuevas.** Para los íconos se usa `lucide-react` (ya instalado). Para arrastrar se usan `@dnd-kit/core`, `@dnd-kit/sortable` y `@dnd-kit/utilities` (ya instalados).
- Tiene que seguir pasando el test `lib/design-system/botones-con-variante.test.ts`: todo `fo-btn` lleva su variante. Los botones nuevos del kit no usan `fo-btn` suelto.
- Todo en español; terminología del proyecto («Borrar», no «Eliminar», tal como ya está en pantalla).
- Datos de menores: el padrón muestra el nombre completo como hoy, porque es la docente quien lo ve. Las iniciales del círculo salen del nombre, no de otro dato.
- Accesible:
  - todo botón con solo ícono lleva `aria-label` y la descripción emergente con el mismo texto;
  - reordenar también funciona con el teclado (dnd-kit lo trae);
  - el contraste de texto es de 4.5:1 o más.
- Celular primero en Pasar lista y el padrón: los botones tocables miden 40×40 px o más.

## Enfoques considerados

- **A. Kit docente propio sobre la base de FOTOFFICE — ELEGIDO por Daniel.** Tokens y componentes nuevos que viven solo en el módulo docente, construidos con lo que ya hay (lucide, dnd-kit, variables `--fo-*`). No puede afectar a otros módulos y se aplica pantalla por pantalla.
- B. Rediseñar todo FOTOFFICE. Lo unifica todo, pero es mucho más grande y arrastra pantallas que hoy funcionan para Foto Positiva, DNX y otros.
- C. Traer una librería de componentes de afuera (shadcn, Radix, MUI). Se descartó: sería una dependencia nueva, con su propio lenguaje visual que pelea con el de FOTOFFICE.

Estilo visual: de tres maquetas (A Pizarra calma, B Cuaderno cálido, C Contraste moderno), Daniel eligió **B** y aprobó la maqueta completa del curso. Las maquetas están en `.superpowers/brainstorm/1060-1797485417/content/` (`estilo-docente.html`, `kit-cuaderno.html`).

## El diseño (decidido)

### Tokens

Son variables CSS con el prefijo `--doc-*`. Se definen bajo una clase contenedora `.fo-docente`, que se aplica en un `layout.tsx` nuevo de `app/(shell)/registro-docente/`. Así solo valen dentro del módulo.

| Rol | Valor |
|---|---|
| Fondo de página | `#fbf8f3` (crema) |
| Superficie (tarjetas) | `#ffffff` |
| Borde | `#efe7da`; borde de campo `#e7dfd2`; fondo de pestañas y barras `#f3ece1` |
| Texto | `#1f2937`; secundario `#78716c`; tenue `#a8a29e` |
| Primario (verde agua) | `#0f766e` (botones, activo); claro `#14b8a6`; suave `#ccfbf1` |
| Peligro (coral) | `#e11d48`; suave `#fff1f2`; acento `#fb7185` |
| Aviso (ámbar) | `#b45309`; claro `#fbbf24`; suave `#fef3c7` |
| Fondo del aviso (toast) | `#134e4a` (tomado de la maqueta aprobada) |
| Información (celeste) | `#0369a1`; suave `#e0f2fe` |
| Texto de botón secundario | `#44403c` (tomado de la maqueta aprobada) |
| Piedra (etiqueta neutra) | `#57534e`; suave `#f5f5f4` (tomados de la maqueta aprobada) |
| Etiqueta de TP (coral suave) | `--doc-tp` `#be123c`; suave `--doc-tp-suave` `#ffe4e6` |
| Radios | tarjeta 18 px · campo y botón 10 px · etiqueta 999 px |
| Sombras | tarjeta: solo borde; diálogo: `0 20px 50px -12px rgba(0,0,0,.25)`; pestaña activa: `0 1px 3px rgba(0,0,0,.08)` |
| Separador de filas | línea punteada `1px dashed #efe7da` |

**Colores por tipo de contenido.** Se usan en la franja izquierda de la clase y en su etiqueta:

| Tipo | Franja | Etiqueta |
|---|---|---|
| Clase (sin tarea ni TP) | `#14b8a6` | sin etiqueta |
| Tarea (`tarea` cargada) | `#14b8a6` | celeste «Tarea» |
| TP (`tpModelo` cargado, gana sobre tarea) | `#fb7185` | coral suave `#ffe4e6` / `#be123c` «TP» |

*Decisión mía:* el tipo se **deduce** de los campos que ya tiene `DocentePlanClase` (`tpModelo`, `tarea`); no se agrega ningún campo. «Evaluación» no existe en el modelo, así que no lleva color por ahora.

**Asistencia.** Presente `#14b8a6`, tarde `#fbbf24`, ausente `#fb7185`, sin dato `#e7dfd2`.

### Componentes

Van en `components/docente/`, en un archivo por pieza.

- **BotonIcono:** botón cuadrado de 30 px en escritorio y 40 px en el celular, con un ícono de lucide. Lleva `aria-label` y el atributo `title` con el mismo texto como descripción emergente (*decisión mía:* el proyecto no tiene componente de tooltip y no se agrega uno). Variantes: neutro y peligro (cesto rojo sobre fondo coral suave).
- **Boton:** botón con texto e ícono opcional. Variantes: primario (verde agua), secundario (blanco con borde) y peligro.
- **ConfirmarBorrado:** diálogo con un ícono de cesto en un cuadrado coral. Lleva el título «¿Borrar …?», una frase que dice qué pasa con lo que depende de eso, y los botones Cancelar y Borrar. Parte de lo que ya hace `planificaciones/_componentes/boton-borrar.tsx` (confirmación en pantalla) y lo generaliza a todo borrado del módulo.
- **ListaOrdenable + Manija:** lista que se reordena arrastrando la manija ⋮⋮, con dnd-kit y soporte de teclado. Reemplaza a las flechas ↑ ↓. Al soltar llama a las mismas acciones de servidor de hoy, con su contrato actual de **posición destino**: `moverClaseAction(pid, claseId, {unidadId, posicion})` y `moverUnidadAction(pid, unidadId, posicion)`. *Decisión mía:* se arrastra **dentro de la misma lista** (clases dentro de su unidad, unidades entre sí); pasar una clase a otra unidad se hace desde el ⋯ «Mover a otra unidad».
- **MenuAcciones (⋯):** menú chico por fila para las acciones poco usadas: «Mover a otra unidad», «Borrar del padrón», etc. Reemplaza al `<select>` «Mover a…» a todo el ancho.
- **Selector:** `<select>` con estilo propio y ancho según el contenido (220 a 320 px en escritorio); en el celular ocupa todo el ancho. Prohibido `w-full` en escritorio salvo dentro de formularios de una columna.
- **Tarjeta:** contenedor blanco con borde y radio de 18 px. El encabezado lleva un punto de color de sección, un título y acciones a la derecha.
- **EncabezadoUnidad:** cabecera de unidad con degradé verde agua (`#0f766e` → `#14b8a6`), una etiqueta chica «Unidad N · X clases» y el título en blanco.
- **FichaClase:** fila-ficha de la clase con:
  - la franja de color del tipo;
  - el número grande;
  - el título en una línea, recortado con «…» y completo al pasar el mouse;
  - el subtítulo;
  - la etiqueta del tipo;
  - Duplicar, Borrar y ⋯ a la derecha.
- **Pestanas:** barra con fondo `#f3ece1`, con la pestaña activa en blanco y verde agua. Si no entra a lo ancho, se desplaza de costado.
- **Etiqueta:** pastilla de color para tipos y estados (Regular, Libre, Tarea, TP…).
- **Avatar:** círculo con las iniciales, con un color fijo según el nombre (siempre el mismo para la misma persona).
- **PuntosAsistencia:** de 4 a 6 cuadraditos con las últimas clases.
- **Resumen:** fila de 2 o 3 números grandes con su leyenda, cada uno con su color.
- **BarraAvance:** barra de progreso (por ejemplo, «Va por la clase 4 de 12»).
- **Vacio:** recuadro de borde punteado con un ícono, un título, una frase y un botón primario.
- **Aviso:** mensaje que aparece abajo, oscuro (`#134e4a`), con un tilde y un «Deshacer» opcional. Dura 5 s.
- **Ayuda:** los textos de ayuda largos pasan a una línea corta, con un «Más info» que se puede abrir.

### Cambios por pantalla (orden de trabajo)

1. **Planificación (`planificaciones/[pid]`):**
   - EncabezadoUnidad + FichaClase + ListaOrdenable;
   - Duplicar y Borrar con íconos;
   - «Mover a otra unidad» va en el ⋯;
   - «Editar», «Borrar» y el orden de la unidad van en la cabecera, con íconos;
   - «Publicar en la biblioteca» y «Hacer una copia» quedan como Botones con ícono.
2. **Lista de planificaciones (`planificaciones`):** tarjetas con su resumen (materia, año, cantidad de clases, cursos que la siguen) y el formulario «Nueva planificación» plegado detrás de un botón primario. Cuando no hay ninguna, se muestra la pantalla Vacío.
3. **Curso (`cursos/[id]` y sus pestañas):**
   - Pestañas reducidas a Padrón · Notas · Trimestres · Nota final · Reglas · Datos. Trimestres junta 1.er, 2.º y 3.er con un selector interno; «Pasar lista» pasa a ser el botón primario de la cabecera.
   - Resumen arriba: asistencia del curso y estudiantes cerca del límite de faltas. «TP sin entregar» se agrega cuando entre la etapa 2.
   - Tarjeta de planificación con el Selector compacto y la BarraAvance.
   - Padrón con Avatar, la condición como Etiqueta, las faltas en rojo al llegar al 80 % del límite, PuntosAsistencia y el ⋯.
4. **Pasar lista (`asistencia`, `cursos/[id]/clase`):** botones grandes de presente, ausente y tarde con los colores de asistencia, pensados para el celular. Siempre se ve un contador «18 de 34 cargados».
5. **Notas y trimestres (`notas`, `periodo/[clave]`):** la tabla toma el estilo del kit y cada nota se colorea según la escala (aprobado, en riesgo o desaprobado, según las reglas de la escuela).
6. **Biblioteca (`biblioteca`, `[vid]`, `enlace/[token]`):** tarjetas, «Copiar a mi cuenta» y «Copiar enlace» con íconos, y aviso con tilde al copiar.
7. **Inicio, escuelas, estudiante, libro de temas, reglas y datos:** Tarjetas, filas con hover, «Borrar del padrón» en el ⋯ con ConfirmarBorrado, y pantallas vacías.
8. **Menú lateral (`components/shell/shell-nav.tsx`):** en un espacio **solo docente** (ver la regla abajo), el menú muestra solamente Inicio, Escuelas y cursos, Pasar lista, Planificaciones, Biblioteca y Configuración, con sus íconos («Mis datos» de la maqueta pasa a ser «Configuración»). Además se corrige que el menú se corte al bajar (queda fijo a la altura de la pantalla).

**Regla de «espacio solo docente».** *Decisión mía:* es un espacio que tiene encendido `registro-docente` y ninguno de los módulos comerciales o institucionales (socios, ventas, coberturas, caja, clientes, etc.). El sitio web (`website`) no cuenta: el espacio de Belén tiene encendidos solo `registro-docente` y `website` (verificado en producción el 17/12), y su sitio profebelen.com.ar sale de ahí, así que «Presencia pública» sigue en su menú. En los demás espacios, el menú queda como está.

*Decisiones mías sobre el menú:* «Planificaciones» y «Biblioteca» se agregan como ítems del módulo en `lib/modules/submodules.ts` (hoy solo están «Escuelas y cursos» y «Pasar lista»). «Inicio» es el `/workspace` que ya existe. El arreglo de que el menú se corte al bajar (vive en `components/shell/shell-frame.tsx`, compartido) se aplica **solo** en espacios solo docentes, para no cambiar a nadie más.

**Secciones «Institución» y «Plataforma»:** hoy aparecen por permisos de administración, no por módulo. **Decisión de Daniel (17/12):** en un espacio solo docente, las dos secciones se reemplazan por **un único ítem «Configuración»**, al final del menú. Lleva a una página que reúne, como tarjetas con ícono, los mismos destinos que hoy tienen esas secciones (Datos, Equipo, Integraciones, Módulos, etc.), con los mismos permisos. No se pierde ningún acceso: solo cambia dónde está. Cómo se arma esa página (nueva o reutilizando una existente) queda a criterio de quien construye.

## Lo que queda a criterio de quien construye

- El nombre exacto de cada archivo y la API interna de cada componente.
- Qué ícono de lucide va en cada acción, siempre que se entienda solo (cesto para borrar, dos hojas para duplicar, lápiz para editar).
- La animación al arrastrar y al abrir un diálogo, que debe ser corta (≤ 200 ms) y respetar `prefers-reduced-motion`.
- Cómo partir el trabajo en PR. Se sugiere uno por grupo de pantallas, en el orden de arriba.

## Cómo se prueba

- *Decisión mía:* sin dependencias nuevas de testing. Se sigue el patrón del proyecto (vitest en entorno `node`, `renderToStaticMarkup` para lo que se dibuja) y la lógica se separa en funciones puras que se prueban solas. Por ejemplo:
  - cálculo de la posición destino al soltar un arrastre;
  - tipo de clase deducido (TP gana sobre tarea);
  - color fijo del Avatar por nombre;
  - el umbral del 80 % de faltas;
  - que ConfirmarBorrado dibuja el título y los dos botones, y que el Selector no lleva `w-full` en escritorio.
- Los tests actuales del módulo siguen pasando (incluido `botones-con-variante`).
- Una prueba visual en el navegador, en escritorio y en celular (375 px), de cada pantalla tocada, con capturas para Daniel.
- No se corre el build completo ni el typecheck de todo el monorepo (regla del proyecto).
