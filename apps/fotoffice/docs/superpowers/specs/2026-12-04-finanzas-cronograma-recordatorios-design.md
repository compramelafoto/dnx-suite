# Finanzas › Cronograma y recordatorios (etapa B)

Pedido de Daniel (04/12/2026): «seguí con cronograma y recordatorios de pago, y recordatorios de pago a proveedores y gastos en general para cada evento. Necesito tener ordenadas mis finanzas». Continúa la etapa A (Por evento, PR 1258), con el boceto aprobado en la conversación.

## Qué cambia

1. **Pestaña «Cronograma»** (`/informes/cronograma`):
   - Agrupa lo que hay que cobrar (cuotas con saldo) y pagar (cuentas a pagar sin pagar) en «Atrasado», cada semana de lunes a domingo durante 8 semanas, y «Pagos sin fecha».
   - Cada grupo muestra lo que entra, lo que sale (con barras) y el neto. Al abrirlo aparece el detalle: cliente, evento y cuota, o concepto, proveedor y evento, con enlace al pedido.
   - Arriba hay tres totales: entra, sale y lo que queda.
   - En lo atrasado, un botón «Recordar por WhatsApp» por cliente.
2. **«Recordar por WhatsApp»** (también en Por evento): abre WhatsApp con un texto de recordatorio, el saldo y el enlace del pedido. Queda anotado en el historial del pedido. Requiere Gestionar en Pedidos.
3. **Aviso diario de pagos** (tarea `/api/cron/finanzas-pagos`, 8:05 de Buenos Aires):
   - Le llega un correo al dueño y a los administradores con lo que vence hoy y en los próximos 3 días.
   - Los lunes también incluye lo atrasado del último mes, y suma lo que deben los clientes en cuotas vencidas.
   - Solo sale si hay algo para avisar.
4. **Recordatorio automático de cuota vencida a clientes:**
   - En Configuración → Pedidos hay un campo nuevo: «Si no pagó, volver a avisar a los … días del vencimiento». Va de 1 a 60; vacío significa que no se avisa.
   - Sale una vez por cuota, con texto propio («venció la cuota… figura un saldo de…»), por la plantilla automática del recordatorio, que tiene que estar encendida.
   - Si la tarea no corrió algún día, recupera hasta 6 días hacia atrás.
5. **Datos viejos de Alboom:**
   - 375 de los 470 eventos vienen con el total en $ 0, así que «Vendido» toma la suma de las cuotas.
   - «Con algo por cobrar o pagar» y lo atrasado del cronograma miran el último año. Lo anterior se cuenta aparte, con un enlace para verlo.

## Base de datos

Migración `20270314090000_fotoffice_recordatorio_cuota_vencida` (idempotente):

- `FotofficePedidoAjustes.reminderAfterDays` (INT, CHECK 1–60, null).
- `FotofficeCuotaRecordatorio.kind` (ANTES | VENCIDA, por omisión ANTES).
- El índice único pasa a ser (cuotaId, dueDate, kind). El código anterior sigue funcionando porque inserta ANTES por omisión.

Se aplica en la base de producción **antes** de fusionar.

## Pendiente para decidir

Hay unos 300 costos de 2018 a 2024 (casi todos de Alboom) sin marcar como pagados, por unos $ 3,1 M. Si ya se pagaron, conviene marcarlos en bloque para que no aparezcan como deuda.
