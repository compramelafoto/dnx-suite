/**
 * Texto de «qué lleva el sobre» del QR único de entrega (puro, sin base):
 * «2× 13x18 · 1× 15x21 · 3 digitales». Las impresas van agrupadas por medida (mismo orden que
 * `textoDeContenido` de `lib/print-batches/impresos.ts`), después los libritos y al final los digitales.
 */

export type ItemDeContenido = { tipo: "DIGITAL" | "IMPRESA"; medida: string | null; cantidad: number };

function plural(n: number, uno: string, varios: string): string {
  return `${n} ${n === 1 ? uno : varios}`;
}

/**
 * Un ítem del canje es el librito cuando su medida (`OrderItem.size`) es «Librito», sin importar
 * mayúsculas ni espacios. Ese ítem y el diseño (`libritos`) son lo mismo: se cuenta una sola vez (el mayor de los dos).
 */
function esItemLibrito(it: ItemDeContenido): boolean {
  return it.tipo === "IMPRESA" && it.medida?.trim().toLowerCase() === "librito";
}

export function textoDeContenido(items: readonly ItemDeContenido[], libritos = 0): string {
  const porMedida = new Map<string, number>();
  let digitales = 0;
  let libritosDeItems = 0;
  for (const it of items) {
    if (!(it.cantidad > 0)) continue;
    if (it.tipo === "DIGITAL") {
      digitales += it.cantidad;
      continue;
    }
    if (esItemLibrito(it)) {
      libritosDeItems += it.cantidad;
      continue;
    }
    const medida = it.medida?.trim() || "Sin medida";
    porMedida.set(medida, (porMedida.get(medida) ?? 0) + it.cantidad);
  }
  const partes = [...porMedida.entries()]
    .sort(([a], [b]) => a.localeCompare(b, "es"))
    .map(([medida, cantidad]) => `${cantidad}× ${medida}`);
  // El ítem y el diseño son lo mismo: se cuenta el mayor (2 copias del mismo diseño = 2 libritos).
  const totalLibritos = Math.max(libritos, libritosDeItems);
  if (totalLibritos > 0) partes.push(plural(totalLibritos, "librito", "libritos"));
  if (digitales > 0) partes.push(plural(digitales, "digital", "digitales"));
  return partes.join(" · ");
}
