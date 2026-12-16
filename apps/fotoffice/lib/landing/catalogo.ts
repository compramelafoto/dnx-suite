import { BOOKINGS_MODULE_KEY } from "@/lib/bookings/constants";
import { CAPACITACIONES_MODULE_KEY } from "@/lib/capacitaciones/constantes";
import { CASH_MODULE_KEY } from "@/lib/cash/constants";
import { CLIENTS_MODULE_KEY } from "@/lib/clients/constants";
import { BANDEJA_MODULE_KEY } from "@/lib/bandeja/constantes";
import { COMMUNICATIONS_MODULE_KEY } from "@/lib/communications/constants";
import { CUANTO_COBRO_SOCIO_MODULE_KEY } from "@/lib/cuanto-cobro-socio/constants";
import { FOTOLIBROS_SOCIO_MODULE_KEY } from "@/lib/fotolibro/constantes";
import { COURSES_SALES_MODULE_KEY } from "@/lib/courses-sales/constants";
import { PRINT_ORDERS_MODULE_KEY } from "@/lib/impresiones/constantes";
import { DIGITALIZACION_MODULE_KEY } from "@/lib/digitalizacion/constants";
import { INVOICING_MODULE_KEY } from "@/lib/invoicing/constants";
import { FOTOLIBROS_MODULE_KEY } from "@/lib/fotolibro/constantes";
import { FOTO_CARNET_MODULE_KEY } from "@/lib/foto-carnet/constantes";
import { POLAROID_MODULE_KEY } from "@/lib/polaroid/constantes";
import { EVENTOS_MODULE_KEY } from "@/lib/eventos/constants";
import { LIVE_MODULE_KEY } from "@/lib/en-vivo/constantes";
import { COVERAGES_MODULE_KEY } from "@/lib/coverages/constants";
import { SERVICE_LEADS_MODULE_KEY } from "@/lib/service-leads/constants";
import { EVALUACIONES_MODULE_KEY } from "@/lib/evaluaciones/constants";
import { REGISTRO_DOCENTE_MODULE_KEY } from "@/lib/registro-docente/constants";
import { MEMBERS_MODULE_KEY } from "@/lib/members/constants";
import { MEMBERSHIP_DUES_MODULE_KEY } from "@/lib/membership/constants";
import { PORTFOLIO_MODULE_KEY } from "@/lib/portfolio/constants";
import { RAFFLES_MODULE_KEY } from "@/lib/raffles/constants";
import { SPONSORS_MODULE_KEY } from "@/lib/sponsors/constants";
import { GOVERNANCE_MODULE_KEY } from "@/lib/governance/constants";
import { SALES_MODULE_KEY } from "@/lib/sales/constants";
import { STORE_MODULE_KEY } from "@/lib/store/constants";
import { WEBSITE_MODULE_KEY } from "@/lib/website/constants";

/**
 * El catálogo contado para afuera.
 *
 * `lib/modules/registry.ts` dice qué módulos EXISTEN y con qué clave; este archivo dice cómo se
 * los explica a alguien que todavía no usa el sistema. Son dos cosas distintas a propósito: la
 * descripción del registro está escrita para quien administra un workspace y ya sabe de qué se
 * habla, y la de acá para quien entra por primera vez.
 *
 * La única regla que las ata está en `catalogo.test.ts`: todo módulo AVAILABLE del registro
 * tiene que tener su ficha acá, y ninguna ficha puede apuntar a una clave que no exista. Sin
 * eso, encender un módulo nuevo lo dejaría invisible en la portada y nadie se enteraría.
 */

export type FichaModulo = {
  /** Misma clave que en el registro de módulos. */
  key: string;
  /** Número de fotograma en la hoja de contactos. */
  cuadro: string;
  nombre: string;
  /** Qué resuelve, en la lengua de quien lo va a usar. */
  resuelve: string;
  /** Las pantallas que trae. Es lo que se ve en el menú una vez encendido. */
  pantallas: string[];
};

