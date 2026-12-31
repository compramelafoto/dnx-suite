# Venta de fotos e impresiones desde las galerías — diseño

Fecha: 07/12/2026 · Estado: decisiones de Daniel tomadas, sin código.

## 1. Objetivo

Que el cliente de cualquier estudio pueda, desde su galería, **tocar un botón, elegir fotos, pedirlas impresas y
pagarlas**, y que la plataforma cobre **15 % de comisión** sin intervención manual. Que cualquier estudio lo pueda
encender **en un minuto** desde su espacio de trabajo.

## 2. Qué ya existe (no se rehace)

| Pieza | Dónde | Estado |
|---|---|---|
| Botón «Pedir copias impresas» en la galería | `app/galeria-cliente/[workspaceSlug]/[token]/imprimir` | En producción, sólo DNX en modo prueba, sin precios |
| Elegir tamaño, papel, cantidad, retiro o envío por km | `components/impresiones/pedido-cliente`, `lib/impresiones/envio` | En producción |
| Cobro con Mercado Pago del estudio (Checkout Pro, token del workspace) | `lib/impresiones/pago-servidor.ts` | Sin comisión de plataforma |
| Webhook → pedido PAGADO → un trabajo por laboratorio → cron recorta y manda ZIP | `/api/payments/mp/impresiones-webhook`, `/api/cron/impresiones` | En producción |
| Venta de fotos digitales extra en la galería | `lib/galerias/precios.ts`, `pago.ts`, `compras.ts` | En producción, sin comisión de plataforma |
| Comisión retenida por Mercado Pago (`marketplace_fee`) | cuotas, reservas, cursos, tienda | En producción (5 %) |
| Listas de precios de laboratorios y márgenes | Ventas → Costos y márgenes | En producción |

**Conclusión:** no se usa el motor de CLF. Las bases no comparten usuarios, CLF está hecho para eventos masivos
con marca de agua, y habría que subir las fotos dos veces. Sí se copian dos reglas de CLF: la comisión como
recargo y el laboratorio a elección del fotógrafo con margen.

## 3. Decisiones (07/12/2026)

1. **Qué fotos se imprimen.** Opción por galería «El cliente puede imprimir cualquier foto», **encendida por
   defecto**. Si el estudio la apaga, vale la regla de hoy (sólo las fotos cuyo original el cliente ya puede
   bajar: `idsImprimibles`). Sin marca de agua: el archivo va directo al laboratorio, nunca al cliente. Las
   galerías de tipo ÁLBUM siguen sin copias.
2. **Comisión 15 % como recargo, siempre, en toda venta de fotos de galería** (impresas y digitales).
   `fee = precio del estudio × 15 %`, `el cliente paga = precio × 1,15`, el estudio cobra su precio entero. Es la
   misma fórmula de CLF. El **envío no lleva recargo** (no es venta de fotos).
3. **DNX Estudio** paga igual que todos, a fines prácticos da lo mismo. Ver el riesgo del §9.1.
4. **Laboratorio a elección de cada estudio**, como en CLF: el suyo propio o uno del catálogo de la plataforma.

## 4. Experiencia del cliente

1. En la galería, botón fijo **«IMPRIMIR FOTOS»** (rectangular, borde fino, mayúsculas espaciadas, blanco y
   negro). Si el estudio vende digitales, al lado **«COMPRAR FOTOS»**.
2. Modo elegir: toca fotos (tilde verde) o «Elegir todas» / por sección. Usa los atajos de teclado que ya existen.
3. Pantalla de pedido (la de hoy): por foto, tamaño, papel y cantidad, con «aplicar a todas». **Aviso de
   calidad** cuando la foto no alcanza 300 ppp para el tamaño elegido (el cron no agranda).
4. Precios mostrados **ya con el 15 % incluido** (un solo número, más simple). El desglose queda en el
   comprobante del estudio y en la Caja.
5. Retiro o envío → Mercado Pago → vuelve a la página de seguimiento, con correo de confirmación.

## 5. Comisión automática

- Se usa el mismo mecanismo que cuotas y cursos: Checkout Pro con el token del estudio y
  `marketplaceFeeMinor`. Mercado Pago le deposita el 15 % a DNX y el resto al estudio **en la misma operación**;
  el dinero no pasa por DNX.
- Porcentaje en `lib/platform-fee` por módulo: `print-orders` y la venta de galerías con **1500 bps** por
  defecto, editable por workspace desde el panel admin (ya existe la pantalla).
