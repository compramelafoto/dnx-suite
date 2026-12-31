# Lista de Pedidos más clara (entrega 1 de 2)

Aprobado por Daniel el 04/12/2026 («Sí, todos»), dentro del pedido «mejorar la UX y UI de todas
las pantallas… que sean más entendibles». La entrega 2 es la ficha del pedido.

## Para qué

En el mostrador (Sabi, Cami) y en el seguimiento (Daniel) la lista no dice qué hacer: casi todo
figura «En curso», la columna «Evento» muestra fechas de entrega y filtrar pide tres listas y
«Aplicar». Tocar un pedido saca de la lista.

## Qué cambia

```
[ Para entregar esta semana ] [ Con saldo ] [ Cuotas vencidas ] [ Todos ]

N°         Contacto   Para cuándo         Qué falta                       Total     Saldo
2026-0074  Nadia      10/12/2026 Entrega  En producción: Capturar video   $42.500   $21.250
                                          Falta cobrar $ 21.250
2026-0071  Celeste    Ayer · atrasado     Listo para cerrar               $4.500    $0
2026-0062  Marcela    30/11 · atrasado    Falta cobrar $ 45.000           $45.000   $45.000
```

1. **Panel lateral**: tocar una fila abre el pedido completo a la derecha (como Consultas), sin
   salir de la lista; ↑/↓ pasan al anterior o al siguiente, Esc cierra.
2. **«Qué falta»**, calculado con lo que ya existe (estado, saldo y los proyectos del pedido):
   - Cancelado → «Cancelado».
   - Con proyectos abiertos → «En producción: <etapa>» (o «N trabajos en producción»);
     todos los abiertos suspendidos → «Suspendido».
   - Sin proyectos abiertos y con saldo → «Falta cobrar $ X».
   - Abierto, sin saldo y con todos los proyectos cerrados → «Listo para cerrar».
   - Completado sin saldo → «Terminado»; completado con saldo → «Falta cobrar $ X».
   - Abierto, sin proyectos y sin saldo → «Sin trabajos cargados».
   - Si hay producción y además saldo, la segunda línea dice «Falta cobrar $ X».
   - Sin «Ver» en Proyectos (o módulo apagado) sólo se usa el dinero.
3. **«Para cuándo»** reemplaza «Evento»: la fecha («Hoy», «Mañana» o dd/mm/aaaa) y debajo qué es
   (entrega o el nombre del evento). En rojo «atrasado» si pasó y el pedido sigue abierto; en
   ámbar si es hoy.
4. **Botones rápidos** arriba: «Para entregar esta semana» (fecha de esta semana y sin terminar),
   «Con saldo», «Cuotas vencidas», «Todos». Los filtros de siempre siguen debajo.
   Filtros nuevos: «Para cuándo» (período sobre la fecha) y «Sin terminar» (confirmado o en curso).

«Estado», «Cobrado» y «Próximo vencimiento» pasan a secundarias (se esconden en pantallas chicas).

## Formas consideradas para el panel

1. **Elegida:** el motor de listas gana una opción `panelDeslizante`: el panel se dibuja encima,
   deslizándose desde la derecha (mismo componente que el tablero) y trae la página completa del
   pedido en `?vista=panel`. Las demás listas no cambian.
2. La vista rápida angosta (420 px) que ya tiene el motor, con un resumen: más simple, pero no
   deja cobrar ni ver todo; Daniel pidió poder «usar mejor esa ventana».

## Notas del constructor

- `eventDate` es DATE: el período se compara por día de calendario en UTC, no con la hora -03.
- El cálculo de proyectos va en una sola tanda por página (no una consulta por fila).
