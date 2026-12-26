/**
 * Contenido de la Política de Privacidad (AAIP - bases registradas)
 */

const CONTACT_EMAIL = process.env.PRIVACY_CONTACT_EMAIL || "privacidad@compramelafoto.com";
const APP_URL = process.env.NEXT_PUBLIC_APP_URL || "https://compramelafoto.com";

export const PRIVACY_CONTACT_EMAIL = CONTACT_EMAIL;
export const PRIVACY_SOLICITUD_URL = `${APP_URL}/privacidad/solicitud`;

export const PRIVACY_SECTIONS = [
  {
    id: "datos",
    title: "Qué datos recolectamos",
    content: `Recolectamos datos de tres bases registradas ante AAIP:

**1. Usuarios y Operaciones:** nombre, email, teléfono, dirección, datos de cuenta; información de compras, pedidos y transacciones; fotos subidas en álbumes; logs de actividad y accesos.

**2. Marketing y Comunicaciones:** email, preferencias de comunicación, historial de bajas (unsubscribe). Solo enviamos campañas a quienes optaron explícitamente.

**3. Biometría / Reconocimiento Facial:** cuando usás la función de búsqueda por rostro en álbumes con fotos ocultas, guardamos una plantilla facial vinculada a tu email/álbum. Se elimina automáticamente a los **90 días** desde el consentimiento, al finalizar el álbum (lo primero) o cuando lo revocás. Ver [Consentimiento Biométrico](/consentimiento-biometrico).`,
  },
  {
    id: "uso",
    title: "Para qué los usamos",
    content: `- **Operación:** gestionar cuentas, pedidos, descargas y cobros.
- **Transaccional:** procesar pagos (Mercado Pago), impresiones y logística.
- **Soporte:** responder consultas e incidencias.
- **Seguridad:** prevenir fraudes y uso indebido.
- **Marketing por correo:** solo con tu consentimiento explícito (la casilla de novedades, que viene sin marcar); podés darte de baja en cualquier momento.
- **Medición y publicidad en redes:** ver «Publicidad en redes sociales (Meta)» más abajo.
- **Biometría:** únicamente para ayudarte a encontrar tus fotos en álbumes con búsqueda facial; nunca para identificación masiva ni otros fines.`,
  },
  {
    id: "compartir",
    title: "Con quién los compartimos",
    content: `- **Fotógrafos:** dueños del álbum acceden a las fotos y datos de compra de su contenido.
- **Laboratorios de impresión:** para producir y enviar impresiones.
- **Logística:** datos de entrega cuando aplica envío.
- **Pasarela de pagos:** Mercado Pago procesa pagos (datos de tarjeta no pasan por nosotros).
- **Proveedores técnicos:** hosting (Vercel), email (Resend), almacenamiento (Cloudflare R2), análisis facial (AWS Rekognition).
- **Meta Platforms (Facebook e Instagram):** para medir nuestros anuncios y mostrarlos a las personas indicadas, como se explica en la sección siguiente.
- **Anthropic (Claude):** solo si sos fotógrafo y conectás tu cuenta con Claude; recibe los datos mínimos de tu cuenta que se detallan en «Conector con Claude» más abajo.`,
  },
  {
    id: "publicidad",
    title: "Publicidad en redes sociales (Meta)",
    content: `Usamos herramientas de Meta Platforms (Facebook e Instagram) para medir y dirigir nuestros anuncios a fotógrafos:

- **Píxel y API de conversiones:** cuando navegás el sitio o realizás acciones como registrarte, crear tu primer álbum o hacer tu primera venta, le avisamos a Meta que ese evento ocurrió. Junto con el evento enviamos tu email, tu teléfono (si lo cargaste) y un identificador interno, siempre **cifrados con SHA-256** (Meta no recibe el dato legible); además la dirección IP y el navegador desde el que entraste y, en el caso de la primera venta, su monto. Nunca enviamos fotos, datos de tus compradores ni datos biométricos.
- **Públicos personalizados:** si tenés cuenta de fotógrafo, podemos subir a Meta tu email **cifrado** para no mostrarte anuncios de registro (porque ya tenés cuenta) o para que Meta encuentre a otros fotógrafos con un perfil parecido («públicos similares»). Meta usa esos datos solo para esa coincidencia y los descarta después; no los suma a tu perfil ni se los muestra a nadie.
- **Cómo oponerte:** desactivá «Novedades y publicidad» en Configuración, tocá «darme de baja» en cualquiera de nuestros correos o escribinos a ${CONTACT_EMAIL}. Desde ese momento no te incluimos en las próximas listas. También podés ajustar tus preferencias de anuncios desde tu cuenta de Facebook o Instagram.

Meta trata estos datos según sus propias condiciones como encargado del tratamiento y puede procesarlos fuera de Argentina, con las garantías que exige la Ley 25.326.`,
  },
  {
    id: "claude",
    title: "Conector con Claude (inteligencia artificial)",
    content: `Si sos fotógrafo, podés conectar tu cuenta con Claude, el asistente de inteligencia artificial de Anthropic, para consultar tus ventas con preguntas en lenguaje normal y, si lo autorizás, para que te ayude a crear y configurar tus álbumes. Es opcional y solo se activa si vos lo autorizás con el botón «Permitir».

- **Qué datos ve Claude:** únicamente los de tu cuenta: tus álbumes, sus enlaces y vencimientos, tus ventas, tus pedidos (pagos y sin pagar) y la cantidad de interesados y avisos de cada álbum, y los datos públicos de tu perfil (nombre, estudio, contacto, redes, ciudad, página pública y precio por defecto) y si tu Mercado Pago está conectado. **Nunca ve tus datos de cobro**: ni claves de Mercado Pago, ni CBU, alias o CUIT. De tus compradores ve como mucho el nombre de pila; **nunca su correo ni su teléfono**. No ve las fotos, ni datos biométricos, ni datos de otros fotógrafos.
- **Qué puede hacer:** leer siempre. Hacer cambios solo si al conectar dejaste tildada la opción «También puede crear y cambiar álbumes por vos»: crear álbumes, cambiar precios, descuentos, fechas y vencimientos, activar promociones, crear y editar packs, cargar la escuela y sus cursos y cambiar los datos públicos de tu perfil y tus precios por defecto. Mercado Pago no lo puede conectar: te pasa el enlace y lo conectás vos desde tu panel. También puede sacar o volver a poner a la venta una foto puntual y abrir un pedido de soporte a tu nombre para el equipo de ComprameLaFoto. Sobre las personas anotadas en tus álbumes ve sólo cantidades (cuántas compraron, cuántas no), nunca sus correos ni nombres, y puede dejarte un borrador de aviso para ellas que enviás vos desde tu panel. **Los cambios se hacen en dos pasos: primero un resumen y después la confirmación.** No borra álbumes ni fotos y **los recordatorios y los avisos especiales los enviás vos**: puede preparar un borrador de recordatorio para pedidos sin pagar, que queda en tu panel hasta que vos lo revisás y lo enviás. Claude solo maneja números de pedido; el correo del comprador lo usa ComprameLaFoto para el envío y nunca se lo pasa a Claude. Hay una excepción: si le pedís extender el vencimiento de un álbum, ComprameLaFoto reinicia los correos automáticos a las personas anotadas en ese álbum que todavía no compraron, igual que cuando lo extendés desde el panel. Si conectaste solo para leer, para habilitar los cambios tenés que desconectarlo y volver a conectarlo.
- **Si sos comprador y recibiste un recordatorio:** te lo envió el fotógrafo a través de ComprameLaFoto porque empezaste un pedido y no lo terminaste. Cada pedido recibe como mucho un recordatorio del fotógrafo, y con el enlace «No quiero recibir más recordatorios» del correo dejás de recibirlos.
- **Datos que le das a Claude para un cambio:** lo que vos le contás (por ejemplo, el nombre del álbum, la fecha o la lista de cursos) se guarda en tu cuenta igual que si lo cargaras desde el panel.
- **Qué guardamos nosotros:** el registro de la conexión (qué aplicación conectaste, cuándo y la última vez que se usó) y un permiso cifrado que vence solo, que indica si es solo de lectura o también puede hacer cambios. No guardamos tus conversaciones con Claude.
- **Qué hace Anthropic:** las respuestas que Claude arma con tus datos quedan en tu conversación, dentro de tu cuenta de Claude, y Anthropic las trata como proveedor según sus propias condiciones y su política de privacidad. Si Anthropic puede usar tus conversaciones para mejorar sus modelos depende de cómo tengas configurada la privacidad de tu cuenta de Claude: lo elegís vos desde ahí. Anthropic procesa estos datos fuera de Argentina, principalmente en Estados Unidos, con las garantías que exige la Ley 25.326.
- **Cómo desconectarlo:** en tu panel, en Configuración → Conexiones, con el botón «Desconectar», o quitando el conector desde Claude. Desde ese momento Claude deja de ver tus datos.

Más información en [la guía del conector](/blog/conectar-compramelafoto-con-claude). Ante cualquier duda, escribinos a ${CONTACT_EMAIL}.`,
  },
  {
    id: "plazos",
    title: "Plazos de conservación",
    content: `- **Cuentas:** mientras estén activas; tras supresión solicitada, datos mínimos para obligaciones legales.
- **Transacciones:** según normativa fiscal (período legal).
- **Fotos en álbumes:** 45 días desde la primera foto; luego se eliminan del servidor.
- **Marketing:** hasta que te des de baja + 2 años para demostrar cumplimiento.
- **Biometría / selfies / plantillas faciales:** **90 días** desde el consentimiento o fin del álbum (lo primero); detalle en [/consentimiento-biometrico](/consentimiento-biometrico) y [/privacidad/retencion](/privacidad/retencion).`,
  },
  {
    id: "derechos",
    title: "Derechos del titular",
    content: `Tenés derecho a acceder, rectificar, suprimir u oponerte al tratamiento de tus datos, y a la portabilidad. Podés ejercerlos enviando un mail a ${CONTACT_EMAIL} o completando el formulario en ${PRIVACY_SOLICITUD_URL}.

Responderemos en un plazo razonable según la normativa vigente.`,
  },
];