- Cálculo en centavos enteros, precio base × bps por renglón, neto por resta (regla de `fee.ts`). El recargo se
  suma al precio, a diferencia de `splitByPlatformFee`, que lo descuenta: hace falta una función nueva
  `recargoPorComision(baseMinor, bps)` con sus pruebas.
- Se congela en el pedido: `platformFeeBps`, `platformFeeArs`, más `feeArs` y `netArs` de Mercado Pago, que ya
  existen. La Caja registra el total cobrado, la comisión de la plataforma, la de Mercado Pago y el neto.
- Sólo se ofrece la venta si el estudio cobra con Mercado Pago (como hoy). No hay pagos manuales en galerías:
  no se genera deuda.

## 6. Precios y laboratorios

Hoy los 9 tamaños de Configuración → Impresiones (`FotofficePrintSize`) tienen costo y precio sueltos que las
listas de proveedores no actualizan. Se cambia a:

- **Laboratorio por tamaño** (ya existe `proveedorId`). Al elegir laboratorio el estudio puede:
  - tomar uno del **catálogo de la plataforma** (sólo costos de lista profesional, nunca el margen de DNX), o
  - cargar el suyo (nombre + correo) y, si quiere, su lista con el flujo de «Listas de proveedores».
- **Costo** = el de la lista vigente del laboratorio para ese tamaño y papel (se vincula el tamaño con el
  producto o el renglón de la lista).
- **Precio** = costo × (1 + margen del estudio), con el redondeo de siempre (<$5.000 → $100, <$20.000 → $500,
  resto → $1.000, hacia arriba). Margen global sugerido, editable por tamaño, y precio fijo manual si lo quiere.
- Cuando entra una lista nueva del laboratorio, los precios se recalculan solos si el tamaño está «por margen»
  (no si tiene precio fijo), y el estudio ve el cambio antes de confirmarlo.
- Digitales: siguen con el precio por foto o por paquete de cada galería (`precios.ts`), más el recargo.

## 7. Activación rápida desde el workspace

Configuración → **«Vender fotos e impresiones»**, asistente de 3 pasos con su tilde de «listo»:

1. **Mercado Pago**: conectar (botón que ya existe).
2. **Laboratorio**: elegir del catálogo o cargar el propio; marcar retiro y/o envío.
3. **Precios**: aceptar los sugeridos (costo × margen) o ajustarlos.

Al terminar: interruptor general **encendido**, y todas las galerías (las nuevas y las existentes) muestran el
botón, salvo las que el estudio apague una por una. Si falta algo (Mercado Pago desconectado, laboratorio
inactivo), el botón desaparece solo y el panel avisa qué falta.

## 8. Etapas

| Etapa | Qué | Migración |
|---|---|---|
| **1. Encender en DNX** | Opción «imprimir cualquier foto» (columna en la galería, default true), botón visible en la galería, aviso de calidad, precios cargados en DNX, pedido real chico, salir del modo prueba | Sí, 1 columna |
| **2. Comisión 15 %** | `recargoPorComision`, `marketplaceFeeMinor` en impresiones y en digitales, columnas `platformFee*` en pedido y compra, Caja con desglose | Sí |
| **3. Precios y laboratorio a elección** | Tamaño vinculado a lista del laboratorio, margen, recálculo, catálogo de laboratorios de la plataforma | Sí |
| **4. Asistente de activación** | Pantalla de 3 pasos, interruptor general, avisos de lo que falta, encendido para todos los workspaces | No o mínima |
| 5. Más adelante | Marca «Impresiones por CompraMeLaFoto», fotoimanes, cuadros y fotolibro desde la selección, panel propio para laboratorios | — |

Cada etapa sale en su propio PR, directo a producción (no hay staging en FOTOFFICE), con las migraciones
aplicadas a mano y registradas antes de fusionar.

## 9. Riesgos y puntos a verificar

1. **DNX cobrándose a sí mismo.** La cuenta de cobro de DNX Estudio es la misma dueña de la aplicación de
   Mercado Pago; Mercado Pago puede rechazar un `marketplace_fee` en ese caso. Si pasa: para ese workspace el
   cliente paga igual el recargo, pero `marketplace_fee` va en 0 (todo queda en la misma cuenta).
2. **Fotos sin original en alta.** Los estudios que no son DNX guardan el original 30 días: pasado eso no hay
   archivo para imprimir y el botón tiene que desaparecer.
3. **ZIP grandes.** El cron corta a los 240 s entre trabajos; falta medir un pedido de ~100 fotos.
4. **Plan Base.** Si la venta queda dentro de los topes del plan gratis, definirlo en el diseño de planes
   (2026-10-28) antes de la etapa 4.
