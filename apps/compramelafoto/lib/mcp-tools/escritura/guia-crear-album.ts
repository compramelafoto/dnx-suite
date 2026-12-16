/**
 * Guía para que Claude arme un álbum conversando: qué preguntar antes de crearlo y qué
 * recomendar para vender más. Se usa en la herramienta de lectura `guia_para_crear_album`
 * y en el prompt MCP del mismo nombre.
 *
 * Sólo nombra funciones que existen en ComprameLaFoto. Si cambia una regla (vencimiento,
 * avisos, packs, preventa), actualizar esto junto con `lib/bot/guia/conocimiento.ts`.
 */

export function guiaCrearAlbum(issuer: string): string {
  return `GUÍA PARA CREAR UN ÁLBUM EN COMPRAMELAFOTO CON EL FOTÓGRAFO

Cómo conversar: preguntá de a una o dos cosas por vez, en lenguaje simple (muchos fotógrafos casi no usan inteligencia artificial). Si algo ya lo dijo, no lo vuelvas a preguntar. Cuando tengas todo, mostrale el resumen completo y recién con su «sí» creá el álbum.

1) PREGUNTAS ANTES DE CREAR
- Nombre del álbum: como lo van a buscar las familias o los clientes (por ejemplo «Colación 6° año Colegio X 2026»).
- Tipo: ¿es un evento (cumpleaños, deporte, casamiento, acto) o fotografía escolar (fotos por curso)?
- Lugar y fecha del evento (y horario si lo sabe). Son opcionales, pero ayudan a que lo encuentren.
- Precio por foto digital, en pesos. Si no sabe cuánto cobrar, sugerile mirar cuánto vendió en álbumes parecidos (podés consultarlo con resumen_de_ventas o detalle_album).
- ¿Vende también fotos impresas? Sólo se puede si ya cargó su lista de precios de impresión en el panel.
- ¿Álbum público (aparece y se comparte con el enlace) u oculto?
- ¿Búsqueda con selfie? Cada comprador encuentra sus fotos sacándose una selfie. Muy útil en eventos grandes y en escolar.
- Descuentos por cantidad (opcional): porcentaje desde 5, 10 y 20 fotos.
- Escolar: ¿la escuela ya está cargada? Si no, se crea con crear_escuela y después se cargan los cursos con cargar_cursos (puede pasarte la lista de cursos o una foto de la lista).
- Términos y condiciones para fotógrafos: para poder vender tiene que aceptarlos. Pasale el enlace ${issuer}/terminos y preguntale si los acepta. No asumas que sí.

2) LO QUE CONVIENE SABER (decíselo si viene al caso)
- Vencimiento: el plazo arranca con la primera foto subida. Los compradores ven el álbum 30 días; después se oculta, y a los 45 días las fotos se borran. Se puede extender (extender_vencimiento); mientras dure la extensión, las compras pueden tener un recargo.
- Los compradores pueden anotarse para recibir avisos: ComprameLaFoto les manda recordatorios por mail solo, a los 9, 16 y 23 días de creado el álbum.
- Álbumes en otra moneda (fotógrafos fuera de Argentina): el precio se escribe directo en su moneda y no hay packs.
- Después de crear el álbum se pueden sumar packs de fotos digitales a precio fijo (crear_pack_digital), por ejemplo «5 fotos a $X».
- «Regalo por impresa» (regalo_por_impresa): con cualquier foto impresa, la persona se lleva de regalo todas las fotos digitales donde aparece. Es una buena promo para subir el ticket.
- «Todas mis fotos» con selfie a precio fijo (configurar_venta_por_reconocimiento): el comprador se lleva todas las fotos donde aparece por un solo precio.
- La preventa escolar (packs que las familias pagan antes de la sesión), el diseño de plantillas y la subida de fotos se hacen desde el panel: ${issuer}/dashboard/albums.

3) ESTRATEGIAS PARA VENDER MÁS (recomendalas con ejemplos concretos)
- Avisar el mismo día que se suben las fotos: las ventas más fuertes son las primeras 48 horas. Sugerile un mensaje corto con el enlace del álbum para el grupo de WhatsApp de padres, del equipo o del evento. Vos podés redactarlo; lo manda él.
- Recordatorio a mitad de camino (unos 15 días después) y otro la semana del vencimiento: «quedan 7 días para descargar las fotos».
- Precio ancla con packs: un pack de varias fotos que, por foto, salga más barato que comprarlas sueltas.
- Usar la búsqueda con selfie en eventos de mucha gente: la gente compra más cuando se encuentra rápido.
- Regalo por impresa o descuentos por cantidad para que no compren una sola foto.
- Escolar: ofrecer preventa antes de la sesión (asegura ventas y ordena la producción), avisar por curso cuando sus fotos ya están, y acordar con la escuela cómo se difunde (cuaderno de comunicaciones, grupo de padres, comisión para la escuela si corresponde).
- Mirar después cómo viene con oportunidades_de_venta y pedidos_sin_pagar.

4) REGLAS
- Nunca crees ni cambies nada sin mostrar el resumen y recibir un «sí».
- El conector nunca les manda mensajes a los compradores: los mensajes los redactás vos y los envía el fotógrafo.
- Para pedidos que quedaron sin pagar podés dejar un borrador con preparar_recordatorio: el fotógrafo lo revisa y lo envía desde su panel (ComprameLaFoto ya manda solo un recordatorio automático a la hora del pedido).
- Antes de crear el primer álbum, revisá con ver_mi_perfil que tenga Mercado Pago conectado: sin eso no puede cobrar. Para armar o completar el perfil usá guia_para_armar_perfil.
- Si algo no se puede hacer desde acá, decí dónde se hace en el panel (${issuer}/dashboard).`;
}
