# La pantalla de galería del voluntario

**Fecha:** 2026-12-10
**Extiende:** `docs/superpowers/specs/2026-12-09-galerias-accesos-design.md`
**Estado:** diseño corto, decidido por mí. Daniel pidió el 10/12 «hacé la pantalla
de galería del voluntario» y tiene dicho que no le lleve decisiones de diseño para
elegir entre opciones. Las decisiones mías discutibles están marcadas como tales.

---

## Por qué existe este documento

El diseño del 09/12 nombró tres públicos y dejó la tabla de permisos escrita para
los cuatro casos (gestor, voluntario asignado, voluntario, ONG). Lo que se
construyó sirvió a dos: el gestor y la ONG. El voluntario quedó sin pantalla, y
no por olvido: el panel de la galería se monta dentro de la ficha de la cobertura,
que pide nivel del módulo de coberturas, y **el voluntario no tiene nivel del
módulo**. Es socio de la institución, no parte del equipo que la administra. Su
casa es el portal, que es otro árbol de permisos.

Así que esto no es terminar algo a medias: es la pantalla que faltaba, en el único
lugar donde el voluntario puede entrar.

---

## Lo que el diseño anterior ya decidió, y acá no se vuelve a discutir

- El voluntario ve el listado de las coberturas donde tiene una asignación
  aceptada, con su galería.
- Ve las galerías de **las demás coberturas de su institución, en cualquier
  estado**, sin poder editarlas. Lo decidió Daniel el 09/12: «los voluntarios sólo
  pueden editar los álbumes que tienen asignados, pero pueden ver todos». Incluye
  las que están en revisión: el padrón es gente de confianza y ver el trabajo de
  los demás es parte de cómo aprenden.
- Nunca entra a SmugMug.
- Baja una foto suelta. La tabla de permisos ya le da `descargarFoto` y
  `descargarTodo`.

---

## Decisiones de esta etapa

### 1. Dónde vive: sección propia del portal, no dentro de la asignación

`/portal/coberturas/galerias` (el listado) y
`/portal/coberturas/galerias/[deliverableId]` (el visor). El listado del portal
gana un bloque que lleva ahí.

*Por qué no colgarla de la ficha de la asignación:* el voluntario ve TODAS las
galerías de su institución, no sólo las suyas. Colgadas de la asignación, las
demás no tendrían dónde vivir, y un voluntario que nunca fue asignado —alguien
que recién entró al padrón— no vería ninguna.

### 2. La puerta: el cerrojo del portal, no el del módulo

El mismo que el resto del portal de coberturas: sesión, `loadPortalContext`
(ficha de socio activa), módulo encendido para esa institución y
`perfilHabilitado(perfil)`. Sin perfil de colaborador activo no hay nada que
mirar, y se lo decimos con una línea amable en vez de una lista vacía.

**Esto arregla un hueco real, no sólo agrega una pantalla.** La ruta que sirve una
foto suelta (`/api/coberturas/galeria/[id]/foto/[key]`) usa hoy
`requireCoveragesViewer()`, que pide nivel del módulo: a un voluntario del portal
lo manda al tablero con un 307 en vez de darle la foto. Sin el tercer camino, la
pantalla mostraría fotos que no se pueden bajar.

### 3. Qué público es cada uno

`VOLUNTARIO_ASIGNADO` si tiene una asignación `ACEPTADA` o `CONFIRMADA` en esa
cobertura; `VOLUNTARIO` en cualquier otro caso. Lo decide un módulo puro, sin base
ni red, para que se pruebe solo.

### 4. Qué ve, y en qué orden

**El listado**, dos grupos:

1. **«Las tuyas»** — las coberturas con asignación aceptada que tienen galería.
   Van primero porque son su trabajo.
2. **«Las del resto»** — las demás de la institución, las más nuevas primero,
   20 por página.

Cada renglón: el evento, la fecha, la ciudad y el estado de la entrega en
palabras. Sin miniatura: traerla obligaría a pedirle a SmugMug un álbum por
renglón, y 20 renglones son 20 pedidos para dibujar una lista.

**El visor:** la grilla paginada, el título del álbum, el estado, y bajar una
foto. Nada de administrar, ni de elegir tamaño, ni del acceso de la ONG.

### 5. Qué NO hace, a propósito

- **No sube fotos.** Es la etapa 3 del diseño de SmugMug, sin construir.
- **No marca «lista para la ONG» ni «que la revise el gestor».** Eso cambia el
  estado de la entrega, y en FOTOFFICE todavía no hay ninguna pantalla que lo
  haga, para nadie. Inventar acá la primera —y sólo para el voluntario— sería
  decidir de paso cómo funciona la revisión entera. Queda anotado como lo que
  sigue.
- **No muestra quién bajó qué.** El registro de descargas contesta «¿bajó las
  fotos la organización?»; las del equipo no se registran, y eso no cambia.

---

## Lo que se reusa tal cual

- `lib/coverages/galeria-permisos.ts` — la tabla, ya tiene los cuatro públicos.
- `lib/coverages/galeria-vista.ts` — `vistaDeGaleria`, que decide qué se dibuja.
- `components/coberturas/galeria/grilla.tsx` — la grilla y el visor de una foto.
- `lib/coverages/galeria-descarga.ts` — `rutasDeDescarga` y `descargarFoto`.

Nada de eso se toca. La pantalla nueva es una vista más de las mismas reglas: si
alguna vez cambian, cambian en un solo lugar para los cuatro públicos.

---

## Aislamiento

Las consultas nuevas filtran por institución en el `where`, nunca en un `if`
posterior. `app/portal/coberturas` ya es una de las zonas que barre el guardia
`lib/coverages/aislamiento.test.ts`, así que una consulta sin `workspaceId` ahí
rompe las pruebas sola.

El `deliverableId` viene de la dirección: la lectura del visor filtra por la
institución de la ficha de socio, así que pegar el id de una entrega de otra
institución no muestra nada.

---

## Riesgos

| Riesgo | Qué hacer |
|---|---|
| Una institución con 580 coberturas hace lento el listado | Paginado de 20 y sin miniaturas: una sola consulta por página |
| El voluntario ve un evento delicado que el gestor no quería mostrar | Es la decisión de Daniel del 09/12, escrita arriba. Si cambia, el filtro va en el listado y en el visor, no en la pantalla |
| El álbum todavía no está emparejado | `vistaDeGaleria` ya devuelve `SOLO_ENLACE` con una línea que lo explica |
