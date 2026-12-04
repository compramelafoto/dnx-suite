/**
 * Copias que una familia escolar compra aparte de su pack (los «¿Sumás más fotos?» del canje o una
 * compra común en la galería del colegio). Son pedidos propios, sin `redeemsOrderId`, así que antes
 * no salían en la descarga de «Pedidos escolares»: la fotógrafa imprimía el canje y la copia pagada
 * quedaba olvidada en «Impresiones» (San Patricio, 26/11/2026).
 *
 * Reglas puras: a qué canje (alumno) va cada compra extra.
 */

export type CanjeDeLaFamilia = { id: number; email: string | null; createdAt: Date };
export type CompraExtra = { id: number; email: string | null; createdAt: Date };

export const normalizarEmail = (e: string | null | undefined) => (e ?? "").trim().toLowerCase();

/** «15x21 cm», «10 x 15»: una copia. «Librito» o vacío es un diseño, que se arma aparte. */
export function esTamanoDeCopia(size: string | null | undefined): boolean {
  return /\d\s*x\s*\d/i.test(size ?? "");
}

/**
 * La misma foto en la misma medida y acabado, pedida en el pack y otra vez como extra, es un solo
 * archivo con más copias (si no, el ZIP tendría dos archivos con el mismo nombre).
 */
export function unirCopiasIguales<T extends { photoId: number; quantity: number; size?: string | null; finish?: string | null }>(
  items: readonly T[],
): T[] {
  const salida: T[] = [];
  const porClave = new Map<string, number>();
  for (const it of items) {
    const k = `${it.photoId}|${(it.size ?? "").trim().toLowerCase()}|${(it.finish ?? "").trim().toLowerCase()}`;
    const i = porClave.get(k);
    if (i == null) {
      porClave.set(k, salida.length);
      salida.push(it);
    } else {
      salida[i] = { ...salida[i], quantity: Number(salida[i].quantity || 0) + Number(it.quantity || 0) };
    }
  }
  return salida;
}

/**
 * A qué canje va cada compra extra: al último canje de la misma familia (mismo correo) hecho antes
 * de la compra, que es el alumno cuyas fotos estaba mirando. Si compró antes de canjear, al primero.
 * Las compras de un correo sin canje en el álbum no se asignan.
 */
export function asignarExtrasACanjes(canjes: CanjeDeLaFamilia[], extras: CompraExtra[]): Map<number, number> {
  const porEmail = new Map<string, CanjeDeLaFamilia[]>();
  for (const c of canjes) {
    const k = normalizarEmail(c.email);
    if (!k) continue;
    porEmail.set(k, [...(porEmail.get(k) ?? []), c]);
  }
  for (const lista of porEmail.values()) lista.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id - b.id);

  const salida = new Map<number, number>();
  for (const e of extras) {
    const lista = porEmail.get(normalizarEmail(e.email));
    if (!lista?.length) continue;
    const antes = lista.filter((c) => c.createdAt.getTime() <= e.createdAt.getTime());
    salida.set(e.id, (antes.length ? antes[antes.length - 1] : lista[0]).id);
  }
  return salida;
}