/** Los módulos que hoy se pueden encender de verdad. */
export const MODULOS_DISPONIBLES: FichaModulo[] = [
  {
    key: MEMBERS_MODULE_KEY,
    cuadro: "01",
    nombre: "Socios",
    resuelve:
      "El padrón completo en una pantalla: quién es socio, desde cuándo, en qué categoría y cómo viene su cuenta. Quien quiere asociarse llena un formulario y la solicitud te llega acá para aprobarla o rechazarla.",
    pantallas: [
      "Padrón",
      "Solicitudes de ingreso",
      "Categorías",
      "Carnets",
      "Diseñador de credenciales",
      "Invitaciones por tandas",
      "Historial de cambios",
    ],
  },
  {
    key: MEMBERSHIP_DUES_MODULE_KEY,
    cuadro: "02",
    nombre: "Cuotas societarias",
    resuelve:
      "La cuota de cada mes se genera sola según el estado del socio el día 1. Se cobra con Mercado Pago desde el portal, y la que se paga en mano se registra a mano sin romper el historial. Quien recomienda a un socio nuevo se lleva un descuento en la suya.",
    pantallas: [
      "Qué se debe y qué se cobró",
      "Valores y calendario de vencimiento",
      "Pagos registrados a mano",
      "Deuda por socio",
      "Recomendados y bonificaciones",
    ],
  },
  {
    key: RAFFLES_MODULE_KEY,
    cuadro: "03",
    nombre: "Sorteos",
    resuelve:
      "Sorteás entre los socios que están al día, con premios de las marcas aliadas. El número ganador no lo elige el sistema: sale de una baliza pública de azar que se consulta en varios servidores a la vez. Cualquier socio puede rehacer la cuenta después y comprobar que salió así.",
    pantallas: ["Sorteos y participantes", "Entregas de premios", "Comprobación pública del resultado"],
  },
  {
    key: SPONSORS_MODULE_KEY,
    cuadro: "03a",
    nombre: "Sponsors",
    resuelve:
      "Cargás las marcas que acompañan a la institución y decidís dónde aparece cada una y hasta cuándo: la franja de logos del sitio, la sección de sponsors del portal de los socios o el aviso que ven al entrar. Cuando vence el período, el logo se baja solo.",
    pantallas: ["Sponsors de la institución", "Espacios y fechas de cada marca", "Logos en el sitio y en el portal"],
  },
  {
    key: PORTFOLIO_MODULE_KEY,
    cuadro: "03b",
    nombre: "Portfolios",
    resuelve:
      "Cada socio arma su galería desde su propio portal y queda publicada en el sitio de la institución, con su obra, su presentación y su contacto. Nadie de la Secretaría toca una foto. La institución decide si se muestra y puede bajar un portfolio cuando haga falta, pero no edita la obra de nadie.",
    pantallas: [
      "Mi portfolio, en el portal del socio",
      "Directorio público de socios",
      "La ficha de cada socio, con su galería",
      "Control de publicación desde el panel",
    ],
  },
  {
    key: GOVERNANCE_MODULE_KEY,
    cuadro: "03c",
    nombre: "Proyectos de la comisión",
    resuelve:
      "Lo que hoy se pierde en el grupo de WhatsApp queda en un solo lugar: cada proyecto con sus etapas, sus tareas repartidas con responsable y fecha, los archivos, lo que cuesta y lo que se gastó, y un historial de todo lo que se decidió. La comisión vota cada proyecto y lo trata en reunión, con temario y acta. Los socios proponen ideas, siguen en qué paso está la suya, apoyan los proyectos que la comisión les muestra y se ofrecen para las tareas sin responsable.",
    pantallas: [
      "Proyectos ordenados por urgencia",
      "Ficha del proyecto con etapas, tareas y archivos",
      "Presupuesto, cotizaciones y gastos del proyecto",
      "Votación de la comisión",
      "Reuniones con temario, resoluciones y acta",
      "Propuestas y apoyo de los socios desde el portal",
      "Tareas para socios voluntarios",
    ],
  },
  {
    key: CUANTO_COBRO_SOCIO_MODULE_KEY,
    cuadro: "03d",
    nombre: "¿Cuánto Cobro? para socios",
    resuelve:
      "Cada socio calcula en su portal cuánto cobrar un trabajo sin regalarlo: parte de lo que necesita ganar por mes para vivir de la fotografía, suma sus gastos fijos, reparte sus horas y le agrega los gastos de cada evento. Lo que carga es personal: la institución no lo ve. Si después crea su negocio en FotoOffice, se lleva el perfil armado.",
    pantallas: ["¿Cuánto Cobro?, en el portal del socio", "Valor de la hora y cotización de un trabajo, con el desglose"],
  },
  {
    key: FOTOLIBROS_SOCIO_MODULE_KEY,
    cuadro: "03e",
    nombre: "Fotolibros para socios",
    resuelve:
      "Cada socio diseña sus fotolibros desde su portal: elige la medida y el pliego sale con la medida real que imprime el laboratorio, una hoja por pliego. Encuadra cada foto dentro de su marco arrastrándola, y lo que ve es lo que se imprime. Lo que diseña es personal: la institución no lo ve.",
    pantallas: ["Mis fotolibros, en el portal del socio", "Editor por pliegos con encuadre de foto"],
  },
  {
    key: BOOKINGS_MODULE_KEY,
    cuadro: "04",
    nombre: "Reservas de espacios",
    resuelve:
      "Salón, estudio, aula o coworking por hora o por día, con un precio para socios y otro para el público. Sumás el equipamiento que se alquila aparte, cobrás la seña, ponés el plazo de cancelación y cerrás los feriados. Dos reservas no pueden pisarse: lo impide la base, no un aviso en pantalla.",
    pantallas: [
      "Agenda por semana y por mes",
      "Espacios y tarifas",
      "Extras y equipamiento",
      "Plazos de pago y cancelación",
      "Carga de reservas por teléfono",
      "Sincronización con Google Calendar",
    ],
  },
  {
    key: COURSES_SALES_MODULE_KEY,
    cuadro: "05",
    nombre: "Cursos presenciales",
    resuelve:
      "Publicás el curso con su docente, su cupo y su precio. La gente se anota desde el sitio y paga con Mercado Pago. Te queda la lista de vendidos, la de quienes se anotaron y todavía hay que contactar, y cuánto entró.",
    pantallas: ["Cursos y ediciones", "Docentes", "Inscripciones a contactar", "Ventas y estado de cobro"],
  },
  {
    key: EVALUACIONES_MODULE_KEY,
    cuadro: "06",
    nombre: "Evaluaciones",
    resuelve:
      "Las evaluaciones que acompañan a cada curso, para saber quién las hizo y cómo le fue sin llevarlo en una planilla aparte.",
    pantallas: ["Evaluaciones por curso", "Resultados"],
  },
  {
    key: REGISTRO_DOCENTE_MODULE_KEY,
    cuadro: "06a",
    nombre: "Registro docente",
    resuelve:
      "Para quien da clases en una escuela: el padrón pegado desde Excel, la lista desde el celular aunque no haya señal, la planilla de notas, la nota de cada período con los pesos de la escuela y la planilla lista para pasar a Mi Escuela. Los datos de los estudiantes quedan privados.",
    pantallas: ["Escuelas y cursos", "Pasar lista", "Planilla de notas", "Nota del período", "Planilla para Mi Escuela"],
  },
  {
    key: CLIENTS_MODULE_KEY,
    cuadro: "07",
    nombre: "Clientes",
    resuelve:
      "El padrón de quien te compra, sea socio o no: su ficha, cómo contactarlo, sus datos fiscales y lo que consumió hasta hoy. Si además es socio, las dos fichas quedan enlazadas y la misma persona no aparece dos veces.",
    pantallas: [
      "Padrón de clientes",
      "Ficha, contacto y datos fiscales",
      "Historial de consumo",
      "Alta de un cliente nuevo",
      "Enlace con su ficha de socio",
    ],
  },
  {
    key: CASH_MODULE_KEY,
    cuadro: "08",
    nombre: "Caja",
    resuelve:
      "Lo que entra y lo que sale del negocio, con las cuentas separadas —mostrador, Caja Fuerte, banco— y el pase de una a otra. Cada turno se abre y se cierra con su arqueo: si la cuenta no da, la diferencia queda escrita con su explicación y no se tapa.",
    pantallas: [
      "Panorama de cuentas",
      "Libro de movimientos",
      "Arqueo por turno",
      "Pases entre cuentas",
      "Reportes por período",
      "Cuentas y categorías",
    ],
  },
  {
    key: WEBSITE_MODULE_KEY,
    cuadro: "09",
    nombre: "Sitio web",
    resuelve:
      "Tu sitio público armado por bloques, sin tocar código: portada con galería que pasa sola, textos, imágenes y botones. Elegís el estilo de menú, la tipografía, la forma de los botones y cuánto se mueve al hacer scroll. Guardás el borrador todas las veces que quieras y publicás cuando está.",
    pantallas: [
      "Páginas y bloques",
      "Portada con varias imágenes",
      "Cinco estilos de menú",
      "Tipografías y botones",
      "Borrador y publicación por versiones",
    ],
  },
  {
    key: COVERAGES_MODULE_KEY,
    cuadro: "10",
    nombre: "Solicitudes y Coberturas",
    resuelve:
      "Alguien te pide una cobertura por un formulario público y el pedido entra acá con todo: qué actividad es, cuándo, dónde y qué necesitan. Lo evaluás, pedís lo que falte y decidís. Quien lo pidió sigue su pedido por un enlace privado, sin tener que crearse una cuenta ni llamar para preguntar cómo viene.",
    pantallas: [
      "Formulario público de pedidos",
      "Bandeja de solicitudes",
      "Evaluación con notas internas",
      "Seguimiento por enlace privado",
      "Historial de cada cambio",
    ],
  },
  {
    key: SERVICE_LEADS_MODULE_KEY,
    cuadro: "11",
    nombre: "Consultas de cotización",
    resuelve:
      "Un formulario público por tipo de evento —casamiento, quince, lo que arme— que compartís por donde quieras. La consulta entra con todos los datos que pediste y queda en una bandeja, con su historial, en vez de perderse entre mensajes de WhatsApp. El precio se lo ponés con Cotizaciones.",
    pantallas: [
      "Formularios por tipo de evento",
      "Enlace para compartir",
      "Bandeja de consultas",
    ],
  },
  {
    key: "quotes",
    cuadro: "15",
    nombre: "Cotizaciones",
    resuelve:
      "La cotización sale de la consulta, con los precios de tu catálogo o calculada con ¿Cuánto Cobro?. Se la mandás por correo o WhatsApp con un enlace: el cliente la ve, la descarga y la acepta ahí mismo, y la consulta pasa a ganada sola. Cada cambio después de enviarla es una versión nueva, y tu equipo no ve tus costos.",
    pantallas: [
      "Cotizaciones por consulta",
      "Ítems de lista o calculados",
      "Enlace para que el cliente acepte",
      "Versiones y quién lo vio",
    ],
  },
  {
    key: "orders",
    cuadro: "20",
    nombre: "Pedidos",
    resuelve:
      "La cotización aceptada se confirma como pedido con un clic: copia lo que se vendió, la fecha del evento y arma el plan de cuotas con la forma de pago que eligió el cliente. Ves qué cuota está pagada, cuál vence y cuál ya venció, y cada cobro entra a la Caja con su recibo.",
    pantallas: [
      "Pedido desde la cotización aceptada",
      "Plan de cuotas editable",
      "Saldo y cuotas vencidas",
      "Pedido cargado a mano",
    ],
  },
  {
    key: "clf-sales",
    cuadro: "38",
    nombre: "Ventas CLF",
    resuelve:
      "Conectás tu cuenta de CompraMeLaFoto y ves lo que cobraste por cada venta, ya validado contra tu Mercado Pago: lo que pagó la familia, tu precio, las comisiones y los reintegros. Va aparte de la Caja, así el dinero del mostrador no se mezcla.",
    pantallas: [
      "Conexión con CompraMeLaFoto con tu consentimiento",
      "Ventas del mes validadas contra Mercado Pago",
      "Reintegros en el mes en que ocurren",
      "Lo vendido por el álbum en la ficha del pedido",
      "Descarga en CSV",
    ],
  },
  {
    key: "projects",
    cuadro: "22",
    nombre: "Proyectos",
    resuelve:
      "Cada trabajo vendido se convierte en un proyecto con su flujo, sus etapas y sus tareas, con fechas calculadas desde el día del evento. Ves quién es el responsable, quién integra el equipo (fotógrafos, salón, DJ, lo que haga falta), qué se atrasó y qué está suspendido, con notas y archivos adjuntos en cada uno.",
    pantallas: [
      "Proyecto creado al confirmar el pedido",
      "Tablero por etapas",
      "Tareas con fecha y responsable",
      "Equipo del proyecto con roles",
      "Notas y adjuntos",
      "Suspender y reanudar",
    ],
  },
  {
    key: "agenda",
    cuadro: "23",
    nombre: "Agenda",
    resuelve:
      "Las reuniones, sesiones y eventos del equipo en un calendario por día, semana o mes, con el tipo de cada cita, su responsable y quiénes participan. Al confirmar un pedido, los productos pueden crear solos las citas que corresponden, según la fecha del evento. Sobre el mismo calendario ves las entregas de proyectos, las tareas con vencimiento, las cuotas por cobrar y los cumpleaños, y podés sincronizarlo con Google Calendar.",
    pantallas: [
      "Calendario por día, semana y mes",
      "Citas con tipo, responsable y participantes",
      "Citas creadas desde el pedido",
      "Entregas, tareas y vencimientos en capas",
    ],
  },
  {
    key: "contracts",
    cuadro: "24",
    nombre: "Contratos",
    resuelve:
      "El contrato de cada pedido sale de una plantilla tuya, con los datos de quien contrata, el detalle de lo vendido y el plan de cuotas ya completados. Lo mandás a firmar por correo: cada firmante verifica su identidad con un código y firma con su nombre y su trazo, con firma electrónica (Ley 25.506). Ves quién abrió, quién firmó y quién falta, y al final queda un PDF con las firmas y la constancia de cada una.",
    pantallas: [
      "Plantillas de contrato con variables",
      "Contratantes del pedido",
      "Envío a firmar por correo",
      "Firma electrónica con código de verificación",
      "PDF firmado y bitácora",
    ],
  },
  {
    key: "reports",
    cuadro: "25",
    nombre: "Informes",
    resuelve:
      "Ves cómo le está yendo al negocio sin armar planillas: el resultado por rubro y por mes (lo cobrado y pagado, o lo vendido y comprometido), el flujo de caja proyectado con lo que viene a cobrar y a pagar, y un control del monotributo con semáforo. Cada número se puede abrir hasta el movimiento que lo forma y se descarga a planilla.",
    pantallas: [
      "Tablero con lo que vence y el saldo de Caja",
      "Resultados por rubro y por mes",
      "Flujo de caja proyectado con saldo mínimo",
      "Control de monotributo",
      "Descarga a planilla",
    ],
  },
  {
    key: "gallery",
    cuadro: "26",
    nombre: "Galería",
    resuelve:
      "Subís las fotos de un proyecto y cada cliente recibe su enlace personal: mira las fotos en el celular, elige las que quiere para el álbum o el fotolibro, deja un comentario en las que necesitan un ajuste y te manda su selección. Vos ves qué eligió cada uno, lo exportás con los nombres de archivo listos para pegar en Lightroom, y cerrás la selección cuando está lista.",
    pantallas: [
      "Subida de fotos con miniaturas y vistas livianas",
      "Un enlace personal por cliente",
      "Selección, comentarios y envío desde el celular",
      "Revisión y exportación para Lightroom",
    ],
  },
  {
    key: SALES_MODULE_KEY,
    cuadro: "12",
    nombre: "Ventas",
    resuelve:
      "El mostrador: buscás el producto por nombre o lo pasás por el lector de código de barras, armás el ticket y cobrás. Cada venta descuenta la existencia y entra sola a la caja del turno. Los productos con código de barras se comparten con el resto del sistema, así que el que alguien ya cargó no hay que volver a cargarlo.",
    pantallas: [
      "Mostrador con lector de código de barras",
      "Catálogo de productos y servicios con foto",
      "Existencias y reposición",
      "Ventas hechas y anulaciones",
      "Margen por producto",
    ],
  },
  {
    key: COMMUNICATIONS_MODULE_KEY,
    cuadro: "13",
    nombre: "Comunicación",
    resuelve:
      "Las placas para redes, listas para descargar: cada socio nuevo que paga su primera cuota aparece con su placa de bienvenida, en formato publicación e historia, y un texto sugerido con su Instagram para etiquetarlo. Las plantillas las diseña tu área de comunicación, con el mismo diseñador del carnet.",
    pantallas: [
      "Bienvenidas a socios nuevos",
      "Placa cuadrada y para historias",
      "Texto sugerido para copiar",
      "Plantillas con tus colores y tu logo",
    ],
  },
  {
    key: BANDEJA_MODULE_KEY,
    cuadro: "27",
    nombre: "Bandeja de WhatsApp",
    resuelve:
      "Todos los chats de WhatsApp de la institución en una sola bandeja. Ves quién escribió, si lo atiende el bot o una persona del equipo, y respondés desde el panel dentro de la ventana de 24 horas. Cada conversación se vincula a la ficha del cliente.",
    pantallas: [
      "Bandeja de chats con no leídos",
      "Tomar, devolver al bot y resolver",
      "Respuesta con registro de quién la mandó",
      "Cliente vinculado a su ficha",
    ],
  },
  {
    key: STORE_MODULE_KEY,
    cuadro: "14",
    nombre: "Tienda online",
    resuelve:
      "Los mismos productos del mostrador, a la venta en tu sitio. El comprador elige, paga con Mercado Pago y pasa a retirar por el local; el stock es uno solo, así que lo que se vende online no se vende dos veces en el mostrador. Vos decidís cuándo abrir la tienda y cuándo cerrarla.",
    pantallas: [
      "Vidriera en tu sitio con fotos y talles",
      "Cobro con Mercado Pago",
      "Retiro en el local",
      "Pedidos online",
      "Abrir y cerrar la tienda",
    ],
  },
  {
    key: DIGITALIZACION_MODULE_KEY,
    cuadro: "28",
    nombre: "Digitalización de VHS y DVD",
    resuelve:
      "Grabá cassettes y DVD desde la capturadora mientras seguís trabajando: se suben solos y se cortan cuando termina la cinta.",
    pantallas: ["Grabaciones", "Estación de grabación"],
  },
  {
    key: PRINT_ORDERS_MODULE_KEY,
    cuadro: "29",
    nombre: "Pedidos de impresión",
    resuelve:
      "Tu cliente pide sus copias desde el mismo enlace de sus fotos: elige tamaño, cantidad y recorte, paga online y el pedido le llega solo al laboratorio. Vos no tomás pedidos por WhatsApp ni pasás archivos a mano.",
    pantallas: ["Configuración de impresiones"],
  },
  {
    key: "equipo",
    cuadro: "30",
    nombre: "Equipo",
    resuelve:
      "Cada persona del mostrador tiene su ficha con su horario fijo, y la jornada de cada día sale sola de la apertura y el cierre de caja. Si una llega y la caja de la compañera quedó abierta, se la guía para contar y cerrarla sin trabar la venta. Y el equipo recibe saludos que cambian todos los días: al abrir, antes de salir y al cerrar, con el cumpleaños incluido.",
    pantallas: ["Jornadas del día", "Ficha y horario de cada persona", "Pase de turno en Caja", "Mensajes al equipo"],
  },
  {
    key: INVOICING_MODULE_KEY,
    cuadro: "31",
    nombre: "Facturación electrónica",
    resuelve:
      "Facturás tus ventas y pedidos con ARCA sin salir de FOTOFFICE: Factura C con su CAE y el código QR, y la nota de crédito para anular. Sin cargar dos veces lo mismo.",
    pantallas: ["Facturación", "Configuración de facturación"],
  },
  {
    key: FOTOLIBROS_MODULE_KEY,
    cuadro: "32",
    nombre: "Fotolibros",
    resuelve:
      "Armás el fotolibro con la medida real del pliego de cada laboratorio, acomodás las fotos solas o a mano, hoja por hoja, y lo dejás listo para mandar a imprimir.",
    pantallas: ["Fotolibros", "Diseño hoja por hoja"],
  },
  {
    key: FOTO_CARNET_MODULE_KEY,
    cuadro: "33",
    nombre: "Foto carnet",
    resuelve:
      "Encuadrás la foto a la medida del trámite, la retocás y armás la plancha para imprimir en tu impresora, sin programas aparte.",
    pantallas: ["Foto carnet"],
  },
  {
    key: POLAROID_MODULE_KEY,
    cuadro: "34",
    nombre: "Polaroid",
    resuelve:
      "Armás polaroids con la foto encuadrada, una textura en el marco y un texto con la letra que quieras, y bajás las planchas listas para imprimir. Cada una se cobra con su producto del catálogo.",
    pantallas: ["Polaroid"],
  },
  {
    key: EVENTOS_MODULE_KEY,
    cuadro: "35",
    nombre: "Eventos e inscriptos",
    resuelve:
      "Para congresos, jornadas y workshops: las entradas que vendés en la tienda y los formularios del sitio suman inscriptos solos, cargás a mano las transferencias y cortesías, acreditás en la puerta desde el celular y bajás la planilla.",
    pantallas: ["Eventos", "Acreditación en la puerta"],
  },
  {
    key: LIVE_MODULE_KEY,
    cuadro: "36",
    nombre: "Transmisión en vivo",
    resuelve:
      "Transmitís desde OBS y la clase queda grabada en tu espacio. Si es abierta, sale a la vez por YouTube, Instagram y TikTok; si es sólo para tus personas socias, la miran en el portal. Después la publicás como clase de un curso.",
    pantallas: ["Vivo", "Grabaciones", "Configurar"],
  },
  {
    key: CAPACITACIONES_MODULE_KEY,
    cuadro: "37",
    nombre: "Capacitaciones",
    resuelve:
      "Lo que cada persona nueva del equipo tiene que aprender queda en un solo lugar: cursos internos con texto, gráficos y audio, para leer en la compu o escuchar desde el celular. Lo ve todo el equipo; los materiales los sube quien administra el espacio.",
    pantallas: ["Capacitaciones del equipo"],
  },
];
/** Lo que está siempre, se encienda lo que se encienda. No son módulos con interruptor. */
export const BASE_DEL_SISTEMA: FichaModulo[] = [
  {
    key: "consultas",
    cuadro: "A1",
    nombre: "Consultas y pedidos de cotización",
    resuelve:
      "Un formulario público que cambia según lo que te piden. Si es una boda pregunta por los novios y las tres fechas; si son XV, por la quinceañera y el salón; si es un show, por la duración. La consulta entra a un tablero y la vas moviendo: nueva, contactada, cotizada, interesada, ganada o perdida.",
    pantallas: [
      "Nueve tipos de evento",
      "Sesiones: retrato, book, familia, embarazo, newborn, producto y once más",
      "Tablero con seis estados",
      "Contacto directo por WhatsApp",
    ],
  },
  {
    key: "cobros",
    cuadro: "A2",
    nombre: "Cobros con Mercado Pago",
    resuelve:
      "Conectás tu cuenta de Mercado Pago una vez y cobrás desde adentro del sistema: cuotas, reservas, cursos y carnets. El dinero va a tu cuenta, no a una intermedia, y cada pago queda pegado a lo que pagó.",
    pantallas: ["Conexión de tu cuenta", "Aviso automático cuando el pago acredita", "Pagos a mano para lo que se cobra en efectivo"],
  },
  {
    key: "portal",
    cuadro: "A3",
    nombre: "Portal de socios y clientes",
    resuelve:
      "La puerta privada de los tuyos. El socio entra con su cuenta y ve su número, su categoría, su carnet con el código que lo verifica, lo que debe y cómo pagarlo, sus reservas y los sorteos. Desde el teléfono, con la barra de abajo.",
    pantallas: ["Mi carnet", "Mis cuotas", "Mi perfil", "Mis reservas", "Sorteos", "Mis recomendados"],
  },
  {
    key: "carnets",
    cuadro: "A4",
    nombre: "Carnets con código verificable",
    resuelve:
      "Cada carnet lleva un código que, al escanearlo, abre una página que dice si esa persona es socia y está al día. El código es azaroso y se guarda cifrado: no sale del número de socio, no revela datos y se puede anular si el carnet se pierde. Diseñás el frente y el dorso con tus propios datos variables.",
    pantallas: ["Emisión y reemisión", "Diseñador de la credencial", "Pedidos de impresión", "Aviso de moroso al escanear"],
  },
  {
    key: "correos",
    cuadro: "A5",
    nombre: "Correos con tu firma",
    resuelve:
      "Los avisos que manda el sistema salen con el nombre y la firma de tu organización, no con la de la plataforma. Queda registro de cada envío, así sabés si el mail de la cuota realmente salió.",
    pantallas: ["Firma y remitente propios", "Registro de envíos", "Envío de prueba"],
  },
  {
    key: "permisos",
    cuadro: "A6",
    nombre: "Equipo y permisos",
    resuelve:
      "Sumás a quien te ayuda con el permiso justo. Quien administra los socios no toca por eso las reservas ni los cobros: el permiso es por módulo. Y una misma persona puede tener más de un espacio de trabajo y cambiar entre ellos.",
    pantallas: ["Roles por módulo", "Varios espacios por persona", "Ingreso con Google"],
  },
];

