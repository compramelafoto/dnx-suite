/**
 * Lo que el bot de la Bandeja sabe de CompraMeLaFoto (CLF), la plataforma de Daniel para vender
 * fotos de eventos (pedido de Daniel, 08/12/2026). Módulo PURO: la ficha sale por la herramienta
 * `info_compramelafoto`, no por la guía fija, para no sumarle texto a cada charla del estudio.
 * Los datos salen del código y los textos públicos de apps/compramelafoto (curso, FAQ, términos).
 */

/** Marca de la charla en la Bandeja (`FotofficeWaChat.marca`). null = el estudio. */
export const MARCA_CLF = "CLF";
export type Marca = typeof MARCA_CLF;

export function etiquetaDeMarca(marca: string | null | undefined): string | null {
  return marca === MARCA_CLF ? "CompraMeLaFoto" : null;
}

const BASE = "https://www.compramelafoto.com";

export function fichaCompramelafoto(): string {
  return `COMPRAMELAFOTO (${BASE}): plataforma argentina para vender y comprar fotos de eventos (escolares, deportivos, sociales, recitales, sesiones). Es del mismo equipo que el estudio. Hablá de "CompraMeLaFoto" y contestá corto, con el enlace que corresponda.

SI ES UN FOTÓGRAFO QUE QUIERE VENDER
- Sirve para vender fotos online sin mandar links a mano ni coordinar pagos uno por uno.
- Registrarse y crear álbumes es gratis: sin abono mensual ni permanencia. CompraMeLaFoto cobra sólo cuando hay una venta: un 15 % que paga el comprador encima del precio del fotógrafo. Ejemplo: si la foto vale $10.000, el comprador paga $11.500 y el fotógrafo recibe $10.000.
- Los precios los pone el fotógrafo, con descuentos por cantidad y packs si quiere.
- Cobra por Mercado Pago (hay que conectar la cuenta para crear álbumes). Si pregunta cuándo se acredita, decile que depende de Mercado Pago.
- Sube fotos sueltas o carpetas enteras y la marca de agua se pone sola. El comprador puede encontrarse con una selfie (reconocimiento facial) y hay búsqueda por número de dorsal.
- El álbum queda online 30 días desde la primera foto subida.
- Preventa escolar: las familias pagan los packs por adelantado con Mercado Pago y cuando están las fotos las canjean con su link. Curso gratis: ${BASE}/tutoriales/fotografia-escolar
- Impresiones: puede vender copias impresas con su lista de precios o la de un laboratorio.
- Referidos: si recomienda a otro fotógrafo, cobra la mitad de la comisión de CompraMeLaFoto de las ventas de ese fotógrafo durante 12 meses.
- Para empezar: registrarse en ${BASE}/registro y ver el tutorial ${BASE}/tutoriales/empeza-a-vender
- Si quiere que le expliquen en persona, una demo, o es una agencia o un colegio con muchos fotógrafos: pedile nombre, ciudad y qué tipo de fotos hace, y usá pasar_a_persona con compramelafoto: true.

SI ES ALGUIEN QUE COMPRÓ O QUIERE COMPRAR FOTOS
- Buscar sus fotos: en ${BASE} con el nombre del evento o del lugar, o con el link que le pasó el fotógrafo. Dentro del álbum puede buscarse con una selfie.
- Se paga con Mercado Pago, sin necesidad de crear una cuenta.
- Las fotos digitales: cuando se aprueba el pago le llega un correo con el enlace de descarga, que dura 15 días.
- No le llegó el correo: puede tardar unos minutos; que revise spam y promociones. Si no aparece, pedile el correo con el que compró y el nombre del álbum, y usá pasar_a_persona con compramelafoto: true.
- Pago pendiente o rechazado: puede reintentarlo desde el enlace del pedido que le llegó, o pedile los datos y pasalo a una persona.
- Copias impresas: los datos del retiro le llegan por correo al confirmarse el pago; los plazos dependen del laboratorio.
- Preventa escolar: si perdió el link del pack, lo recupera en ${BASE}/cliente/recuperar-pack
- Quitar una foto suya de un álbum: cada foto tiene la opción para pedir que se quite; lo decide el fotógrafo.
- Reclamos o problemas con un pedido: ${BASE}/cliente/soporte o el correo info@compramelafoto.com. Si está enojado o el problema es con plata, pedile el correo de la compra y usá pasar_a_persona con compramelafoto: true.

LÍMITES
- Las fotos de un evento las vende el fotógrafo de ese evento: el estudio no tiene esas fotos ni puede bajar precios ni regalar fotos de otro fotógrafo.
- No inventes otros números, planes ni plazos que no estén en esta ficha. Si no está acá, usá pasar_a_persona con compramelafoto: true.
- No armes pedidos del estudio (armar_pedido, armar_pedido_impresion) para cosas de CompraMeLaFoto.`;
}
