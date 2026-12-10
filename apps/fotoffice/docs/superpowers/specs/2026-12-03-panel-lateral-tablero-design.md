# Panel lateral en el tablero de Consultas (y de Proyectos)

Aprobado por Daniel el 03/12/2026.

## Para qué

Daniel pidió que «al hacer click [en una consulta] se abra una ventana emergente, en un lateral
deslizándose, pero sin irse a otra web». Hoy tocar una tarjeta del tablero lleva a otra página y
se pierde el tablero de vista. Lo usan Sabi y Cami en el mostrador y Daniel para el seguimiento.

## Objetivos

- Tocar el nombre de una tarjeta abre, a la derecha, un panel que entra deslizándose con la
  consulta completa (todo lo que se puede hacer en su página: datos, tareas, notas,
  presupuestos, mensajes, tarjeta del cliente).
- El tablero queda visible y se sigue usando; tocar otra tarjeta cambia el panel.
- Se conservan los filtros (circuito, responsable, «Sólo vencidas»).
- Dirección compartible: `/consultas?…&ver=<id>` abre el tablero con el panel abierto.
- Franja arriba con «Abrir completa» y «Cerrar»; Esc también cierra.
- En el teléfono el panel ocupa toda la pantalla.
- Lo mismo en el tablero de Proyectos (usa el mismo componente de tablero).

## Fuera de alcance

- La vista de lista de Consultas (`/consultas/lista`) y las demás pantallas: etapas siguientes.
- Cambiar qué muestra la página de la consulta o del proyecto.

## Formas consideradas

1. **Elegida:** el servidor dibuja el panel dentro de la misma página del tablero, leyendo
   `?ver=<id>`, y reusa la página de la consulta en modo incrustado (el patrón de la ficha del
   cliente 360, `?vista=ficha`). Reusa lo que existe y el link compartido abre el panel. Costo:
   abrir una consulta vuelve a cargar también el tablero.
2. Rutas interceptadas de Next.js (`@panel/(.)[id]`): un poco más rápida, pero el link
   compartido abre la página completa y cambia la estructura de carpetas (más riesgo).
3. Rehacer la consulta como componente cliente para el panel: duplica todo; descartada.

## Cómo

- Nueva vista `?vista=panel` en las páginas de consulta y de proyecto: sin «Volver a…», título
  `h2`, todo en una columna (el panel es angosto aunque la pantalla sea ancha). En la consulta,
  a diferencia de `vista=ficha`, la tarjeta del cliente se muestra (arriba).
- Cada tarjeta del tablero sabe el id de su consulta/proyecto (`sujetoId`) y enlaza a la misma
  pantalla del tablero con sus filtros y `ver=<id>`; la tarjeta abierta se marca.
- Cambiar un filtro cierra el panel (los filtros arman la dirección de cero).
- Una consulta inexistente en `ver` da la página de «no encontrado», igual que hoy en la ficha
  del cliente (decisión del constructor: no vale la pena una lectura extra para evitarlo).
