# Publicidad en Meta para otros países (sin gastar más) + videos

*11/12/2026 · Borrador para decidir. No se tocó nada en Meta.*

## 1. Lo que hay hoy

| | |
|---|---|
| Campaña encendida | «CLF · Captación fotógrafos · Registro», solo Argentina |
| Presupuesto | **$14.000 por día** (≈ $94.000 la última semana) |
| Resultado últimos 7 días | 95 registros, ≈ $990 cada uno |
| Apagadas | Retargeting ($2.000/día) y Turismo ($4.000/día) |

**Países donde un fotógrafo puede vender hoy** (cobra con su propio Mercado Pago):
México, Colombia, Perú, Chile, Uruguay y Brasil.

**Países que todavía NO pueden vender** (necesitan PayPal, que no está construido):
Honduras, Guatemala, El Salvador, Costa Rica, Panamá, República Dominicana, Ecuador,
Bolivia, Paraguay, Venezuela, Estados Unidos, España y el resto de Europa.
Ahí no conviene poner publicidad todavía: el fotógrafo se registraría y no podría cobrar.

## 2. La propuesta: mover parte del dinero, no sumar

| Campaña | Hoy | Propuesta |
|---|---|---|
| Argentina (la actual) | $14.000/día | **$10.000/día** |
| Internacional (nueva) | — | **$4.000/día** |
| **Total** | **$14.000/día** | **$14.000/día** |

**Cómo se arma la internacional**
- Una sola campaña y **un solo grupo de anuncios** con los 5 países de habla hispana:
  México, Colombia, Perú, Chile y Uruguay.
  - ¿Por qué uno solo? Con $4.000 por día, si lo partimos en 5 países le quedan $800 a cada uno
    y Meta no llega a aprender a quién mostrarle. Con un solo grupo, Meta pone el dinero donde
    consigue registros más baratos.
  - Igual se puede ver el resultado país por país en los informes.
- **Brasil queda para una segunda etapa**: la plataforma no está en portugués. Si lo
  probamos, va con anuncios en portugués y un grupo aparte.
- Mismo objetivo que la de Argentina (registros en el sitio), así se compara fácil.
- Destino: una página de bienvenida para otros países (ver punto 4), con la marca
  `utm_campaign=internacional`, así cada fotógrafo nuevo queda anotado con su origen.
- Anuncios en **español neutro («tú»)**, no en argentino: se entiende en todos lados.

**Cómo medimos si funciona** (no por registros, que engañan):
1. Fotógrafos que **conectaron su Mercado Pago**.
2. Fotógrafos que **subieron un álbum**.
3. Fotógrafos que **vendieron**.

A las 2 semanas se compara cuánto costó cada fotógrafo que subió un álbum en Argentina y
afuera. Si afuera sale más barato, se pasa más dinero; si sale más caro, se vuelve atrás.

## 3. Antes de encender (sin esto se tira el dinero)

1. **Abrir la venta internacional para todos** (hoy solo vende la lista del piloto). Ya se puede: poner `*` en `CLF_INTL_PILOT_USER_IDS` en Vercel.
   Si no, el que llega por un anuncio se registra y no puede vender.
2. **Una venta real de prueba** de punta a punta (Dani y Mari, Pedro o tu amigo de Brasil).
3. ~~Página de bienvenida internacional~~ hecha: `compramelafoto.com/internacional` (deja elegir el país al registrarse).
4. **Los videos** del punto 5 (al menos 2 para arrancar).

## 4. Página de bienvenida internacional (lo que tiene que decir)

- Vende tus fotos digitales, impresas y videos **en tu moneda**.
- Tu cliente paga con Mercado Pago y **el dinero entra directo a tu cuenta**.
- Pones tu precio; tu cliente paga ese precio + 15 %. **Tú cobras tu precio completo.**
- La comisión se descuenta de un saldo que cargas con PayPal (desde US$ 10). Te avisamos antes de que se acabe.
- Crear tu cuenta es gratis.
- Botón: «Crear mi cuenta gratis».

## 5. Videos «Cómo funciona» (para anuncios y redes)

Formato: vertical, 20 a 40 segundos, con subtítulos grandes (la mayoría los ve sin sonido).
Español neutro. Mejor con tu cara al principio y pantalla del sistema después.

