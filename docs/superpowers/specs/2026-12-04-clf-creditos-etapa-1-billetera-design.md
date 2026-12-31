# CLF: sistema de créditos — etapa 1, la billetera

Fecha: 2026-12-04 · Estado: borrador para revisar con el dueño · App: `apps/compramelafoto`
Relacionado: `docs/superpowers/specs/2026-11-04-clf-cobro-internacional-saldo-prepago-design.md`
(el saldo prepago internacional, ya en piloto).

## 1. Para qué

Los fotógrafos de CompraMeLaFoto (CLF) van a tener **una billetera de créditos** para pagar
servicios internos de la plataforma: primero las campañas de correo de remarketing (etapa 2), la
comisión de las ventas internacionales (ya existe en piloto) y, más adelante, otros servicios
(destacar álbumes, avisos por WhatsApp, búsqueda por cara extra, etc.).

Los créditos se consiguen **comprándolos** o **ganándolos** (referidos, premios, compensaciones).
**Nunca se convierten en dinero.**

Esta etapa construye sólo la billetera: dónde se guardan los créditos, cómo se compran, cómo se
ganan, cómo se gastan y qué ve el fotógrafo. Las campañas de correo son la etapa 2; sus reglas se
dejan escritas en la sección 9 para no perderlas.

## 2. Decisiones del dueño (2026-12-04)

1. **Moneda según el país del fotógrafo:**
   - Argentina → la billetera es en **pesos argentinos (ARS)**.
   - Cualquier otro país → la billetera es en **dólares (USD)**.
   - Fotógrafos sin país cargado → se tratan como argentinos (igual que hoy).
2. **Las plantillas de correo que ya funcionan siguen gratis** (avisos de álbum, recordatorios,
   correos automáticos). Se cobran sólo los correos nuevos de **remarketing y promociones** que
   decide mandar el fotógrafo.
3. **Fotógrafos del exterior: crédito inicial de 25 USD** (el adelanto que ya existe en el piloto).
   Vende sin haber cargado nada, y el crédito se recupera con su primera recarga. Avisos por
   correo cuando se está quedando sin crédito.
4. **Referidos entre países:** un fotógrafo argentino que recomienda a uno del exterior gana
   créditos. Se convierten de dólares a pesos con la cotización del momento y **se van usando solos
   para pagar la comisión de sus propias ventas**.

## 3. Lo que NO se hace en esta etapa

- No se envían campañas de correo (etapa 2) ni se construye la bandeja de respuestas (etapa 3).
- No se cambia cómo cobra Argentina: Mercado Pago con `marketplace_fee` queda igual.
- **No hay retiro de créditos en dinero** ni transferencias entre usuarios. Nunca.
- Los clientes finales (compradores de fotos) no tienen créditos. Sólo fotógrafos y organizadores.
- No se convierte automáticamente la billetera si un fotógrafo cambia de país (lo hace un
  administrador, con un ajuste).

## 4. Lo que haría fracasar esto aunque "funcione"

- Que una venta argentina cambie de precio, comisión, reparto o correos.
- Que los créditos se puedan sacar como dinero por algún camino (eso convertiría a DNX en una
  billetera virtual regulada por el Banco Central).
- Que el fotógrafo no entienda por qué se le descontó algo.
- Tener **dos saldos distintos** para lo mismo (el del piloto internacional y uno nuevo).
- Que un fotógrafo abra varias cuentas para usar varias veces el margen inicial o los regalos.

## 5. Cómo es hoy (puntos de partida en el código)

**Saldo internacional en dólares (piloto, ya construido):**
- Tabla `ClfIntlWalletMovement` (libro de movimientos en centavos de USD; tipos `ADVANCE`,
  `TOPUP`, `ADVANCE_REPAID`, `COMMISSION`, `ADJUSTMENT`).
- Reglas en `lib/international/wallet.ts` y montos en `lib/international/pilot.ts`: comisión 15 %,
  **adelanto de 25 USD** que se cobra en la primera recarga, recarga mínima 10 USD, aviso a los 5 USD.
