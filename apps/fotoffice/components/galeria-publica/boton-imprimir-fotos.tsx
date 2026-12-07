import { Printer } from "lucide-react";

/**
 * «Imprimir fotos» de la galería del cliente, con el estilo de la galería (rectangular, borde fino, mayúsculas
 * espaciadas). Lleva a la pantalla donde elige fotos, tamaño y cantidad, y las paga online.
 */
export function BotonImprimirFotos({ href }: { href: string }) {
  return (
    <a href={href} className="fo-gal-btn fo-gal-btn-lleno fo-gal-btn-chico" title="Elegí tus fotos, el tamaño y cuántas copias querés, y pagalas online.">
      <Printer className="size-4 shrink-0" aria-hidden />
      Imprimir fotos
    </a>
  );
}
