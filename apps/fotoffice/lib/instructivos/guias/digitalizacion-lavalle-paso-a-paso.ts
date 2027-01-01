import type { Instructivo } from "../tipos";
import { DIGITALIZACION_MODULE_KEY } from "@/lib/digitalizacion/constants";

/** Guía propia de DNX Estudio: el circuito del punto de recepción de Lavalle 525. */
export const guia: Instructivo = {
  slug: "digitalizacion-lavalle-paso-a-paso",
  titulo: "Digitalización en Lavalle, paso a paso",
  resumen: "Desde que llega el material hasta que el cliente recibe sus videos y se lleva los cassettes",
  seccion: "Digitalización",
  moduleKey: DIGITALIZACION_MODULE_KEY,
  // DNX Estudio.
  soloWorkspaceId: "cmv5z6qxwwmmhf0q5gp8qja1j",
  minutos: 8,
  pasos: [
    {
      titulo: "Recibí el material",
      texto: [
        "El bot arma el pedido y avisa en el grupo de Telegram de Lavalle qué día quiere ir el cliente. Contestá con «Sí, puede», «Otro horario» o «Ese día no».",
        "Cuando llega, entrá a Pedidos, buscá al cliente y abrí su pedido.",
        "Contá los cassettes y comprobá que sea la misma cantidad que dice el pedido. Numeralos con una etiqueta: 1, 2, 3…",
        "Pedile el correo y cargalo en su ficha de contacto. Con el correo, los videos se le mandan solos.",
        "Abrí el trabajo de digitalización desde el pedido y en «Recorrido» pasalo a «Material recibido». En la nota podés poner cuántos cassettes te dejó, por ejemplo: «Recibí 2 VHS».",
        "Si el cliente llegó sin pedido, pedile que escriba al WhatsApp del estudio y elija Lavalle. Un pedido cargado a mano no queda asociado a Lavalle y tu parte no se anota sola. Si ya lo cargaste a mano, avisale a Daniel.",
      ],
      nota: "No lo pases a mano a «Grabado». Esa etapa se marca sola cuando terminás de grabar todos los cassettes.",
    },
    {
      titulo: "Registrá la seña",
      texto: [
        "Si pagó con el enlace de Mercado Pago, se anota sola. Si pagó por transferencia o en efectivo, la cargás vos.",
        "En el pedido tocá «Registrar cobro». Poné el «Importe» y la «Fecha» en que pagó.",
        "Elegí el «Medio». Viene puesto «Efectivo»: si fue transferencia, cambialo.",
        "Si te mandó el comprobante, subilo. Tocá «Registrar cobro» y esperá a ver «Cobro registrado».",
      ],
      sistema: [
        "Si te paga en efectivo, ese dinero queda en tus manos. En un pedido de Lavalle, al elegir «Efectivo» el sistema lo descuenta solo de lo que se te tiene que pagar.",
      ],
    },
    {
      titulo: "Grabá los cassettes",
      texto: [
        "En el pedido, tarjeta «Digitalización», tocá «● Grabar». Así el trabajo ya viene elegido.",
        "Usá Chrome o Edge en la computadora y revisá que se vea la imagen y se mueva la barra del sonido. Con «Monitorear audio» podés escuchar.",
        "Comprobá el número de cassette. Poné la cinta rebobinada, tocá «● Grabar» y dale Play a la casetera.",
        "Cuando la cinta termina, se corta sola después de 5 minutos sin imagen. También podés tocar «Detener».",
        "Repetí con cada cassette.",
        "Si es un DVD de video, en la misma pantalla abrí la pestaña «DVD y CD», elegí el trabajo y tocá «Elegir la carpeta del DVD». Se sube solo.",
        "Si un cassette no funciona, seguí los pasos de «Si uno o varios cassettes no se pueden grabar», más abajo.",
      ],
      nota: "Esperá a leer «Grabación terminada y subida» antes de cerrar la página o apagar la computadora.",
    },
    {
      titulo: "Si uno o varios cassettes no se pueden grabar",
      texto: [
        "Hay que registrarlos en el sistema, de a uno. Si no, los sigue esperando y no manda los videos.",
        "Probá en la casetera un cassette que ya haya andado bien. Si ése tampoco anda, el problema es la casetera o un cable: no registres nada y avisale a Daniel.",
        "Separá los que fallan, con su número en la etiqueta. Se le devuelven al cliente.",
        "Abrí el pedido y entrá al trabajo de digitalización. Si ese número ya tiene una grabación de prueba que salió mal, tocá «Descartar» en esa grabación. Se borra y no se recupera.",
        "Tocá «Registrar cassette que no se pudo digitalizar». Revisá el «Tipo» y el «N.°», elegí el «Motivo» y tocá «Registrar».",
        "Leé el mensaje que aparece al lado del botón. Si dice «se descontaron … del pedido», el precio ya se corrigió solo.",
        "Si dice «Quedó una tarea en el pedido para resolverlo a mano», el cassette quedó registrado pero el precio no bajó. No lo registres de nuevo: destildá «Enviar automáticamente», avisale a Daniel y no cobres el resto hasta que lo corrija.",
        "Si dice «ya está registrado en este trabajo», ese número ya está en la lista. Si lo ves como «No se pudo digitalizar», ya está hecho. Si es una grabación fallida, descartala y registralo otra vez.",
        "Repetí con cada cassette que falló. Al final la cuenta tiene que dar completa: por ejemplo, 4 grabados y 3 que no se pudieron son 7 de 7.",
        "Si te equivocaste, tocá «Quitar» al lado de ese cassette.",
      ],
      sistema: [
        "Un cassette que no se pudo grabar se cobra 2.000 pesos, no el precio completo.",
        "El cliente ve en su página y en el correo qué cassettes no se pudieron y por qué.",
      ],
      nota: "Si no se pudo grabar ninguno, registralos igual y avisale a Daniel. Como no hay videos, al cliente no le llega ningún correo: hay que escribirle.",
    },
    {
      titulo: "Mandale los videos al cliente",
      texto: [
        "El sistema convierte cada grabación. Puede tardar un rato largo, parecido a lo que dura la cinta. Cuando dice «Listo», tocá «Ver video» y revisá que esté bien.",
        "Si el cliente tiene correo, no hay que hacer nada: sale solo unos 30 minutos después de que esté listo el último cassette. Para no esperar, tocá «Enviar al cliente».",
        "Si no tiene correo, no sale solo: tocá «Copiar enlace», confirmá y pegalo en su WhatsApp.",
        "Si compró un pendrive, enchufalo a la computadora y en el trabajo tocá «Guardar en carpeta o pendrive».",
      ],
      sistema: [
        "Si el cliente todavía debe el resto, le llega el enlace pero no puede ver ni descargar hasta pagar.",
        "El cliente tiene 30 días para descargar los videos. Después se borran.",
      ],
      nota: "Pasar el trabajo a «Listo para retirar» no manda los videos. Y cada vez que tocás «Copiar enlace» o «Reenviar», el enlace anterior deja de funcionar: mandale siempre el último.",
    },
    {
      titulo: "Cobrá el resto y entregá",
      texto: [
        "Cuando el cliente va a retirar, abrí el pedido y mirá el «Saldo».",
        "Si debe algo, tocá «Registrar cobro», poné el importe y elegí bien el medio, igual que con la seña. Si es transferencia, pedile el comprobante.",
        "Devolvele los cassettes originales y el pendrive, si compró.",
        "Abrí el trabajo y en «Recorrido» pasalo a «Material original retirado». Si hay otro trabajo por el pendrive, pasalo también.",
        "Volvé al pedido y tocá «Marcar completado».",
      ],
      sistema: ["Apenas queda pago, los videos se habilitan solos para el cliente."],
      nota: "El sistema no te deja entregar si el pedido debe dinero. Primero se registra el cobro y después se marca el retiro.",
    },
    {
      titulo: "Mirá tu parte",
      texto: [
        "Tu parte se anota sola cuando el pedido está pagado entero. Por eso es importante cargar todos los cobros. La ves en «Mi cuenta» (fotoffice.com/mi-cuenta).",
      ],
    },
  ],
};