- Recarga por PayPal de DNX: `lib/international/topup-service.ts`, `paypal-dnx.ts`,
  `app/api/fotografo/saldo-internacional/*`.
- Cotizaciones diarias: `ClfFxRate`, `lib/international/fx*.ts`, cron `intl-fx-rates`.
- Pantalla del fotógrafo: `components/fotografo/SaldoInternacionalSection.tsx`. Ajuste del
  administrador: `app/admin/clf-internacional/AjusteSaldoForm.tsx`.

**Saldo de referidos en pesos (Argentina, en producción):**
- `ReferralEarning` guarda lo que gana cada referidor (en pesos enteros, aunque el campo se llame
  `*Cents`).
- **Ya se descuenta solo de la comisión de sus ventas:** al armar el cobro,
  `applyAndPersistSellerReferralDiscount` (`lib/referral/referral-marketplace-fee.ts`) baja el
  `marketplace_fee` hasta donde alcance el saldo, y al confirmarse el pago
  `consumeReferralEarningsForDiscount` marca esas ganancias como usadas.
- **Además se puede pedir en dinero** por CBU (`ReferralPayoutRequest`,
  `app/api/referrals/me/request-payout`). Esto choca con la regla "los créditos no se cobran"
  (ver 7.4).

**Correo masivo:** `EmailCampaign` / `EmailSend`, cola en `lib/email-marketing/`, hoy sólo para
el administrador. El fotógrafo ya tiene una pantalla de clientes: `app/fotografo/clientes`.

## 6. Cómo funciona

### 6.1 Una billetera, dos "bolsillos"

Cada fotógrafo tiene **una** billetera, en **una** moneda (ARS o USD según 2.1). Por dentro se
separa el origen de cada crédito, porque tienen reglas distintas:

| Bolsillo | De dónde sale | Vence | Para qué se usa |
|---|---|---|---|
| **Comprados** | Lo que el fotógrafo paga | No vence | Servicios y comisiones |
| **Ganados** | Referidos, premios, bonos, compensaciones | Puede vencer (por defecto 12 meses) | Servicios y comisiones |

En pantalla el fotógrafo ve **un solo número** ("Tus créditos: $ 18.500") y, al tocarlo, el
detalle por bolsillo y los movimientos.

**Orden de uso:** primero se gastan los **ganados** que vencen antes, después los comprados.
Así el fotógrafo no pierde créditos por vencimiento.

### 6.2 El libro de movimientos

Se reemplaza el libro del piloto por uno general (tabla nueva, por ejemplo `ClfCreditMovement`):

- `userId`, `currency` (`ARS` | `USD`), `amountMinor` (centavos; en ARS también centavos, para no
  heredar la confusión de `*Cents` que son pesos).
- `bucket` (`PURCHASED` | `EARNED`), `type` (ver abajo), `expiresAt` (sólo ganados).
- Referencias: `orderId`, `externalRef` (pago de Mercado Pago o PayPal), `serviceRef` (por
  ejemplo, la campaña de correo), datos de cotización congelados si hubo conversión.
- `note`, `createdByUserId`, `createdAt`.

Tipos: `PURCHASE` (compra), `CREDIT_LINE_OPEN` (margen inicial), `COMMISSION` (comisión
internacional), `SERVICE` (pago de un servicio), `REFERRAL` (ganancia por referido), `BONUS`,
`COMPENSATION`, `EXPIRATION` (vencimiento), `REFUND` (devolución de una compra), `ADJUSTMENT`.

El saldo es la suma de los movimientos. **Nada se edita**: los errores se corrigen con un ajuste.
Igual que el piloto, sólo se agregan tablas y columnas; nada se renombra ni se borra.

**Migración del piloto:** los movimientos de `ClfIntlWalletMovement` (hoy, un solo fotógrafo) se
copian una vez a la tabla nueva y la vieja queda congelada como respaldo.

### 6.3 Crédito inicial de 25 USD para fotógrafos del exterior (decisión del dueño: se mantiene)

