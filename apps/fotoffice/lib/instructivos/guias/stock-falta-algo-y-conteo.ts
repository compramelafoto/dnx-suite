import type { Instructivo } from "../tipos";
import { SALES_CATALOG_ACTION } from "@/lib/permissions/actions";
import { SALES_MODULE_KEY } from "@/lib/sales/constants";

export const guia: Instructivo = {
  slug: "stock-falta-algo-y-conteo",
  titulo: "Falta algo y el conteo de los lunes",
  resumen:
    "Anotar lo que falta, contar el stock los lunes (el ribbon también) y seguir la propuesta de compra hasta que la mercadería llega.",
  seccion: "Stock",
  moduleKey: SALES_MODULE_KEY,
  accion: SALES_CATALOG_ACTION,
  minutos: 6,
  pasos: [
    {
      titulo: "Cuando falta algo, anotalo en el momento",
      texto: [
        "En «Mi día», arriba, tocá «Falta algo».",
        "En «¿Qué falta?» escribí unas letras y elegí el producto. Si no está en la lista, tocá «Anotar así».",
        "En «¿Qué pasó?» elegí «Queda poco», «Se terminó» o «Un cliente lo pidió y no había». El comentario es opcional. Tocá «Guardar».",
      ],
      sistema: [
        "Queda anotado quién lo cargó y cuándo, y se tiene en cuenta para el conteo y para la compra. Si ya lo habías anotado hoy, no se repite.",
      ],
      nota: "Anotá también lo que un cliente pidió y no había, aunque no lo vendamos nunca: es la única forma de enterarnos. El botón aparece cuando hay una persona a cargo de Stock.",
    },
    {
      titulo: "También desde Telegram, con /falta",
      texto: [
        "En el chat del bot de los agentes escribí /falta y qué falta. Por ejemplo: /falta sobres 19x24.",
        "Se anota enseguida como «Queda poco». Si fue otra cosa, tocá «Se terminó» o «Un cliente lo pidió y no había».",
        "Si hay varios productos parecidos, tocá el que corresponde o «Ninguno, anotar así».",
      ],
    },
    {
      titulo: "El lunes: la tarea «Contar stock»",
      texto: [
        "Los lunes desde las 8:00, a quien está a cargo de Stock le aparece en «Mi día» la tarea «Contar stock (unos 2 minutos)», y le llega el aviso por Telegram con el botón «Contar ahora».",
        "Son como mucho 6 productos. Siempre van el kit Kodak 305 y los sobres 19x24; el resto es lo que más hace falta mirar esa semana.",
        "Si arriba aparece «¿Llegó algo de esto?», marcá primero lo que ya llegó y corregí la cantidad si vino otra. No lo cargues además con «Recibir pedido»: se contaría dos veces.",
      ],
    },
    {
      titulo: "Cómo contar el ribbon de la Kodak",
      texto: [
        "En «Rollos sin abrir» poné cuántos rollos cerrados hay. No cuentes el que está puesto en la impresora. Cada rollo son 320 copias (un kit trae 2).",
        "En «La impresora marca … copias» poné las copias que le quedan al rollo puesto: es el número que muestra la impresora (en la computadora, «Remain»).",
        "No multipliques ni sumes: la cuenta la hace FOTOFFICE. Si no hay rollos cerrados, escribí 0.",
      ],
      nota: "Por ejemplo: 1 rollo cerrado y la impresora marca 212. Escribís 1 y 212, y son 532 copias.",
    },
    {
      titulo: "El resto de los productos, y «Listo»",
      texto: [
        "Lo que viene en paquetes se carga en dos casilleros: «Paquetes de …» (los cerrados) y «Sueltos». Lo demás, en «Unidades».",
        "Completá todos los casilleros (si no hay, 0) y tocá «Listo». Contá lo que hay de verdad, aunque no coincida con lo que esperabas.",
      ],
      sistema: [
        "El stock queda igual a lo que contaste. Si una diferencia es grande (más del 15 % y al menos 10 unidades), le llega un aviso a Daniel, que puede deshacer ese ajuste. No es para retarte: sirve para ver si algo se gasta sin anotarse.",
        "Si el lunes no se contó, el martes a las 10:00 llega un recordatorio y el miércoles a las 10:00 pasa a Daniel.",
      ],
    },
    {
      titulo: "La propuesta de compra: revisala y mandala",
      texto: [
        "Llega el lunes después del conteo. Si no se contó, el martes desde las 12:00, con la marca «Sin conteo esta semana». Si algo está por terminarse, puede llegar cualquier día como «Urgente».",
        "Está en «Mi día» → «Para aprobar». Cada renglón dice por qué conviene comprarlo. Podés cambiar la cantidad (en unidades) y tocar «Guardar», «Sacar» un renglón o «Agregar producto».",
        "Cuando esté bien, tocá «Mandar a Daniel».",
      ],
      sistema: [
        "Las cantidades las calcula FOTOFFICE según lo que se gasta; la inteligencia artificial sólo escribe el porqué.",
        "Si en 48 horas no la mandaste, le llega a Daniel tal como está.",
      ],
    },
    {
      titulo: "Daniel decide",
      texto: [
        "Daniel puede aprobarla, descartarla o pedir un cambio (con «Corregir» o respondiendo el mensaje de Telegram).",
        "Si pide un cambio, la propuesta vuelve a tu «Mi día» con «Lo que pidió cambiar Daniel». Corregila y mandala de nuevo.",
      ],
    },
    {
      titulo: "Aprobada: hacé el pedido y marcalo",
      texto: [
        "Encargale al proveedor como siempre: FOTOFFICE no le escribe ni le compra a nadie.",
        "En la tarjeta de «Mi día», tocá «Pedido» en cada renglón que encargaste, o «No se pide» en el que no.",
        "Cuando llega la mercadería, cargala en «Stock» → «Recibir pedido», o marcala en el conteo del lunes.",
      ],
      sistema: [
        "Si no llega en los días que tarda el proveedor más 2, te aparece en «Mi día» la tarea «Preguntar si llegó». Si 5 días después sigue sin llegar, le avisa a Daniel.",
      ],
    },
  ],
};