### V1 · «Vende en tu moneda» (el gancho principal)
- **0–3 s** (a cámara): «¿Eres fotógrafo en México, Colombia, Perú, Chile o Uruguay?»
- **3–12 s**: «Con CompraMeLaFoto subes tus fotos, tu cliente las elige y te paga en tu moneda.»
- **12–22 s** (pantalla: galería → compra → aviso de pago): «El dinero entra directo a tu Mercado Pago. Al instante.»
- **22–30 s**: «Crear tu cuenta es gratis. Entra a compramelafoto.com.»

### V2 · «¿Y la comisión?»
- **0–3 s**: «La pregunta que todos me hacen: ¿cuánto cobran?»
- **3–15 s**: «Tú pones tu precio. Tu cliente paga ese precio más 15 %. Tú cobras tu precio completo.»
- **15–25 s** (pantalla del saldo): «El 15 % se descuenta de un saldo que cargas con PayPal, desde 10 dólares. Te avisamos antes de que se acabe.»
- **25–30 s**: «Sin mensualidad. Si no vendes, no pagas.»

### V3 · «Fotos, impresiones y videos»
- **0–3 s**: «No solo fotos digitales.»
- **3–12 s** (pantalla de compra): «Tu cliente elige: digital, impresa en el tamaño que quiera, o el video del evento.»
- **12–22 s** (panel de Impresiones): «Las impresas se las mandas a tu laboratorio de siempre, con un enlace para descargar todo.»
- **22–30 s**: «Tú decides los precios de todo.»

### V4 · «Listo en 5 minutos» (paso a paso, también sirve de tutorial)
1. Crea tu cuenta y elige tu país.
2. Conecta tu Mercado Pago.
3. Carga tu saldo (desde US$ 10).
4. Sube tu álbum y pon tus precios.
5. Comparte el enlace con tus clientes.
- Cierre: «Si te trabas, escríbenos por WhatsApp.»

### V5 · Testimonio (cuando haya)
Dani y Mari, o el primer fotógrafo de afuera que venda: 20 segundos contando su primera venta.
Es el que mejor funciona en anuncios; vale la pena pedirlo apenas vendan.

## 6. Videos para quienes recomiendan fotógrafos de otros países

**Premio programado (PR del 11/12/2026):** quien recomienda gana **la mitad de la comisión**
de cada venta del fotógrafo de afuera durante su primer año, igual que en Argentina.
- Si quien recomienda vive en Argentina: lo ve **en pesos** en su sección Referidos (cotización oficial del día).
- Si vive en otro país: le entra como **saldo en dólares** (vence a los 12 meses, paga sus comisiones, no se retira).
- Se comparte desde Referidos con la página «Fotógrafos de otros países», `compramelafoto.com/internacional`.

**Guiones**

#### R1 · «¿Conoces fotógrafos en otro país?»
- **0–3 s**: «¿Tienes amigos fotógrafos en México, Colombia, Perú, Chile o Uruguay?»
- **3–15 s**: «Compárteles tu enlace de CompraMeLaFoto. Cuando ellos venden, tú ganas la mitad de la comisión.»
- **15–25 s** (pantalla de Referidos): «Se te acredita como saldo para tus propias ventas.»
- **25–30 s**: «Tu enlace está en tu panel, en Referidos.»

#### R2 · «Cómo compartir tu enlace» (tutorial corto)
1. Entra a tu panel → Referidos.
2. Copia tu enlace o tócalo para mandarlo por WhatsApp.
3. Tu amigo se registra con ese enlace y elige su país.
4. Cuando vende, ves tu ganancia en el panel.

#### R3 · Para embajadores (versión a cámara, tú o un embajador)
«Si viajas a congresos o tienes colegas afuera, esto es para ti: CompraMeLaFoto ya funciona
en 6 países y cada fotógrafo que sumes te deja saldo para siempre.»

## 7. Orden sugerido

1. Abrir la venta para todos + primera venta de prueba.
2. ~~Página de bienvenida internacional~~ hecha: `compramelafoto.com/internacional`.
3. Grabar V1 y V2 (los demás después).
4. Armar la campaña internacional apagada y mostrártela; la enciendes tú bajando Argentina a $10.000.
5. A las 2 semanas: revisar por país y por «subió álbum».
6. Grabar R1–R3 (el premio ya está programado).

**Voz para los videos:** ElevenLabs está en el plan gratuito hasta el 23/12 (10.000
caracteres). Alcanza para V1 y V2 con voz generada; el resto conviene con tu voz o esperar la renovación.