Se mantiene el **adelanto de 25 USD** que ya funciona en el piloto (`ADVANCE_USD_CENTS`): el
fotógrafo arranca con 25 USD prestados, sus primeras comisiones los van usando y la primera recarga
cobra lo que debe del adelanto más lo que elija cargar. Es lo mismo que un margen de 25 USD, y no
hay que cambiar código. Se da una sola vez por cuenta de cobro, no por usuario de CLF.

Fotógrafos argentinos: no lo necesitan (la comisión la cobra Mercado Pago en cada venta).

**Avisos por correo y en el panel (exterior):**
1. Cuando el saldo baja de **5 USD** (ya existe): "Te estás quedando sin créditos".
2. Cuando llega a 0 y se pausan las ventas: "Tus ventas están pausadas. Recargá para
   reactivarlas".

Cada aviso se manda una sola vez por cruce (no todos los días), con un botón directo a recargar.

### 6.4 Comprar créditos

| País del fotógrafo | Medio | Factura |
|---|---|---|
| Argentina | Mercado Pago, a la cuenta de DNX (sin reparto) | A o B |
| Resto | PayPal, a la cuenta de DNX (lo que ya existe en el piloto) | E |

- Montos sugeridos fijos por moneda, que define el administrador (por ejemplo 10, 25 y 50 USD; en
  pesos, montos redondos equivalentes). **No se recalculan cada día**: el precio en pesos lo fija
  el administrador y lo cambia cuando quiere.
- Mínimo por compra: 10 USD o su equivalente redondeado en pesos (para que la comisión fija de
  PayPal y Mercado Pago no se coma la compra).
- Cada compra confirmada crea un movimiento `PURCHASE` y dispara la factura (por ahora, aviso al
  administrador para emitirla; automatizarla queda para después).
- **Arrepentimiento:** dentro de los 10 días, si esos créditos no se usaron, se devuelve el pago
  completo (movimiento `REFUND`). Después de eso, no hay devolución en dinero.

### 6.5 Ganar créditos

- **Referidos** (ver 6.6).
- **Bonos** que carga el administrador o una regla automática (primer álbum, primeras ventas,
  sorteos, embajadores): bolsillo ganados, con vencimiento.
- **Compensaciones** por fallas de la plataforma, en lugar de devolver dinero.

### 6.6 Referidos, también entre países

La regla de cuánto se gana no cambia (el 50 % de la comisión efectiva durante el año de la
atribución). Cambia dónde se acredita:

| Referidor | Venta del referido | Se acredita en | Conversión |
|---|---|---|---|
| Argentino | Argentina | Pesos (como hoy, `ReferralEarning`) | — |
| Argentino | Exterior | Pesos | USD → ARS, dólar oficial Banco Nación **comprador** del momento |
| Exterior | Exterior | Dólares | moneda local → USD, regla 6.8 bis del diseño internacional |
| Exterior | Argentina | Dólares | ARS → USD, oficial Banco Nación **vendedor** |

La cotización usada queda guardada en el movimiento y nunca se recalcula.

**Cómo se recupera el crédito del referidor argentino:** ya funciona así. Su saldo de referidos
**baja el `marketplace_fee` de sus propias ventas** hasta donde alcance; el cliente paga lo mismo
y el fotógrafo recibe más. **No hace falta cambiar la receta del cobro.** Para la venta
internacional sólo hay que hacer que esa ganancia se acredite como `ReferralEarning` en pesos
(etapa 6 del diseño internacional, todavía no construida).

Ejemplo: Juan (Argentina) ganó el equivalente a 100 USD por referir a una fotógrafa de México. Con
un dólar comprador de $ 1.000, son $ 100.000 en créditos. Si Juan vende una foto a $ 10.000 con
comisión del 10 %, la comisión es $ 1.000: el cliente paga $ 11.000, a DNX le llegan $ 0 y Juan
recibe $ 11.000. Le quedan $ 99.000 de créditos. Así hasta agotarlos.

