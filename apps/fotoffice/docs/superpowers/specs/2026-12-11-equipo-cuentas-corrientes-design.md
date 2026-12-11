# Equipo: cuentas corrientes (Eve en Lavalle, Cami y Sabi)

## Para qué existe

DNX Estudio abrió el punto de recepción **Lavalle 525**, en la casa de Eve (user 1123). Ahí Eve recibe
cassettes, DVD y CD, y **gana el 50 % de cada grabación**: no de los pendrives ni de los extras
(descarga extra, extensión, envío). La plata entra en la misma caja que la sucursal de Funes.

Daniel quiere controlar lo que se le debe a cada persona del equipo y liquidarlo con transparencia.
Eso incluye a Eve y también a Cami (997) y Sabi (995), que ganan el 10 % de los fotolibros y cobran
sueldo por los días trabajados.

**Regla de la deuda (Daniel, 11/12/2026):** la cuenta de una persona puede tener una **deuda pactada**
para cualquiera de los dos lados.
- Si **el estudio le debe a Eve**, Eve cobra el **100 %** de la grabación hasta que la deuda llegue a 0.
  Después vuelve al 50 %.
- Si **Eve le debe al estudio**, el estudio se queda con el **100 %** hasta que la deuda llegue a 0.

**Pago (Daniel):** al principio se le paga a Eve una vez por semana. Más adelante, del 1 al 10 de
cada mes, como a Cami y a Sabi. La cuenta no depende de la frecuencia: muestra lo pendiente desde el
último pago.

## Objetivos

1. Una **cuenta corriente por persona** que arrastra el saldo de un período al siguiente.
2. Que el **reparto del punto Lavalle** (50 %, solo grabaciones) se anote solo cuando el pedido
   queda cobrado entero, aplicando la regla de la deuda.
3. Que las **comisiones de fotolibros** de Cami y Sabi entren a la misma cuenta.
4. **Pagos y adelantos** que salen de la Caja como egreso «Sueldos» y quedan unidos a la persona.
   Incluye vincular un egreso que ya existe, como el adelanto de 300.000 $ de Cami del 20/10.
5. Que cada persona vea **su** cuenta («Mi cuenta») y el dueño vea todas.
6. **Etapa B:** el sueldo mensual de Cami y Sabi por días trabajados entra a la cuenta al cerrar la
   liquidación, según la sección 6 del diseño de Equipo del 21/10.

## No-objetivos

- No paga solo: registrar un pago es siempre una acción del dueño.
- No cambia cómo se cobra un pedido ni cómo se calcula la comisión que muestra el Cobrador.
- No hace recibos de sueldo legales.

## Anti-objetivos (fracasaría aunque funcione)

- Que un saldo ya pagado **cambie solo** porque alguien editó un pedido viejo. Lo anotado no se
  modifica: se corrige con otro movimiento a la vista.
- Que se anote dos veces el mismo trabajo o el mismo pago.
- Que una empleada vea la cuenta de otra.

## Enfoques considerados

- **A. Registro de movimientos fijos (elegido por Daniel).** Cada hecho se anota una vez, con su
  efecto. El saldo es la suma de lo anotado. Si un trabajo se anula, se anota una corrección.
- B. Calcular todo cada vez que se mira, como hoy las comisiones. Descartado: la regla de la deuda
  depende del orden de los trabajos, y una edición vieja cambiaría semanas ya pagadas.
- C. Cuenta de Eve aparte de la liquidación mensual. Descartado: Daniel quiere ver a todo el equipo igual.

## Cómo funciona

### Dos saldos por cuenta

Cada movimiento tiene dos importes, en centavos, positivos a favor de la persona:

- `aPagarMinor`: lo que hay que entregarle. **Saldo a pagar** = la suma. Positivo: el estudio le debe
  entregar. Negativo: cobró de más (adelanto).
- `deudaMinor`: la deuda pactada. **Deuda** = la suma. Positivo: el estudio le debe. Negativo: la
  persona le debe al estudio. Solo se mueve con el saldo inicial, los ajustes y el reparto del punto.

La deuda **no se paga con un pago de Caja**. Se cancela con el reparto, que es la regla de Daniel.
Si alguna vez quiere saldarla en efectivo, carga un ajuste de deuda y un pago.

