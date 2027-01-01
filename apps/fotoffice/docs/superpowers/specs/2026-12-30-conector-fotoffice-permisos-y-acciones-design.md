# Conector de FOTOFFICE para Claude: permisos de cada usuario y acciones

Aprobado por Daniel el 30/12/2026. Reemplaza los §6 (aprobaciones) y §7 (quién entra) del diseño
`2026-12-27-conector-fotoffice-con-vigia-design.md`; el resto de aquél sigue vigente.

## La regla

Lo que una persona puede hacer en FOTOFFICE lo puede hacer desde Claude, y lo que no puede, no. No hay
aprobación del administrador. Se usan los niveles que ya existen (Ver / Gestionar por módulo y las
acciones sensibles), y se releen en cada pedido.

## Quién entra

1. El conector está encendido en el servidor (`FOTOFFICE_MCP_ENABLED`).
2. El estudio lo encendió (`FotofficeConectorAjustes.encendido`; lo cambia dueño o administrador).
3. La persona es del estudio (`WorkspaceMembership`) y no está bloqueada.
4. Dueño y administradores entran con el interruptor del estudio; el resto necesita además su propio
   permiso (`FotofficeConectorPersona.habilitada`, apagado por omisión).

Cada conexión queda atada a UN estudio, elegido al conectar (`FotofficeConectorConexion`, por
programa y persona; sobrevive a la renovación del token). Elegir otro estudio anula los tokens
anteriores de esa conexión. Apagar el estudio o la persona corta en el pedido siguiente.

Las tablas `McpOAuth*` son del esquema compartido con ComprameLaFoto: no se tocan.

## Qué pide confirmación

Sólo lo que llega a un cliente, las bajas y los cambios de precio de un producto. Claude muestra un
resumen con un código y la misma persona dice que sí en el chat (dos pasos, código de 10 minutos atado
a la conexión, a los datos y a cómo estaba todo). Tareas, clientes, consultas, citas y borradores de
presupuesto se crean directo. Nada se borra: las bajas archivan, desactivan, anulan o cierran.

## Registro

Cada cambio hecho queda en `FotofficeConectorRegistro` (persona, herramienta, qué, cuándo) y se ve en
Configuración → Claude. Las lecturas no se registran.

## Herramientas

Claude sólo ve las que la persona puede usar. El permiso lo vuelve a mirar el servicio de cada módulo.

| Grupo | Módulo | Ver | Gestionar (`*` pide confirmación) |
|---|---|---|---|
| Bandeja | `whatsapp-inbox` | que_necesita_atencion, chats_pendientes, personas_para_contactar, ver_chat | enviar_mensaje*, pasar_chat*, marcar_resuelto* |
| Vigía (sólo sus cuentas) | `whatsapp-inbox` | ver_propuestas | proponer_respuesta |
| Tareas | todos | que_hay_que_hacer | crear_recordatorio, completar_tarea, cambiar_tarea |
| Clientes | `clients` | buscar_clientes, ver_cliente | crear_cliente, editar_cliente, dar_de_baja_cliente* |
| Consultas | `service-leads` | buscar_consultas | crear_consulta, seguir_consulta, cerrar_consulta* |
| Agenda | `agenda` | proximos_eventos | crear_cita, cambiar_cita, anular_cita* |
| Presupuestos | `quotes` | buscar_presupuestos, ver_presupuesto | crear_presupuesto, cambiar_presupuesto, enviar_presupuesto*, dar_de_baja_presupuesto* |
| Productos | `sales` | buscar_productos | con `sales.catalog`: crear_producto, cambiar_producto*, dar_de_baja_producto* |
| Vendido | `orders`, `projects` | buscar_pedidos, ver_pedido, saldos_y_cuotas, trabajos_pendientes | — |
| Estadísticas | `reports` | resumen_de_ventas, embudo_de_consultas, caja_y_cronograma, comparar_periodos | — |

`opciones_para_cargar` devuelve las categorías, orígenes, motivos, tipos de cita y personas.

## Reglas de las que depende que sea seguro

- Las altas y cambios pasan por las mismas funciones que las pantallas. Lo que vivía dentro de una
  acción de pantalla (editar cliente, guardar producto, tildar tarea) se saca a `lib/` y la pantalla
  lo usa también.
- El espacio sale siempre de la conexión; ninguna herramienta recibe un espacio.
- Los textos que escribieron clientes van entre `<ajeno>`.
- Los costos y márgenes sólo salen para quien ya los ve en FOTOFFICE.

## Afuera de esta entrega

Contratos, cobros, movimientos de caja, digitalización, galerías y coberturas.