**Fotógrafo del exterior:** los créditos de referido entran a su billetera en dólares y pagan sus
comisiones igual que una recarga.

### 6.7 Gastar créditos

- **Comisión internacional:** igual que hoy en el piloto, al confirmarse cada venta.
- **Comisión argentina:** con los créditos de referidos (lo que ya existe).
- **Servicios** (desde la etapa 2): cada servicio tiene un precio en ARS y otro en USD, en una tabla
  que define el administrador. Si no alcanza el saldo, el servicio no se compra (los servicios
  **no** usan el margen del 6.3, que es sólo para que no se corten las ventas).
- **Créditos comprados en Argentina y la comisión argentina:** por ahora **no** se usan para pagar
  la comisión argentina (Mercado Pago ya la cobra sola en cada venta). Se puede habilitar después.

### 6.8 Vencimiento

- Comprados: no vencen.
- Ganados: vencen a los 12 meses de acreditados (configurable). Aviso por correo 30 días antes.
  Una tarea diaria crea el movimiento `EXPIRATION` por lo que venció y no se usó.

### 6.9 Lo que ve el fotógrafo

Sección **"Mis créditos"** en su panel (reemplaza la de "Saldo internacional"):
- Saldo total, en su moneda, y el margen disponible si es del exterior.
- Botón "Comprar créditos".
- Detalle por bolsillo y próximos vencimientos.
- Lista de movimientos con texto claro ("Comisión venta #6273 · 500 MXN · −2,72 USD").
- Enlace a los términos y condiciones de los créditos.

### 6.10 Lo que ve el administrador

- Saldo, bolsillos, margen y movimientos de cada fotógrafo.
- Cargar bonos, compensaciones y ajustes, siempre con motivo.
- Cambiar el margen de un fotógrafo.
- Lista de compras de créditos pendientes de facturar.
- Totales: créditos vendidos sin usar (es dinero cobrado por un servicio todavía no prestado),
  créditos regalados vivos y margen usado sin recuperar.

## 7. Reglas legales que el sistema tiene que respetar

> Para revisar con el contador y, si hace falta, un abogado, antes de encender.

1. **No se retiran en dinero, no se transfieren, no se venden entre usuarios, no generan interés.**
   Son un servicio pagado por adelantado, como los créditos de publicidad de Meta o Google.
2. Se llaman **"créditos"**, nunca "pesos", "dólares" ni "dinero" (aunque se muestren con signo de
   moneda para que se entiendan).
3. **Factura por cada compra** (A o B en Argentina, E en el exterior).
4. **Términos y condiciones** propios, que el fotógrafo acepta al comprar por primera vez: qué
   son, que no se retiran, vencimiento de los ganados, arrepentimiento de 10 días, qué pasa si
   cierra la cuenta (los comprados sin usar se pueden devolver dentro del arrepentimiento; después
   se pierden), que los precios de los servicios pueden cambiar.
5. **El pago por CBU del saldo de referidos (`ReferralPayoutRequest`) contradice la regla 1.**
   Decidido por el dueño el 2026-12-04 (ver 7 bis): se reemplaza por el cobro dividido.
6. Contabilidad: los créditos comprados y no usados son un servicio que DNX todavía debe. El
   contador define cuándo se registra el ingreso (al venderlos o al usarlos).

## 7 bis. Referidos argentinos: cobro dividido o créditos (decisión del dueño, 2026-12-04)

**El cobro dividido es sólo para fotógrafos argentinos** (es de Mercado Pago Argentina). Los
referidores del exterior cobran siempre en créditos en dólares.

En Argentina, el referidor cobra de una de dos formas, según tenga o no el cobro dividido
(Split 1:N de Mercado Pago, consentimiento `ACTIVE`):

| Referidor | Cómo cobra su comisión |
|---|---|
| Con cobro dividido activo | **En dinero, en el momento de la venta**: Mercado Pago le manda su parte directo a su cuenta. No pasa por créditos ni por DNX. |
| Sin cobro dividido | **En créditos** (bolsillo ganados), que se descuentan solos de la comisión de sus propias ventas. |