### Reparto del punto (Eve)

Regla `FotofficeRepartoPunto`: punto, persona, porcentaje (50) y desde cuándo rige. Los productos que
cuentan son una lista elegible. **Sin elegir, rigen los de código `DIG-*`**: en DNX son Digitalización
de VHS, DVD, CD y casete de audio, a 12.000 $ cada uno. Los renglones de cargo (`cargo-*` u `origen`),
los pendrives y el resto quedan afuera.

Base = suma del neto de esos renglones (cantidad × precio unitario menos el descuento del renglón).
Si el total del pedido quedó por debajo de la suma de sus renglones por un descuento general, la base baja
en la misma proporción: se reparte lo que se cobró. Los recargos nunca la suben. Un renglón **sin
producto** cuyo nombre diga «digitaliz…» también cuenta, para que una carga a mano no la deje afuera
(decisión mía). Parte = redondeo de base × %. Resto = base − parte. Con D = deuda antes del trabajo:

| D | a pagar | deuda |
|---|---|---|
| D > 0 | parte + min(resto, D) | −min(resto, D) |
| D < 0 | parte − min(parte, −D) | +min(parte, −D) |
| D = 0 | parte | 0 |

Se anota cuando el pedido del punto queda **cobrado entero** (`cobradoEnteroEl`, con un peso de
tolerancia), con la fecha de ese cobro.

**Un solo corte para todo (decisión mía):** entra a la cuenta todo lo que quedó cobrado entero desde la
apertura de la cuenta, y desde que rige la regla en el caso del reparto, sin importar cuándo se creó el
pedido. Lo cobrado antes va en el saldo inicial. La deuda pactada solo se usa en las cuentas que tienen
reparto de punto. Para Cami y Sabi, lo que deban se carga como adelanto, porque baja lo que hay que
pagarles.

### Comisiones de fotolibros (Cami, Sabi)

Se anotan las comisiones que ya calcula `lib/comisiones` cuando tienen `ganadaEl`, desde la fecha en
que se abrió la cuenta. Lo anterior lo cubre el saldo inicial.

### Sincronización (la anotación automática)

`sincronizarCuenta(workspaceId, userId)` corre dentro de una transacción con un candado por cuenta
(`pg_advisory_xact_lock`):

1. Calcula lo que **debería** estar anotado: repartos del punto y comisiones ganadas.
2. Compara con lo anotado neto por origen (`origenRef`, por ejemplo `reparto:<pedidoId>` o
   `comision:PEDIDO:<id>`).
3. Si falta algo, lo anota en orden de fecha de cobro. El reparto usa la deuda del momento.
4. Si sobra porque se canceló el pedido o se anuló un cobro, anota la **contrapartida exacta** de lo
   anotado ("Corrección: el pedido N° … se anuló").
5. Si el pedido vuelve a quedar cobrado, se anota de nuevo con la deuda de ese momento.

Corre al abrir la cuenta o la lista de cuentas, y al final de cada cobro manual o de Mercado Pago (sin
romper el cobro si falla). Es idempotente: correrla dos veces no anota nada nuevo.

Las correcciones se anotan solas, pero a la vista: en rojo, con el motivo y el pedido. Lo que el
anti-objetivo prohíbe es que un saldo cambie **sin que se vea por qué** (decisión mía, para no
sumar una bandeja de aprobación).

Decisión mía: la sincronización de comisiones **sí** mira un cambio de importe. Si la base de un
pedido ya anotado cambió, anota la contrapartida y la nueva. Pasa lo mismo con el reparto.

### Pagos y adelantos

Desde la cuenta, «Registrar pago» o «Registrar adelanto» pide importe, caja (por ejemplo la de Funes),
medio y nota.
- Crea un **egreso** con `recordCashMovement` en la categoría «Sueldos» (la crea si falta), con
  `sourceModule "equipo-cuenta"` y `sourceRef` = id del movimiento.
- Crea el movimiento de la cuenta con `aPagarMinor` negativo y `cashMovementId`.
- Los dos nacen en la misma transacción.

