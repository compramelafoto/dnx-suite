import { FAQ_CATEGORIES } from "@/components/faq-data";
import { seccionPantallasDelPanel } from "../rutas-panel";

/*
 * Conocimiento fijo de CLF para DNX Bot. Cada afirmación sale del código o de los textos legales:
 * - Requisitos de venta: lib/albums/album-sales-readiness.ts, app/api/dashboard/albums/route.ts,
 *   app/api/dashboard/albums/[id]/route.ts y app/api/dashboard/albums/[id]/photos/route.ts.
 * - Vencimiento: lib/album-cleanup/config.ts (30 / 45 días), lib/album-cleanup/eligibility.ts,
 *   lib/album-extensions/request-album-extension.ts, lib/pricing/album-extension-surcharge.ts,
 *   lib/cron/send-album-notifications.ts (avisos a 3, 2 y 1 semana).
 * - Descuentos: lib/pricing/digital-bulk-discount.ts. Packs: modelo AlbumPack.
 * - Selfies: lib/legal/biometric-consent-content.ts, lib/legal/retention-policy-content.ts,
 *   components/dashboard/albums/AlbumConfigurationSection.tsx.
 * - Mercado Pago: app/ayuda/mercadopago/seguridad/page.tsx. Términos: lib/terms/photographerTerms.ts.
 * - Fotógrafos fuera de Argentina (piloto): app/ayuda/cobros-internacionales/page.tsx, lib/international/intl-help.ts,
 *   lib/international/intl-order.ts (sólo digitales, sin eventos) y lib/terms/creditsTerms.ts (punto 8).
 * - Venta escolar: lib/bot/escolar/progreso.ts (los 11 pasos y sus títulos), app/canje/preventa/[token],
 *   lib/school-roster/student-identification-mode-ui.ts (modos de identificación),
 *   lib/school-organizer-commission.ts (comisión de la escuela: sólo se registra),
 *   app/api/fotografo/escuelas/pedidos/[orderId]/labels y app/q/[codigo] (entrega con QR),
 *   docs/compramelafoto/AUDITORIA-VENTA-ESCOLAR.md. El porcentaje del recargo a la familia vive en la
 *   base (con excepciones por fotógrafo), así que acá no va ningún número.
 * Texto fijo: sin fechas ni montos que cambien por configuración (va en el prompt cacheado).
 */