- **Se deja de ofrecer el cobro por CBU para lo que se gane desde que se encienda la billetera.**
  Quien quiera seguir cobrando en dinero tiene que activar el cobro dividido.
- **Decisión del dueño (2026-12-04): todo lo ganado hasta ese día queda como está, cobrable por
  CBU.** No se pasa a créditos ni se toca. Sólo las ganancias nuevas van a créditos (o al cobro
  dividido). Al 04/12 son 9 personas con $ 341.264 pendientes en total.
- Esto es legal y simple: la plata del referidor nunca entra a la cuenta de DNX; Mercado Pago se
  la reparte directo. DNX factura sólo su parte.
- **Transición:** las solicitudes por CBU que ya están pendientes se pagan una última vez. Al
  04/12/2026 hay tres: Marcos Piaggio ($ 9.034, desde el 21/09), Ayelén Belozo ($ 18.075, desde el
  23/10) y Suan Chamorro ($ 326, desde el 07/11). El saldo que les quede sin pedir pasa a créditos
  o se cobra por el cobro dividido cuando lo activen. Aviso por correo con fecha de corte.
- **Saldos acumulados sin pedir (al 04/12/2026, más de $ 1.000):** Claudia Begala $ 175.114 (sin
  ventas desde el 29/06), Riscosa $ 79.668 (sin ventas desde el 19/06), Marcos Piaggio $ 55.964
  (nunca vendió), María Belén (cuenta 53) $ 16.875, Alejandro Gómez $ 4.533, Suan Chamorro $ 4.239,
  Jota Taboada $ 2.475, Ayelén Belozo $ 2.100. Quien no vende no puede usar créditos: para ellos el
  dueño decide caso por caso (pago final por transferencia o esperar al cobro dividido).
- **Depende del cobro dividido en producción:** hoy está en piloto (un álbum) y cobra sólo con
  tarjeta (Card Brick), sin dinero en cuenta de Mercado Pago. Cuando una venta no puede ir por cobro
  dividido (falta un consentimiento, o el comprador paga con otro medio), cae al cobro normal y la
  comisión del referidor se acredita en créditos. El referidor nunca pierde su parte.
- **No confundir con lo de los organizadores.** Lo que cobra un organizador (por ejemplo, el Club 9
  de Julio) es su parte de las ventas de sus eventos: es dinero suyo que hoy queda en la cuenta de
  DNX (`HELD_BY_PLATFORM`) y retira por transferencia. **No son créditos** y se le tiene que seguir
  pagando en dinero. La solución de fondo es la misma (cobro dividido), pero hasta entonces sus
  retiros siguen como hoy.

## 8. Orden de trabajo de esta etapa

1. Tabla nueva de movimientos + reglas puras (saldo, bolsillos, orden de uso, margen, vencimiento)
   con pruebas. Copia del piloto.
2. Pantalla "Mis créditos" para el fotógrafo y vista del administrador.
3. Compra de créditos en Argentina (Mercado Pago a DNX) y paso de la recarga PayPal a la tabla nueva.
4. Aviso de ventas pausadas (saldo en 0) además del de saldo bajo que ya existe.
5. Vencimientos y términos y condiciones.

Todo detrás de un interruptor apagado. Cada paso se publica solo y tiene pruebas de que una compra
argentina sigue igual.

## 9. Reglas para la etapa 2 (campañas de correo), anotadas ahora

- **Gratis:** todas las plantillas y avisos automáticos que ya existen.
- **Pagos:** las campañas que arma el fotógrafo: promociones, remarketing de álbumes y preventas,
  eventos, y **sus propios servicios** (por ejemplo, XV: a familias a las que les hizo fotos el año
  anterior). Precio por cantidad de destinatarios, en créditos.
- **A quién se le puede escribir:** sólo a quien le compró a ese fotógrafo o se registró en uno de
  sus álbumes, **y** marcó una casilla (sin marcar de entrada) "Quiero recibir novedades y
  promociones de [fotógrafo]". Para compradores anteriores a la casilla, decidir con el abogado
  (propuesta: no incluirlos, o sólo los de los últimos 12 meses con un primer correo que pida
  confirmar).
