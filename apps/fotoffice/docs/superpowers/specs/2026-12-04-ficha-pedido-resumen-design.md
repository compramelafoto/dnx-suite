# Ficha del pedido más clara (entrega 2 de Pedidos)

Aprobado por Daniel el 04/12/2026 («Sí, todos» a las 8 propuestas; boceto aprobado con «Sí, construila»).

## Qué cambia

1. **Resumen arriba** (`components/pedidos/resumen-pedido.tsx`, lógica pura en `lib/pedidos/resumen.ts`):
   qué compró, fecha de entrega o del evento («Hoy», «Mañana», atrasado en rojo), cobrado de total,
   falta cobrar (rojo si hay vencido) y el **próximo paso** con su botón:
   - cuota vencida → «Cobrar la cuota 2 de 2: venció el 28/11» + Registrar cobro;
   - trabajos abiertos → «Trabajo en producción: Grabado» + Ver los proyectos;
   - saldo sin vencer → «Cobrar …: vence el 10/12» + Registrar cobro;
   - todo cobrado y trabajos cerrados → «ya se puede cerrar» + **Marcar completado**.
   «Registrar cobro» vive siempre en el resumen (montado aunque no haya saldo) para que la vista
   del recibo no se pierda al saldar el pedido.
2. **Bloques vacíos plegados** (como la ficha 360, `Desplegable`): cobros, facturas, costos,
   checklist, contratantes, contratos, CompraMeLaFoto y citas, cuando no tienen nada. El historial
   va plegado con la cantidad de movimientos. Proyectos sube debajo del plan de cuotas.
3. **Textos**: en pedidos de mostrador (etiqueta «Entrega», o sin etiqueta ni cotización) dice
   «Fecha de entrega» y «Entrega y pago», sin repetir «Evento: Entrega». «Rubro de ingreso» sale
   una sola vez (en las acciones con Gestionar; en la tarjeta sólo para quien no gestiona). Las
   cuotas dicen «1 de 2».
4. **Marcar completado** en el resumen cuando el pedido está cobrado y entregado.

Funciona igual en la página completa, en el panel lateral (`?vista=panel`, resumen en 2 columnas)
y adentro de la ficha del cliente.
