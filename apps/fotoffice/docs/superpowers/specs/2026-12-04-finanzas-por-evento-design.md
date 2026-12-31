# Finanzas › Por evento (etapa A)

Pedido de Daniel (04/12/2026): «más que módulo de cobranza, que sea módulo de Finanzas, donde muestre todo lo de eventos: ingresos y egresos por evento», y «que también se vea en el pedido del evento». Boceto aprobado en la conversación.

## Qué cambia

1. **Informes pasa a llamarse Finanzas** (menú, título del resumen, nombre del módulo). Las direcciones siguen en `/informes` para no romper enlaces. La pestaña «Tablero» pasa a «Resumen».
2. **Nueva pestaña «Por evento»** (`/informes/eventos`):
   - Vista «Por mes» (por la fecha del evento, con flechas de mes) y vista «Con algo por cobrar o pagar» (cualquier fecha).
   - Cuatro números: vendido (y cobrado), costos (y pagado), ganancia prevista (con % de lo vendido) y vencido sin cobrar (o lo que falta cobrar).
   - Una fila por evento: evento, fecha, cliente, N°, vendido, costos, ganancia y lo que falta cobrar/pagar (rojo si está vencido). La fila se abre ahí mismo con «Entra y sale».
3. **Bloque «Entra y sale del evento» en la ficha del pedido**, debajo del resumen, para quien ve costos. Es el mismo componente que en Por evento:
   - Entra: cada cuota (seña, cuota N de M, pago único) con «cobrada / venció el dd/mm / vence el dd/mm».
   - Sale: cada cuenta a pagar con proveedor y «pagado / venció / vence / sin fecha».
   - Ganancia prevista (vendido − costos) y ganancia hasta hoy (cobrado − pagado).
   - En una entrega de mostrador sólo aparece si tiene costos cargados.

## Reglas

- Evento = pedido con fecha de evento, no cancelado, que no es entrega del mostrador (`esFechaDeEntrega`).
- Datos: los que ya existen (cuotas e imputaciones del pedido, `FotofficeCuentaPagar`). No hay tablas nuevas ni SQL.
- Permisos: la pantalla usa `requireInformes` (ver dinero); el bloque de la ficha, `detalle.veCostos`. «Abrir el pedido» sólo con Ver en Pedidos.
- Cálculo puro en `lib/informes/por-evento.ts` (centavos enteros), con pruebas.

## Etapa B (después)

Cronograma semanal de cobros y pagos, «Por cobrar» con todas las cuotas, «Por cliente», recordatorios el día del vencimiento y después, y botón de recordatorio por WhatsApp con el link de pago.