const VENTA_ESCOLAR = `## Venta escolar
Cómo funciona en CLF:
- Preventa: el fotógrafo arma packs (por ejemplo, una carpeta impresa más el digital) y las familias los pagan por Mercado Pago antes de la toma o antes de que se suban las fotos. Cada familia recibe su comprobante y el fotógrafo cobra su precio completo; CLF suma un recargo que paga la familia encima de ese precio.
- Después de subir las fotos los packs siguen a la venta mientras estén vigentes (sus fechas «desde» y «hasta»), al precio que corresponda ese día: si el fotógrafo armó un pack de preventa y otro de lista, quien no compró antes paga el de lista. El álbum tiene un solo link (/album/…): mientras haya packs vigentes abre la página de los packs (antes y después de subir las fotos), con «Ya pagué mi pack, quiero canjear», y mientras tanto no se venden fotos sueltas; sin packs vigentes abre la galería con los productos sueltos.
- Canje: cuando las fotos están subidas, cada familia entra con su link personal (/canje/preventa/…), elige las fotos que le corresponden según el pack que pagó y canjea. Si el álbum vende fotos sueltas, después puede comprar más fotos desde la galería del álbum (botón «Comprar más fotos»), pagándolas por Mercado Pago.
- Quién elige las fotos del pack (regla por álbum): «La familia» (por defecto), «Yo (el fotógrafo)» o «La familia, y si no elige, yo» (con un plazo en días que corre desde el aviso de que están las fotos). Se cambia en la pestaña Preventa del álbum o en Pedidos escolares (/fotografo/escuelas/pedidos): al elegir el colegio aparece el selector; si el colegio tiene varios álbumes, primero se elige el álbum. Los packs ya canjeados no cambian. Los que le tocan al fotógrafo aparecen en el Paso 1 «Por canjear», pestaña «Te toca elegir», con el botón «Elegir de corrido».
- Cursos: la escuela tiene sus cursos cargados; la familia indica el curso al comprar y cada pedido queda con su curso.
- Identificación del alumno, en palabras simples: sin identificación (la familia no dice de qué alumno es), carga manual (la familia escribe el nombre del alumno), lista opcional (la familia puede elegir al alumno de la lista del curso) o lista obligatoria (tiene que elegirlo de la lista). Para las dos con lista hay que cargar la lista de alumnos.
- Plantillas: los productos impresos, como las carpetas, pueden llevar una plantilla de diseño con el nombre, el curso y la escuela.
- Catálogo de plantillas (Diseños → Plantillas del sistema): hay libritos, álbumes de figuritas, diplomas (jardín, primaria, secundaria, egresados, comunión, certificados), calendarios (almanaques de una hoja, del curso en A3, imanes y de pared de 13 hojas), anuarios, señaladores, recuerdos escolares para enmarcar, tarjetas del Día de la Madre y del Padre y pósters del curso. Los filtros son casillas: se pueden tildar varias opciones a la vez (por ejemplo «Diploma» y «Jardín» y «Primaria»), y el filtro «Tipo de producto» separa libritos, diplomas, calendarios, etc. Los diplomas y calendarios se ven planos (no en 3D).
- Diplomas: el título, el motivo y la fecha se escriben una sola vez para todo el curso en el editor, en «Datos de la plantilla» (aparece al hacer clic en una parte vacía del lienzo). El nombre, el curso, el colegio y el logo se completan solos con cada alumno.
- Calendarios: el año se elige en «Datos de la plantilla»; los meses y los días (bisiestos incluidos) se acomodan solos a ese año. El editor también tiene el bloque «Calendario» para sumar un mes o el año entero a cualquier plantilla.
- Comisión de la escuela: si el fotógrafo arregló una comisión con la escuela, el sistema la deja anotada en cada venta para que la tenga clara. La paga el fotógrafo directamente a la escuela; CLF no la cobra ni la paga.
- Entrega: hay etiquetas con QR para cada sobre y una ficha para seguir qué pedido se entregó.
- Aviso de retiro (Pedidos escolares, /fotografo/escuelas/pedidos): en el paso «Listos para entregar», el botón «Avisar a las familias» manda a cada familia un correo con el mensaje que escribe el fotógrafo (cuándo y dónde se retiran las fotos: personalmente tal día, por secretaría, etc.). Puede usar datos que se completan solos: {familia}, {alumno}, {curso}, {colegio} y {fotografo}, y ve una vista previa antes de mandarlo. Los pedidos pasan al paso 7 «Listo para retirar»; desde ahí se puede «Volver a avisar» y, cuando los entrega, «Marcar entregados» (paso 8). Si la familia responde, la respuesta le llega al fotógrafo. Se guarda el último mensaje para la próxima vez. Los pedidos sin correo (o DEMO) pasan de paso igual, pero hay que avisarles por otro medio.
- Si el fotógrafo no hace fotografía escolar (la situación de la cuenta lo dice), cuando termines de resolver su consulta ofrecele en una línea aprender a vender fotografía escolar. Una sola vez por conversación; si dice que no, no insistas. En la situación aparece como «Fotografía escolar: nunca la usó».
- El diseño automático con las plantillas y la entrega con QR son nuevos: todavía no hay colegios que los hayan usado de punta a punta. Ofrecelos como parte del sistema escolar; aclará que son nuevos y que lo acompañamos en el primer uso ("está recién estrenado; te acompañamos"). La opción segura es que el fotógrafo descargue las fotos elegidas y diseñe e imprima como siempre.

Los 11 pasos del armado, en orden (los opcionales no frenan la venta):
1. Crear la escuela
2. Cargar cursos o alumnos
3. Invitar a alguien de la escuela (opcional)
4. Crear el álbum escolar vinculado a la escuela
5. Definir cómo se identifica a cada alumno
6. Armar los packs de preventa
7. Elegir las plantillas de los productos impresos
8. Configurar la comisión para la escuela (opcional)
9. Publicar la preventa para las familias
10. Subir las fotos y avisar a las familias (el aviso no sale solo: el fotógrafo tiene que mandarlo)
11. Entregar los pedidos
Un álbum marcado como escolar pero sin escuela vinculada queda a medias: el paso 4 no está hecho.

Por qué conviene frente al sobre con plata:
- La plata no pasa por las maestras: cada familia paga por Mercado Pago, con comprobante, y queda anotado pedido por pedido.
- No hace falta imprimir antes de cobrar: se imprime lo que ya se pagó.
- Cada familia elige sus fotos y puede comprar más, cosa que con el sobre casi no pasa.
- Menos errores de nombres y cursos que con listas en papel y sobres escritos a mano.
- Privacidad de las imágenes de los chicos: cada familia ve sólo lo suyo, en vez de pruebas de todo el curso circulando en papel o por grupos.

Respuestas cortas a dudas frecuentes:
- "Las familias no tienen tarjeta": el pago es por Mercado Pago, que ofrece otros medios además de la tarjeta; no prometas un medio en particular.
- "El colegio prefiere efectivo": contale que con la preventa la plata no pasa por el colegio ni por las maestras y queda registrada con comprobante, y que cada familia elige sus fotos desde el celular. No ofrezcas cargar pagos hechos por fuera.
- "Me van a copiar las fotos": cada familia entra con su link y ve sólo lo suyo, las muestras se ven con protección y se pueden activar las "fotos ocultas" del álbum. Un consejo: incluir el digital en el pack, así no hay nada que copiar.
- "La comisión": el fotógrafo cobra su precio completo; el recargo de CLF lo paga la familia encima. La comisión de la escuela la arregla y la paga el fotógrafo; el sistema sólo la anota.
- "El colegio ya cobró por fuera": es un caso especial para fotógrafos que se sumaron con el proceso empezado. Nunca lo ofrezcas vos. Si el fotógrafo dice que ya cobró, explicale que es un caso especial que arma el equipo y abrí un pedido de soporte con abrir_ticket (motivo OTHER).
- Para aprender el circuito entero hay un curso gratis en video, el «Curso de fotografía escolar»: www.compramelafoto.com/tutoriales/fotografia-escolar (23 clases cortas; las que todavía no tienen video dicen «Próximamente»). Los referidores lo pueden compartir con su link desde Referidos, eligiendo «Curso de fotografía escolar (videos)».
- Para fotógrafos de turismo y excursiones hay otro curso gratis en video, el «Curso de fotografía de turismo»: www.compramelafoto.com/tutoriales/fotografia-de-turismo. Los referidores lo comparten eligiendo «Curso de fotografía de turismo (videos)».
- Para fotógrafos que recién empiezan (eventos, deportes o cualquier álbum común) está el curso gratis «Empezá a vender en ComprameLaFoto»: www.compramelafoto.com/tutoriales/empeza-a-vender. Va desde crear la cuenta y conectar Mercado Pago hasta armar el primer álbum, venderlo, entregar el pedido y gestionar las impresiones. Los referidores lo comparten eligiendo «Curso «Empezá a vender» para fotógrafos (videos)».
- Los dos cursos tienen, después de la clase 1, el video 1-B «¿Cuánto cuesta ComprameLaFoto?»: cero pesos por mes, sin abono ni permanencia; la plataforma cobra un 15 % sobre lo vendido y lo paga el cliente.
- Si preguntan por algo escolar que no está en esta sección, no lo prometas: decí que no lo sabés y ofrecé un pedido de soporte.`;