/**
 * Lo que una institución usa de las otras aplicaciones de DNX Suite.
 *
 * No son módulos de FOTOFFICE ni se encienden desde su panel: viven en su propia aplicación,
 * con la misma cuenta. Se cuentan acá porque forman parte de la propuesta a una institución, y
 * por eso cada ficha dice de qué aplicación viene. Las claves no pueden chocar con el registro
 * (lo controla `catalogo.test.ts`). Lo que la aplicación todavía no hace va en `pendiente`.
 */
export const MODULOS_DE_LA_SUITE: (FichaModulo & { app: string; dominio: string; pendiente?: string })[] = [
  {
    key: "concursos",
    cuadro: "S1",
    app: "FotoRank",
    dominio: "fotorank.dnxsuite.com",
    nombre: "Concursos fotográficos",
    resuelve:
      "La institución arma su organización y publica el concurso con sus bases, sus categorías y sus fechas. Los participantes se inscriben y suben sus fotos desde la página del concurso; ustedes admiten las obras, invitan a los jurados y les asignan categorías. Cada jurado evalúa desde su propio portal —por puntaje, sí o no, selección con cupo o por criterios— y los resultados se publican cuando están cerrados, con diplomas verificables.",
    pantallas: [
      "Concurso con bases versionadas y categorías",
      "Inscripción y subida de fotos",
      "Admisión de obras",
      "Jurados invitados, asignados por categoría",
      "Portal del jurado para evaluar",
      "Resultados públicos, ganadores y diplomas",
    ],
    pendiente:
      "cobrar la inscripción en línea. Hoy un concurso con inscripción gratuita funciona de punta a punta; el pago con Mercado Pago dentro de FotoRank todavía no está conectado.",
  },
  {
    key: "muestras",
    cuadro: "S2",
    app: "Muestras Fotográficas",
    dominio: "muestrasfotograficas.com",
    nombre: "Muestras fotográficas",
    resuelve:
      "Cada muestra tiene su ficha pública con fechas, sede y mapa, una página por obra y por autor, la inauguración con confirmación de asistencia y el libro de visitas. Se puede abrir una convocatoria para recibir obras, hacer la curaduría y la selección, preparar el montaje con fichas de sala con código QR y difundirla con piezas para redes. Si la muestra sale de un concurso de FotoRank, las obras se traen de ahí.",
    pantallas: [
      "Ficha pública con fechas, sede y mapa nacional",
      "Obras y autores, cada uno con su página",
      "Convocatoria, curaduría y selección",
      "Montaje y fichas de sala con QR",
      "Inauguración y libro de visitas",
      "Piezas para redes y difusión",
    ],
    pendiente:
      "es un módulo propio del panel de la institución. Muestras Fotográficas es un portal de toda la suite: cada muestra se propone ahí y DNX la aprueba antes de publicarla. La venta de obras todavía no está habilitada.",
  },
];