«Vincular egreso existente» lista los egresos de «Sueldos» sin vincular de los últimos 90 días y anota
el movimiento con ese `cashMovementId` (único: un egreso no se vincula dos veces). Si el egreso se
revierte en la Caja, la sincronización anota la contrapartida.

### Saldo inicial y ajustes

El dueño carga:
- un **saldo inicial a pagar** (+/−);
- una **deuda pactada** inicial (+/−);
- **ajustes** en cualquiera de las dos, siempre con nota.

Nada se borra. «Anular» un movimiento manual anota su contrapartida.

### Etapa B: sueldo mensual (Cami y Sabi)

Liquidación del mes trabajado, según la sección 6 del diseño de Equipo:
- se pagan las jornadas asistidas, sacadas de la caja (`calcularJornada`);
- se usa el valor de la jornada vigente (`FotofficeEquipoValorJornada`);
- el sábado vale la proporción de sus horas;
- el feriado trabajado se paga al doble;
- las horas extra se pagan solo si el dueño las aprueba.

La liquidación trae **solo el sueldo y los premios**: las comisiones ya entraron solas a la cuenta.
Los adelantos y pagos se unen a la persona por `cashMovementId` en la cuenta. Eso reemplaza la tabla
«egreso → persona y mes» del diseño del 21/10. Se ve en borrador y al **cerrar** anota un movimiento `SUELDO` (`origenRef` `sueldo:<userId>:<AAAA-MM>`).
Una liquidación cerrada se puede reabrir: eso anota la contrapartida.

## Datos

- `FotofficeCuenta`: workspaceId, userId, abiertaDesde, activa. Única por (workspace, persona).
- `FotofficeCuentaMovimiento`: workspaceId, userId, fecha, tipo, aPagarMinor (Int), deudaMinor (Int),
  descripcion, origenRef (nullable), cashMovementId (nullable, único), anulaId (nullable),
  createdByUserId, createdAt.
  - Tipos: SALDO_INICIAL, AJUSTE, REPARTO_PUNTO, COMISION, SUELDO, PAGO, ADELANTO, CORRECCION.
  - Nunca se actualiza ni se borra.
- `FotofficeRepartoPunto`: workspaceId, puntoId, userId, porcentaje, desde, activa. Única por
  (workspace, punto).
- `FotofficeRepartoPuntoProducto`: workspaceId, puntoId, productId.
- Etapa B: `FotofficeLiquidacion` (userId, mes, estado, detalle JSON, totalMinor) y
  `FotofficeHoraExtraAprobada`.

Los importes van en Int de centavos: la regla del 100 % necesita cuentas exactas.

## Pantallas y permisos

- **Equipo → Cuentas** (dueño o admin, con `requireEquipo`):
  - la lista de personas con «a pagar», «deuda» y el último pago;
  - abrir una cuenta para cualquier miembro, aunque no tenga ficha de Equipo, como Eve;
  - configurar el reparto del punto.
- **Equipo → Cuentas → persona:** los dos saldos arriba y los movimientos con su detalle. Por ejemplo:
  «Pedido 2026-0123 · 2 × VHS · base 24.000 · 50 % = 12.000 · +12.000 a cuenta de la deuda».
  Abajo, los botones de pago, adelanto, vincular, ajuste y saldo inicial.
- **Mi cuenta** (`/mi-cuenta`): la persona ve solo la suya, sin botones. Aparece en el menú de cuenta
  si tiene cuenta abierta.

## Carga inicial en DNX (después del despliegue)

- Abrir cuentas a Eve (1123), Cami (997) y Sabi (995) desde el 01/12/2026, o la fecha que diga Daniel.
- Reparto del punto `punto_dnx_lavalle` para Eve al 50 %, desde la apertura.
- El adelanto de 300.000 $ de Cami del 20/10 **no se vincula solo**. Daniel decide si va en su saldo
  inicial o si se vincula el egreso, pero no las dos cosas.
- Daniel carga los saldos iniciales y la deuda de Eve (por ejemplo, 35.000 $ hacia el lado que corresponda).

## Lo que queda a criterio del constructor

- Nombres de archivos y componentes, y el diseño visual dentro del estilo de Equipo y Ventas.
- Paginar los movimientos si pasan de unos cientos.
