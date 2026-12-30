# Conector de FOTOFFICE: de la venta a la entrega, y la administración

Pedido de Daniel (30/12/2026): «publica todo hasta ahora y luego hace todas las tandas», sobre la propuesta de tres tandas de esa misma conversación. Sigue a `2026-12-30-conector-fotoffice-permisos-y-acciones-design.md` (45 herramientas, publicado con el PR 1498), que manda en todo lo que acá no se repite.

## Para qué

El conector cubre la venta. Falta lo que viene después: cobrar, firmar, cubrir el evento, producir y entregar; y la administración del estudio.

## Reglas

1. **Mismos permisos que la pantalla equivalente.** Cada herramienta pide el módulo, el nivel y la acción fina que pide la web. Sin permiso, no se registra (o responde que no lo tiene, si depende del dato).
2. **Se usan los servicios que ya existen.** Si la lógica está adentro de una acción de pantalla, se extrae a `lib/` y la pantalla pasa a usarla, sin cambiarle el comportamiento.
3. **Dos pasos** (`enDosPasos`) para: dinero (cobros, pagos, gastos), contratos, facturas, todo lo que le llega a alguien de afuera o a un colaborador, bajas, cierres, publicar en el sitio, y precios. Lo demás, directo. `antes` incluye lo que cambia el resultado, para que el código no se reutilice.
4. **Nada se cobra ni se paga desde acá.** «Registrar» un cobro o un pago es anotar algo que ya pasó.
5. **Textos ajenos** entre marcas (`ajeno`). Listas con `limite` y `saltear`, avisando cuando se corta. Montos en pesos, fechas en hora argentina.
6. **Todo cambio** devuelve `hecho(...)`, que deja el registro.
7. **Pocas herramientas y claras:** se agrupa por lo que pide la persona, no por tabla.
8. No hay tablas nuevas.

## Queda afuera: sólo desde la pantalla

Anular facturas o cobros, devolver dinero, emitir el comprobante en ARCA (acá se prepara), borrar fotos, galerías o archivos, configuración, sueldos y valores de jornada, claves y permisos.

## Primera tanda

| Archivo | Herramientas |
|---|---|
| `pedidos.ts` | `crear_pedido` (del presupuesto aceptado o confirmado, con plan de cuotas), `registrar_cobro`, `cambiar_cuotas`, `cambiar_estado_pedido`, `enviar_mensaje_pedido` (recibo, recordatorio y demás plantillas) |
| `contratos.ts` | `buscar_contratos` (y quién no firmó), `crear_contrato`, `enviar_contrato` (o reenviar el enlace), `anular_contrato` |
| `trabajos.ts` | `ver_trabajo`, `mover_trabajo` (etapa), `anotar_en_trabajo`, `trabajos_trabados` (días sin moverse), `avisar_listo` |
| `galerias.ts` | `buscar_galerias` (y quién no eligió), `ver_galeria`, `crear_galeria` (vacía), `cambiar_galeria` (vencimiento, publicar), `enviar_galeria` (enlace o recordatorio) |
| `coberturas.ts` | `buscar_coberturas`, `ver_cobertura`, `quien_esta_libre`, `asignar_cobertura` |
| `compras.ts` | `deudas_con_proveedores`, `registrar_cuenta_a_pagar`, `registrar_pago_a_proveedor`, `stock_bajo` |
| `resumenes.ts` | `preparar_dia` («preparame el sábado»), `cerrar_trabajo` (qué falta), `resumen_de_la_semana`: sólo leen |

## Segunda tanda

| Archivo | Herramientas |
|---|---|
| `rentabilidad.ts` | `ganancia_por_evento`, `ganancia_por_producto`, `precios_viejos` |
| `oportunidades.ts` | `clientes_para_reactivar` (fechas importantes, sin comprar hace tiempo), `presupuestos_sin_respuesta` |
| `resenas.ts` | `buscar_resenas`, `pedir_resena`, `moderar_resena` |
| `campanas.ts` | `buscar_campanas`, `preparar_campana` (borrador), `enviar_campana` |
| `sitio.ts` | `buscar_notas_blog`, `escribir_nota_blog` (borrador), `publicar_nota_blog`, `buscar_portfolio`, `crear_trabajo_portfolio`, `visitas_del_sitio` |

## Tercera tanda

| Archivo | Herramientas |
|---|---|
| `facturacion.ts` | `buscar_facturas`, `preparar_factura`, `estado_monotributo` |
| `caja.ts` | `ver_caja`, `registrar_movimiento_caja` |
| `equipo.ts` | `ver_equipo` (horarios y carga), `comisiones` (las propias, o las de todos para quien administra) |
| `servicios.ts` | `buscar_digitalizaciones`, `ver_digitalizacion`, `buscar_impresiones` |
| `cursos.ts` | `buscar_cursos`, `inscriptos_del_curso`, `turnos_libres` |

La lista puede achicarse si al construir aparece que algo no tiene servicio detrás; en ese caso se anota acá.

## Pruebas

Como `lib/conector/herramientas/herramientas.test.ts`: servicios reales sobre la base en memoria, con envíos simulados. Por archivo: el camino feliz, sin permiso, otro estudio, confirmación repetida o vencida, y lo que cambia entre el resumen y el «sí».

## Publicación

Un PR por tanda. Revisión independiente antes de cada uno.

## Cambios al construir la tanda 1

- `cerrar_trabajo` pasó a llamarse `que_falta_para_cerrar`: no cierra nada, sólo revisa.
- Se sumó `agregar_cliente_a_galeria`: sin eso, una galería creada desde Claude no se podía mandar.
- El vencimiento de una galería no existe en FOTOFFICE: `cambiar_galeria` sólo cambia el nombre o publica.
- Los eventos propios se cubren con participantes del trabajo; el módulo Coberturas invita a socios de una institución. `asignar_cobertura` maneja los dos caminos, cada uno con su permiso.
- `registrar_cobro` manda el recibo automático si el estudio lo tiene encendido, igual que la pantalla; el resumen lo avisa.
- `crear_pedido` parte siempre de un presupuesto aceptado.
- Un pedido de mostrador guarda su día de entrega como fecha del evento, con la etiqueta «Entrega»: los resúmenes lo muestran aparte.

## Cambios al construir la tanda 2

- Se sumó `ver_nota_blog`, para leer una nota antes de cambiarla.
- `escribir_nota_blog` guarda un borrador en el momento; sobre una nota publicada o programada va en dos pasos.
- Una nota pendiente propuesta por el Periodista se publica sólo desde «Mi día», para no saltear a la persona responsable.
- `enviar_campana` respeta la aprobación de otra persona y no deja que alguien apruebe lo suyo con otra de sus cuentas.
- `pedir_resena` sale sólo por correo: por WhatsApp habría que mostrar el enlace personal del cliente.
- `precios_viejos` estima la antigüedad del precio: FOTOFFICE no guarda la fecha de cada cambio.

## Cambios al construir la tanda 3

- `preparar_factura` sólo lee y muestra qué se facturaría: en FOTOFFICE no hay una etapa de borrador, aparece recién si falla la emisión.
- `estado_monotributo` mide lo cobrado según Caja, igual que Informes; lo facturado va aparte.
- `ver_equipo` es de dueño y administradores. En `comisiones` cada persona ve sólo lo suyo; dueño y administradores, todo.
- Los nombres de los inscriptos a un curso los ven dueño y administradores; el resto, las cantidades.