/** Lo que está previsto y todavía no se puede usar. Se muestra sin revelar, nunca como promesa. */
export const EN_CONSTRUCCION: {
  cuadro: string;
  nombre: string;
  resuelve: string;
  /** Nombre del ícono. Lo resuelve `components/landing/iconos.tsx`. */
  icono: string;
}[] = [
  {
    cuadro: "16",
    icono: "eventos",
    nombre: "Eventos",
    resuelve: "Salidas, charlas y encuentros con inscripción y lista de asistencia.",
  },
  {
    cuadro: "18",
    icono: "muestras",
    nombre: "Muestras dentro del panel",
    resuelve:
      "Que las muestras de la institución se carguen desde FOTOFFICE y aparezcan en su sitio. Hoy se arman en Muestras Fotográficas, la aplicación de DNX Suite.",
  },
  {
    cuadro: "19",
    icono: "transparencia",
    nombre: "Transparencia",
    resuelve: "Publicar el balance y la rendición para que el socio vea en qué se usó su cuota.",
  },
  {
    cuadro: "21",
    icono: "cobros",
    nombre: "Cobro en línea de las cuotas",
    resuelve:
      "Que el cliente pague cada cuota del pedido desde su enlace, con un recordatorio antes del vencimiento, y lo que le tenés que pagar a cada proveedor por trabajo.",
  },
];

/** Cómo se empieza. Es una secuencia real: sin el paso anterior el siguiente no existe. */
export const PASOS = [
  {
    numero: "1",
    icono: "espacio",
    titulo: "Creás tu espacio",
    texto:
      "Entrás con tu cuenta y el sistema arma tu espacio de trabajo. Cargás el nombre, el logo, la ciudad y a qué te dedicás. Eso es lo que después se ve en tu sitio, en tus correos y en el carnet de tus socios.",
  },
  {
    numero: "2",
    icono: "interruptor",
    titulo: "Encendés lo que usás",
    texto:
      "Nada viene puesto. Un estudio prende Reservas y Cursos; una asociación prende Socios y Cuotas. Lo que está apagado no aparece en el menú ni en el portal: no hay pantallas a medio hacer esperándote cada mañana.",
  },
  {
    numero: "3",
    icono: "puerta",
    titulo: "Se abre la puerta de afuera",
    texto:
      "Tu espacio queda con un sitio público y un portal privado. Por el sitio entran los clientes a pedirte una cotización o a anotarse a un curso; por el portal entran tus socios a ver su carnet y pagar la cuota.",
  },
] as const;
