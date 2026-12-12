/**
 * Texto de «qué lleva el sobre» (etiqueta y QR único de entrega; puro, sin base):
 * «2× 13x18 · 1× 15x21 · 1 librito». Sólo lo que va FÍSICAMENTE adentro del sobre: la etiqueta es
 * la referencia para armarlo y controlarlo. Los digitales no van en el sobre, así que no se nombran
 * (el cliente los baja desde el QR o su correo). Las impresas van agrupadas por medida (mismo orden
 * que `textoDeContenido` de `lib/print-batches/impresos.ts`) y después los libritos.
 */

export type ItemDeContenido = { tipo: "DIGITAL" | "IMPRESA"; medida: string | null; cantidad: number };

function plural(n: number, uno: string, varios: string): string {
  return `${n} ${n === 1 ? uno : varios}`;
}

/**
 * Un ítem del canje es parte del librito cuando su medida (`OrderItem.size`) es «Librito», sin
 * importar mayúsculas ni espacios. El canje guarda UN ítem «Librito» POR FOTO elegida (un librito de
 * 2 fotos son 2 ítems), así que esos ítems no cuentan libritos: los cuenta el diseño.
 */
function esItemLibrito(it: ItemDeContenido): boolean {
  return it.tipo === "IMPRESA" && it.medida?.trim().toLowerCase() === "librito";
}

/**
 * `libritos`: cuántos libritos van en ESTE sobre (un diseño = un librito). Si es 0 pero el canje
 * tiene ítems «Librito» (todavía sin diseño), se dice «1 librito»: nunca se cuentan las fotos.
 */
export function textoDeContenido(items: readonly ItemDeContenido[], libritos = 0): string {
  const porMedida = new Map<string, number>();
  let hayItemLibrito = false;
  for (const it of items) {
    if (!(it.cantidad > 0) || it.tipo === "DIGITAL") continue;
    if (esItemLibrito(it)) {
      hayItemLibrito = true;
      continue;
    }
    const medida = it.medida?.trim() || "Sin medida";
    porMedida.set(medida, (porMedida.get(medida) ?? 0) + it.cantidad);
  }
  const partes = [...porMedida.entries()]
    .sort(([a], [b]) => a.localeCompare(b, "es"))
    .map(([medida, cantidad]) => `${cantidad}× ${medida}`);
  const totalLibritos = libritos > 0 ? libritos : hayItemLibrito ? 1 : 0;
  if (totalLibritos > 0) partes.push(plural(totalLibritos, "librito", "libritos"));
  return partes.join(" · ");
}