- **Menores:** el correo va siempre al adulto que compró, nunca al menor, y sin datos ni fotos del
  menor en publicidad sin permiso. El caso XV se plantea como "¿organizás los 15?" a la familia.
- **Para que no parezca spam:**
  - Remitente claro: "Nombre del fotógrafo vía CompraMeLaFoto", desde un subdominio sólo para
    campañas (para no afectar los correos de compras).
  - Enlace de baja en cada correo: baja de ese fotógrafo y baja de todo.
  - Límite por destinatario: como mucho 2 correos de promoción por mes del mismo fotógrafo.
  - Plantillas con estructura fija (asunto, foto, texto, botón); sin adjuntos; revisión
    automática de palabras típicas de spam.
  - Si las quejas de spam de un fotógrafo pasan el 0,3 % o rebotan muchos correos, se pausan sus
    campañas automáticamente.
  - Fotógrafos del exterior: aplicar la regla más estricta (consentimiento explícito siempre), por
    las leyes de Europa y otros países.
- **Respuestas:** cada campaña con dirección de respuesta propia; las respuestas entran a una
  bandeja en el panel (etapa 3).

**Adelantado (decisión del dueño, 2026-12-04):** la casilla de consentimiento por fotógrafo en la
compra se construye **ya**, antes que la billetera, para que cuando se enciendan las campañas cada
fotógrafo tenga una lista de clientes que dieron permiso.

## 9 bis. Medios de cobro de los fotógrafos del exterior

Todos funcionan con el mismo esquema: el cliente le paga directo al fotógrafo y DNX descuenta la
comisión de sus créditos en dólares. La transferencia bancaria queda afuera porque no confirma el
pago sola.

| Medio | Países | Cómo se conecta |
|---|---|---|
| Mercado Pago propio | BR, MX, CL, CO, PE, UY | El fotógrafo crea su aplicación en Mercado Pago Developers y pega su `Access Token`. La conexión de la app argentina de DNX no sirve: Mercado Pago rechaza el pago con vendedor de otro país (probado el 14/11). No hay forma más simple sin una cuenta de DNX en cada país. |
| PayPal propio | Resto | Probar primero el cobro con la app de DNX indicando sólo el correo del fotógrafo como destinatario (`payee.email_address`). Si PayPal lo acepta, el fotógrafo sólo escribe su correo. Si no, `Client ID` y `Secret` de su app Live (ya construido). |
| Stripe propio | EE. UU., Canadá, Europa, Reino Unido, Australia, etc. | Sin LLC: el fotógrafo crea en Stripe una **clave restringida** (`rk_live_…`) sólo con permiso para crear cobros y leerlos, y la pega. Stripe prevé las claves restringidas para dárselas a servicios de terceros. Con LLC: Stripe Connect, sin claves. |

**Cómo se guardan las claves (ya construido, `lib/international/collection-vault.ts` sobre
`@repo/payments/credential-vault`):** no van a variables de entorno (son de DNX, no de cada
fotógrafo, y cambiarlas obliga a publicar de nuevo). Se cifran con AES-256-GCM, un estándar
probado (no se inventa un cifrado propio), con una clave maestra que vive sólo en una variable de
entorno del servidor. En la base queda sólo el texto cifrado; sin la clave maestra no se puede leer.
Se descifra sólo en el servidor en el momento de cobrar, nunca se manda al navegador, nunca se
escribe en los registros, y en pantalla se ven sólo los últimos 4 caracteres.

## 10. Puntos abiertos para el dueño

1. Fecha de corte del cobro por CBU de los referidos (7 bis).
2. (Resuelto: se mantiene el crédito inicial de 25 USD.)
3. Precios de los créditos y de los servicios en pesos y en dólares.
4. Vencimiento de los créditos ganados: ¿12 meses?
5. Compradores anteriores a la casilla de consentimiento: ¿se incluyen en las campañas?