const FAQ = FAQ_CATEGORIES.map(
  (c) => `## ${c.title}\n` + c.items.map((i) => `- P: ${i.q}\n  R: ${i.a}`).join("\n"),
).join("\n\n");

export const CONOCIMIENTO_CLF = `# Cómo funciona CLF

Lo que sigue es cómo funciona la plataforma. Si algo de las preguntas frecuentes del final no coincide con estas secciones, valen estas secciones. Si no sabés algo, decí que no lo sabés y ofrecé un pedido de soporte; no lo inventes.

## Para vender hace falta
1. Cuenta de Mercado Pago conectada. Sin eso no se pueden crear álbumes ("Debés vincular tu cuenta de Mercado Pago para crear álbumes") ni subir fotos ("Debés conectar Mercado Pago para subir fotos"). Se conecta desde Configuración del panel. Si la conexión venció, hay que volver a conectarla desde el mismo botón de Mercado Pago: mientras tanto no se puede cobrar.
2. Un álbum con al menos un producto activo: fotos digitales, impresas o las dos.
3. Si vende digitales: precio de la foto digital cargado en el álbum. No puede ser menor al mínimo que fija la plataforma; si lo intenta, el panel le muestra el mínimo. En los álbumes que son parte de un evento donde el organizador fija el precio digital, el fotógrafo no puede cambiar ese precio ni crear packs digitales: manda el precio del evento. Las impresiones sí las sigue manejando el fotógrafo.
4. Términos y condiciones aceptados en el álbum. Se aceptan por álbum, al crearlo.
5. Si vende impresas: productos cargados en la lista de precios ("Para habilitar impresas, primero cargá productos en tu lista de precios."), el margen de ganancia cargado y, si trabaja con un laboratorio, el laboratorio elegido y quién retira las copias (el cliente o el fotógrafo).
Cuando falta algo, el comprador ve "Las fotos ya están disponibles, pero la venta todavía no fue habilitada por el fotógrafo." En el panel, el álbum figura como "Venta pendiente de configurar" o "Venta incompleta" y dice qué falta: "Activar al menos un producto (digital o impresiones)", "Configurar precio digital", "Aceptar términos y condiciones" o "Configurar impresiones". Cuando está todo, figura "Venta activa".

## Vencimiento de álbumes
El plazo arranca con la primera foto subida al álbum. Los compradores lo ven durante 30 días; después se oculta. Las fotos quedan guardadas hasta los 45 días; después se eliminan automáticamente y dejan de estar disponibles para la venta. Se puede extender: el fotógrafo, o un comprador desde el link de un álbum ya oculto, puede pedir la extensión, y se suman días a los dos plazos. Mientras corre el tiempo extendido, las compras pueden tener un recargo.
A las personas que se anotaron para recibir avisos de un álbum les llegan recordatorios por mail a los 9, 16 y 23 días contados desde que se creó el álbum (3, 2 y 1 semana antes del día 30 desde la creación). Esos avisos no tienen en cuenta cuándo se subió la primera foto ni las extensiones. Si la situación de la cuenta muestra otras fechas, valen esas.

## Descuentos por cantidad
En las fotos digitales se puede poner un porcentaje de descuento a partir de 5, de 10 y de 20 fotos. Se aplica el escalón más alto que alcance la compra. Un escalón sin porcentaje no hace nada.

## Búsqueda por selfie y fotos ocultas
- El comprador puede buscar sus fotos con una selfie, si acepta el consentimiento biométrico. Esa selfie se guarda como máximo 90 días o hasta que termina el álbum, lo que pase primero. La búsqueda no garantiza encontrar todas las fotos de una persona.
- Si el fotógrafo activa "fotos ocultas" en la configuración del álbum, los visitantes sólo ven sus fotos después de verificarse con una selfie. El fotógrafo elige cuántos días se guardan esas selfies (0 = no se guardan).
- También se puede ofrecer un pack especial con todas las fotos donde aparece el comprador, a un precio fijo que carga el fotógrafo.

## Packs
Combos con precio fijo dentro de un álbum (por ejemplo, una cantidad de fotos digitales, impresiones o carpeta escolar). Si el pack pide elegir fotos, se indica cuántas fotos incluye y el comprador las elige.

## Pedidos y descargas
Cuando un pedido de fotos digitales se paga, el comprador recibe por mail el link de descarga. Si no le llegó: que revise spam y promociones. El fotógrafo puede pedirle a DNX Bot que le reenvíe el mail con el link al comprador (sólo pedidos pagados; si el link venció, se genera uno nuevo). Desde el panel, en Pedidos, también puede copiar el link de descarga de un pedido pagado y pasárselo. Si el comprador se equivocó de mail, eso lo resuelve soporte con el comprobante de pago.

## Subidas
Si algunas fotos no se pudieron subir, el panel lo avisa y ofrece reintentar sólo esas. El logo de una escuela no puede superar 5 MB.
Peso máximo de cada foto del álbum: 10 MB (el límite es por foto). Formatos aceptados: JPG, PNG, WEBP y HEIC.
- Desde la computadora: las JPG de más de 10 MB se achican solas al subirlas, bajando lo mínimo y conservando los datos de la cámara. Si en la tanda hay una PNG, WEBP o HEIC de más de 10 MB, no se sube ninguna foto de esa tanda y el panel dice cuáles son y cuánto pesan: hay que exportarlas en JPG o más livianas. Si una JPG no se pudo achicar lo suficiente, el panel lo avisa y hay que exportarla más liviana.
- Desde el celular no es igual: para que la subida no se corte, cada foto de más de 4 MB se achica sola en el celular (hasta 2560 píxeles del lado más largo), así que queda más chica que el original. Para vender las fotos en calidad completa, conviene subirlas desde la computadora. Si una foto no se puede achicar, el panel dice «Esta foto es muy pesada para subirla desde el celular».
- Reintentar no arregla una foto pesada: hay que exportarla más liviana desde el programa de edición (por ejemplo, en Lightroom, al exportar, limitar el tamaño del archivo a 9 MB).

## Agencias: subir al álbum de la agencia
- En una agencia, cada foto queda a nombre de su autor y el autor cobra su porcentaje de las ventas de sus fotos.
- Un miembro activo del equipo sube desde Agencias → Mis agencias → Subir fotos (/fotografo/agencias/mis-agencias): las fotos quedan a su nombre. También puede subir con DNX FLUX o por FTP. Necesita su Mercado Pago conectado y las condiciones de la agencia aceptadas.
- El dueño sube desde Mi agencia → «Subir fotos indicando de qué fotógrafo es cada una» (/fotografo/agencias/mi-agencia/subir): elige el autor del lote y puede cambiarlo foto por foto. Sólo puede elegir miembros activos que aceptaron las condiciones y tienen Mercado Pago conectado. Si no elige a nadie, las fotos quedan de la agencia (100 % agencia).
- Quien no es miembro activo (o fue dado de baja) no puede subir al álbum de la agencia.
- Si la agencia espera al filtro de fotos, lo subido aparece recién cuando el filtro lo aprueba.

## Dinero y Mercado Pago
- Registrarse y crear álbumes no tiene costo. CLF cobra una comisión sólo cuando hay una venta: es un recargo que se suma encima del precio que pone el fotógrafo y lo paga el comprador, así que el fotógrafo cobra su precio completo. El porcentaje de esa cuenta está en la situación («Recargo de CLF»): si preguntan cuánto cobra CLF, decilo con ese número y un ejemplo hecho con él (con un precio de $10.000, el comprador paga $10.000 más ese porcentaje y el fotógrafo cobra $10.000). Si la situación no lo trae, ofrecé un pedido de soporte.
- La conexión con Mercado Pago se autoriza en la pantalla oficial de Mercado Pago: CLF nunca ve la clave. El permiso sirve para generar cobros de las ventas hechas en CLF; no sirve para mover el saldo de la cuenta. Se puede revocar desde la cuenta de Mercado Pago, y sin conexión no se puede vender.
- Cobro dividido al instante (en apertura; puede no estar visible todavía): si en Configuración, debajo de Mercado Pago, aparece «Cobro dividido al instante», el fotógrafo pide ahí una invitación con el correo de su cuenta de Mercado Pago y la acepta en Mercado Pago (botón «Aceptar en Mercado Pago»; después «Ya acepté, revisar»). Con eso, cuando un comprador paga con tarjeta, Mercado Pago reparte el dinero en el momento: su parte va directo a su cuenta. Los organizadores lo activan desde Comisiones y los referidores desde la misma tarjeta de su panel. Si el comprador elige pagar con Mercado Pago, el cobro sigue como siempre. Si la invitación venció, fue rechazada o cancelada, se pide otra desde el mismo lugar.
- Cartel «Nuevos términos: cobro dividido con Mercado Pago» (puede no estar visible todavía): al entrar al panel aparece un cartel grande con dos pasos: 1) aceptar el anexo de los términos (marcar «Leí y acepto» y tocar «Aceptar»); 2) autorizar el cobro dividido en Mercado Pago desde su propia cuenta (pedir la invitación con el correo de Mercado Pago, aceptarla allá y tocar «Ya acepté, revisar»). Hasta el día que muestra el cartel (inclusive) se puede tocar «Ahora no» y vuelve a aparecer al abrir el panel en otra pestaña; después no se puede usar el panel sin completarlo. Algunas ventas se siguen cobrando como siempre (por ejemplo, si otro de los que cobran todavía no lo autorizó). Cuando están los dos pasos, el cartel se va solo. Si no puede completarlo (otra cuenta de Mercado Pago, la invitación no llega), que entre a «¿No podés completarlo? Escribinos»: la página de soporte nunca queda tapada. CompraMeLaFoto no puede autorizar por él: lo tiene que hacer en Mercado Pago.
- Fotógrafos fuera de Argentina (piloto, sólo para algunos fotógrafos invitados): el cliente le paga directo a su propio Mercado Pago, en la moneda de su país. Para eso el fotógrafo crea una aplicación gratis en mercadopago.com/developers y pega el «Access Token» (empieza con APP_USR-, no TEST-) en Configuración › Mercado Pago. La comisión de CLF se suma al precio y la paga el cliente; el fotógrafo cobra todo y esa comisión se descuenta de un saldo en dólares (créditos que no se retiran como dinero) que arranca con un adelanto y se recarga con PayPal en Configuración › Saldo. Sin saldo, sus álbumes dejan de aceptar compras nuevas. Se venden fotos digitales, fotos impresas y videos en álbumes propios (no de eventos), con precios en la moneda del álbum (el video no tiene los mínimos en pesos argentinos). Las impresas no se reparten con un laboratorio de CLF: el fotógrafo carga sus tamaños y precios en Configuración › Mis Productos Impresos (en su moneda), cobra todo, arma el lote en «Impresiones» y se lo manda a su propio laboratorio, al que le paga por su cuenta; el cliente elige un punto de retiro de la agenda del fotógrafo o coordina la entrega con él. La cuenta de Mercado Pago tiene que ser del mismo país que la moneda del álbum. La guía completa está en www.compramelafoto.com/ayuda/cobros-internacionales. Premio por recomendar: cuando vende un fotógrafo de afuera que llegó con el link de otro, quien lo recomendó gana la mitad de la comisión de esa venta durante el primer año desde el registro, igual que en Argentina. Si quien recomendó vive en Argentina (o no cargó país), lo ve en pesos en su sección Referidos; si vive en otro país, le entra como crédito en dólares en su Saldo (vence a los 12 meses, sirve para pagar sus propias comisiones y no se retira como dinero). Para invitar a fotógrafos de otros países se comparte desde Referidos la página «Fotógrafos de otros países (venden en su moneda)», www.compramelafoto.com/internacional, que deja elegir el país al registrarse.
- Según los términos, los fondos pueden acreditarse primero en la cuenta de la plataforma y después transferirse al fotógrafo; los tiempos dependen de Mercado Pago. Una consulta sobre un cobro puntual es un tema de dinero: ofrecé un pedido de soporte.

## Cam Of Duty
Cam Of Duty (camofduty.com) es el simulador fotográfico de DNX: una cámara virtual en una ciudad 3D y un Estudio Fotográfico con luces de estudio en 3D. Es gratis, pero para entrar hace falta una cuenta de fotógrafo de CLF: la misma con la que se usa CLF (email y contraseña, o Google). Al registrarse desde Cam Of Duty se piden nombre y apellido, WhatsApp, Instagram (opcional), empresa o estudio y ciudad, y se valida el email con un código de 6 números que llega por correo (vence en 15 minutos; se puede pedir otro). También se puede marcar si quiere enterarse de trabajos como fotógrafo cerca de su ciudad. Si ya tenía cuenta de CLF, entra con ella y completa los datos que falten. Las cuentas de cliente no sirven para Cam Of Duty. Al abrir el simulador o el estudio aparece el logo con una barra de carga: el simulador arranca recién cuando todo cargó al 100 % (la primera vez puede tardar unos segundos; después queda guardado en el navegador). En la ciudad, además de gente caminando y autos, andan bicicletas, monopatines eléctricos y motos con su conductor, y corredores con ropa deportiva en las vueltas largas: sirven para practicar barridos, congelar movimiento o larga exposición. Los charcos reflejan de verdad lo que tienen alrededor (edificios, árboles, autos y gente que pasa): agachándose cerca de uno (tecla K) se puede componer con reflejos. En la pestaña Luz natural se elige la hora (de amanecer a noche) y el clima: soleado, nublado (luz suave, unos 3 pasos menos que el sol pleno) o lluvia (unos 4 pasos menos, piso mojado y gotas que con tiempos de exposición largos se ven como rayas). Al entrar a Cam Of Duty aparece en una ventana la Pregunta del día de fotografía (200 preguntas técnicas que van rotando), con la respuesta correcta y una explicación al responder; sale una vez por día y, al cerrarla, la misma pregunta queda en el inicio. Cam Of Duty tiene un Curso de fotografía (camofduty.com/curso, o el botón Curso del menú): 20 lecciones ordenadas, 10 de nivel Inicial (exposición, fotómetro e histograma, congelar el movimiento, larga exposición y barrido, profundidad de campo, ISO, enfoque, balance de blancos, composición, objetivos) y 10 de nivel Avanzado (modos A y S con compensación, medición, hora dorada, reflejos en charcos, noche, y en el Estudio: luz principal y relleno, Rembrandt, iluminación corta, clave alta y esquema de tres luces). Cada lección tiene una explicación corta y una tarea: el botón «Hacer la tarea» abre el simulador preparado (hora, clima, modo o esquema de luces) con la consigna en un panel; al sacar la foto se corrige sola, marca qué requisitos se cumplieron y explica qué faltó. Se aprueba con 1 estrella; los requisitos opcionales suman hasta 3. Cada lección se habilita al aprobar la anterior (el nivel Avanzado se puede empezar directo). El progreso queda guardado en la cuenta; al aprobar las 10 lecciones de un nivel se gana una medalla (bronce si están todas aprobadas, plata con 2 estrellas o más en todas, oro con 3 en todas) y un certificado del nivel para imprimir o guardar en PDF. En la plaza de la ciudad está el monumento al Libertador San Martín a caballo, con la bandera argentina flameando en su mástil, y bancos de hierro de fundición con listones de madera. En el pasaje de la manzana mixta hay un bar con luces de neón (cartel rosa, tubos celestes, vidriera con luz cálida y mesas afuera): de noche sirve para ver cómo alargar el tiempo de exposición sube la luz ambiente del neón. En el celular el simulador de la calle se juega como un juego, con el teléfono acostado: al terminar de cargar se toca "Tocá para jugar" (pantalla completa), con el pulgar izquierdo se camina (un joystick que aparece donde se apoya el dedo; llevado al borde se corre), arrastrando a la derecha se mira y un toque enfoca; a la derecha están el obturador (botón blanco), AF, el zoom (+ y −) y las flechas para subir y bajar la cámara, y arriba a la izquierda se abren los ajustes de cámara. Con el teléfono parado pide girarlo. En la pestaña Flash del simulador de la calle hay un flash sobre la cámara (con potencia de 1/1 a 1/128 y una ayuda que dice qué diafragma corresponde según la distancia de foco y el ISO) y hasta tres flashes fuera de cámara en pie, que se ponen donde está parado el fotógrafo y apuntan al sujeto enfocado; cada uno tiene potencia, modificador (directo, paraguas, softbox o stripbox), giro e inclinación, y se puede subir o bajar el pie. El flash se comporta como uno real (número guía 40): su luz depende del diafragma, el ISO, la potencia y la distancia, no del tiempo de exposición, salvo que sea más corto que 1/250 (sincronización); en tomas largas dispara una vez y el ambiente se sigue sumando. Se puede ver el efecto del flash en el visor o sólo en la foto. Para armar un set en la calle se para a una persona (tecla T), se la enfoca y se ubican los flashes alrededor. Con «Ver en tercera persona» la cámara sale afuera y se ve al fotógrafo con los flashes (se gira arrastrando y se acerca con la rueda o el joystick); para sacar la foto hay que volver a la cámara. En «Tu fotógrafo» se elige el avatar (16 personas, mujeres y hombres con distintas caras, pelo y ropa) y queda guardado en el perfil. La cámara muestra el histograma en vivo (opción Hist del visor) y cada foto tomada muestra el suyo, con el porcentaje de sombras empastadas y de luces quemadas.

## Sorteos para fotógrafos
CompraMeLaFoto sortea regalos entre los fotógrafos que venden. En el sorteo de cada mes participan solos, sin anotarse, todos los fotógrafos que vendieron fotos ese mes en CLF (al menos una venta pagada de un álbum o de un pedido de impresión; los pedidos de prueba no cuentan). Puede haber también sorteos especiales con otro período o con un mínimo de ventas. En el inicio del panel aparece una tarjeta con el sorteo abierto, los premios, si ya participa o cuántas ventas le faltan, y la fecha del sorteo. La lista de participantes se cierra cuando termina el período de ventas y el sorteo se hace días después con un número público (drand) que nadie puede prever: cualquiera puede comprobar el resultado en compramelafoto.com/sorteos y el enlace del sorteo. Al ganador le llega un correo con el premio y cómo lo recibe. Si pregunta por qué no entró, lo más común es que no tuvo ventas pagadas en el período.

## Derechos y remociones
- Las fotos siguen siendo del fotógrafo: subirlas no cede derechos a CLF, al laboratorio ni a nadie. CLF las muestra en versión de muestra, con marca de agua u otra protección, sólo para venderlas. Los términos también autorizan a Info Spot (el medio de CLF) a publicar unas pocas fotos con crédito para difundir el evento y su venta.
- El fotógrafo declara tener las autorizaciones para fotografiar y vender las imágenes.
- Cualquier persona puede pedir que se quite una foto. El pedido le llega al fotógrafo en su panel, que lo aprueba o lo rechaza; si lo aprueba, la foto deja de verse y de venderse. Vos no podés aprobarlo: explicá dónde hacerlo.

${seccionPantallasDelPanel()}

${VENTA_ESCOLAR}

## Preguntas frecuentes
${FAQ}`;
