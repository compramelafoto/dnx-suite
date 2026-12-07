/**
 * Texto de «qué lleva el sobre» del QR único de entrega (puro, sin base):
 * «2× 13x18 · 1× 15x21 · 3 digitales». Las impresas van agrupadas por medida (mismo orden que
 * `textoDeContenido` de `lib/print-batches/impresos.ts`), después los libritos y al final los digitales.
 */

export type ItemDeContenido = { tipo: "DIGITAL" | "IMPRESA"; medida: string | null; cantidad: number };

function plural(n: number, uno: string, varios: string): string {
  return `${n} ${n === 1 ? uno : varios}`;
}

export function textoDeContenido(items: readonly ItemDeContenido[], libritos = 0): string {
  const porMedida = new Map<string, number>();
  let digitales = 0;
  for (const it of items) {
    if (!(it.cantidad > 0)) continue;
    if (it.tipo === "DIGITAL") {
      digitales += it.cantidad;
      continue;
    }
    const medida = it.medida?.trim() || "Sin medida";
    porMedida.set(medida, (porMedida.get(medida) ?? 0) + it.cantidad);
  }
  const partes = [...porMedida.entries()]
    .sort(([a], [b]) => a.localeCompare(b, "es"))
    .map(([medida, cantidad]) => `${cantidad}× ${medida}`);
  if (libritos > 0) partes.push(plural(libritos, "librito", "libritos"));
  if (digitales > 0) partes.push(plural(digitales, "digital", "digitales"));
  return partes.join(" · ");
}
