/**
 * Buscador por palabra clave de los paneles («Pedidos escolares», «Impresiones»): un pedido coincide
 * si cada palabra escrita aparece en cualquier dato del pedido — nombre, correo, teléfono, número de
 * pedido, curso, colegio, lote, fechas o cualquier otro texto que traiga. Sin acentos ni mayúsculas.
 *
 * - Los números se buscan también sin signos: «3454-073061», «(345) 4073061» o «#7096» encuentran el
 *   teléfono o el pedido aunque estén guardados de otra forma.
 * - Las fechas guardadas como «2026-11-26T…» se encuentran también como «26/11» o «26/11/2026».
 *
 * Funciones puras: se pueden probar y usar en el navegador.
 */

const PROFUNDIDAD_MAXIMA = 6;

export function normalizarTexto(texto: string): string {
  return texto.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

const FECHA_ISO = /^(\d{4})-(\d{2})-(\d{2})(?:[T ]|$)/;

/** «2026-11-26T15:00:00Z» → «26/11/2026» (para que se encuentre como se lee en pantalla). */
function fechaLegible(texto: string): string | null {
  const m = FECHA_ISO.exec(texto);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : null;
}

/** Todos los textos y números de un valor (un pedido entero), recorriendo objetos y listas. */
export function textosDe(valor: unknown, salida: string[] = [], profundidad = 0): string[] {
  if (valor == null || profundidad > PROFUNDIDAD_MAXIMA) return salida;
  if (typeof valor === "string") {
    if (valor) salida.push(valor);
    const fecha = fechaLegible(valor);
    if (fecha) salida.push(fecha);
  } else if (typeof valor === "number" || typeof valor === "bigint") {
    salida.push(String(valor));
  } else if (Array.isArray(valor)) {
    for (const v of valor) textosDe(v, salida, profundidad + 1);
  } else if (typeof valor === "object") {
    for (const v of Object.values(valor as Record<string, unknown>)) textosDe(v, salida, profundidad + 1);
  }
  return salida;
}

/** Prepara un pedido para buscar muchas veces: su texto normalizado y sus dígitos. */
export function indiceDeBusqueda(valor: unknown): { texto: string; digitos: string } {
  const textos = textosDe(valor);
  return {
    texto: normalizarTexto(textos.join(" \u0001 ")),
    // Los dígitos de cada dato por separado, así un número no se arma pegando dos datos distintos.
    digitos: textos.map((t) => t.replace(/\D/g, "")).filter(Boolean).join(" "),
  };
}

export function palabrasDe(busqueda: string): string[] {
  return normalizarTexto(busqueda).split(/\s+/).filter(Boolean);
}

/** ¿Cada palabra buscada aparece en el pedido? Sin palabras, coincide todo. */
export function coincideConLaBusqueda(indice: { texto: string; digitos: string }, busqueda: string): boolean {
  const palabras = palabrasDe(busqueda);
  return palabras.every((w) => {
    if (indice.texto.includes(w)) return true;
    const numero = w.replace(/[\s#()+./-]/g, "");
    return /^\d+$/.test(numero) && numero.length > 0 && indice.digitos.includes(numero);
  });
}

/** Atajo: ¿el valor coincide con la búsqueda? (para listas chicas; en listas grandes usar el índice). */
export function buscarEnTodo(valor: unknown, busqueda: string): boolean {
  if (palabrasDe(busqueda).length === 0) return true;
  return coincideConLaBusqueda(indiceDeBusqueda(valor), busqueda);
}
