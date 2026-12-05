import type { Instructivo } from "../tipos";
import { SALES_MODULE_KEY } from "@/lib/sales/constants";
import { SALES_CATALOG_ACTION } from "@/lib/permissions/actions";

export const guia: Instructivo = {
  slug: "ventas-lista-precios-laboratorio",
  titulo: "Cargar la lista de precios nueva de un laboratorio",
  resumen:
    "Cuando un laboratorio (La Isla, Fotolag, Román…) manda su lista nueva: ChatGPT la pasa a un archivo CSV, la subís, revisás y con un botón se actualizan los costos y los precios en todo FOTOFFICE.",
  seccion: "Ventas",
  moduleKey: SALES_MODULE_KEY,
  accion: SALES_CATALOG_ACTION,
  minutos: 10,
  pasos: [
    {
      titulo: "Tené a mano la lista del laboratorio",
      texto: [
        "Guardá en la compu o en el celular el PDF (o las fotos) de la lista nueva que mandó el laboratorio.",
        "Fijate de qué mes es: lo vas a ver después como «vigencia».",
      ],
      nota: "Cargá una lista por vez y por laboratorio. Si llegaron dos (por ejemplo, La Isla y Román), hacé la guía dos veces.",
    },
    {
      titulo: "Entrá a Listas de proveedores",
      texto: [
        "En el menú, abrí Ventas → «Costos y márgenes». Arriba a la derecha tocá «Listas de proveedores».",
        "Abajo vas a ver las «Listas cargadas»: qué laboratorio, de qué mes y si ya está «Aplicada».",
      ],
      nota: "Si no ves «Costos y márgenes» en el menú, tu usuario no tiene permiso para cambiar precios. Pedíselo a Daniel.",
    },
    {
      titulo: "Elegí el laboratorio y copiá el texto para ChatGPT",
      texto: [
        "En «Cargar una lista nueva», en «1. Proveedor», elegí el laboratorio.",
        "Aparece el paso «2.» con un texto largo. Tocá «Copiar el texto»: el botón cambia a «¡Copiado!».",
      ],
      nota: "Si el laboratorio no está en la lista de proveedores, hay que darlo de alta antes en Configuración → Proveedores.",
    },
    {
      titulo: "Pedile a ChatGPT que arme el CSV",
      texto: [
        "Abrí ChatGPT y empezá un chat nuevo. Pegá el texto que copiaste y adjuntá el PDF o las fotos de la lista con el clip. Enviá.",
        "ChatGPT te devuelve un bloque de texto que empieza con «proveedor,vigencia,tipo,…». Ese es el CSV. Si te lo da como archivo, descargalo; si no, copiá todo el bloque.",
      ],
      sistema: [
        "El texto ya le explica a ChatGPT cómo separar medidas, terminaciones (brillo, mate, canvas…), precios por cantidad y, en fotolibros, tapas, hojas y cajas. No hace falta explicarle nada más.",
      ],
      nota: "Si la lista es larga, ChatGPT a veces corta a la mitad. Si notás que faltan secciones, pedile «seguí desde donde cortaste, con el mismo formato» y juntá las dos partes.",
    },
    {
      titulo: "Subí el CSV",
      texto: [
        "Volvé a FOTOFFICE. En «3. Subí el CSV que te devuelve (o pegalo abajo)», elegí el archivo o pegá el bloque en el recuadro.",
        "Debajo te dice cuántos renglones leyó y de qué mes es. Si dice «ojo: el CSV dice …» con otro nombre de proveedor, revisá que hayas elegido bien el laboratorio.",
        "Tocá «Cargar y emparejar».",
      ],
      nota: "Si aparecen renglones en rojo, ChatGPT armó mal alguna línea. Podés seguir igual (esas líneas no se cargan) o pedirle a ChatGPT que la corrija.",
    },
    {
      titulo: "Revisá con qué producto va cada renglón",
      texto: [
        "Ahora ves todos los renglones de la lista. A la derecha, en «Tus productos», dice a qué producto de DNX corresponde cada uno. «recordado» quiere decir que ya se usó en una lista anterior; «sugerido», que FOTOFFICE lo adivinó por el nombre: miralo con atención.",
        "Tocá «Sin producto» para ver los que no tienen pareja. Si alguno sí lo vendemos, tocá «+ Agregar producto», buscalo por nombre y elegilo. Si no lo vendemos, dejalo vacío: no pasa nada.",
        "Si un producto quedó con el renglón equivocado, tocá «Quitar» al lado y elegí el correcto.",
      ],
      sistema: [
        "FOTOFFICE recuerda cada pareja para ese laboratorio. La próxima lista del mismo laboratorio ya viene casi toda emparejada.",
      ],
      nota: "El número chico al lado de cada producto es el «factor»: casi siempre es 1. Sólo cambia cuando el laboratorio cobra por metro cuadrado (por ejemplo, 0,6 para un 60x100). Si no estás segura, no lo toques y preguntá.",
    },
    {
      titulo: "Mirá la vista previa antes de aplicar",
      texto: [
        "Más abajo está la «Vista previa»: cada producto con su costo de antes → el nuevo, y su precio de antes → el nuevo, con el porcentaje que sube.",
        "Prestá atención a los avisos en rojo: «el precio baja» o «sube más de 30 %». Casi siempre es un renglón mal emparejado; volvé arriba y revisalo.",
        "Los renglones grises con «su proveedor preferido no es éste» no van a cambiar: ese producto se compra a otro laboratorio.",
      ],
      sistema: [
        "El precio nuevo sale solo: costo nuevo más el margen que ya tiene cada producto, redondeado para dar vuelto (de a 100, 500 o 1.000 pesos según el monto).",
      ],
    },
    {
      titulo: "Aplicá la lista",
      texto: [
        "Si está todo bien, tocá «Aplicar la lista». Te dice cuántos costos y cuántos precios van a cambiar. Tocá «Sí, aplicar».",
        "Volvés a «Costos y márgenes» con el aviso en verde «Listo, se aplicó la lista».",
      ],
      sistema: [
        "Desde ese momento los precios nuevos valen en todo FOTOFFICE: el mostrador y el Cobrador, los presupuestos, los pedidos y los trabajos.",
        "La calculadora de fotolibros (en el mostrador y en presupuestos) usa sola las tapas, hojas y cajas de la última lista aplicada de cada laboratorio.",
        "Los pedidos al laboratorio ya calculan la ganancia con el costo nuevo.",
        "Lo que ya se vendió, se presupuestó o se señó antes no cambia: conserva el precio que tenía.",
      ],
      nota: "Si tenés dudas, no apliques: tocá «Volver». La lista queda «Sin aplicar» y la podés retomar con «Seguir» desde Listas de proveedores. Si la cargaste mal, tocá «Descartar» y empezá de nuevo.",
    },
    {
      titulo: "Lo que la lista no cambia sola",
      texto: [
        "Productos con talles o medidas con precio propio (el aviso «tiene talles con precio propio»): cambia el costo, pero el precio de cada talle se revisa a mano en el producto.",
        "Productos sin margen cargado («sin margen: sólo cambia el costo»): el precio queda igual. Para que se actualice, cargale el margen en «Costos y márgenes».",
        "Los precios de los pedidos de impresión por internet (Configuración → Impresiones) se cargan aparte, en esa pantalla.",
      ],
      nota: "Ante cualquier duda, antes de aplicar, mandale a Daniel una captura de la vista previa.",
    },
  ],
};
