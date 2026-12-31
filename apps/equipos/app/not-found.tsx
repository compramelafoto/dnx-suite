import type { Metadata } from "next";
import { BotonEnlace, Pagina } from "@/app/_ui";
import { MARCA } from "@/app/_ui/marca";

export const metadata: Metadata = { title: `Página no encontrada — ${MARCA}` };

/** Se muestra cuando la dirección no existe o la sección no está disponible para esta cuenta. */
export default function NoEncontrada() {
  return (
    <Pagina
      titulo="No encontramos esta página"
      bajada="La dirección puede estar mal escrita, o la publicación ya no está disponible."
    >
      <div className="acciones">
        <BotonEnlace href="/equipos">Ver equipos en venta</BotonEnlace>
        <BotonEnlace href="/" variante="secundario">
          Ir al inicio
        </BotonEnlace>
      </div>
    </Pagina>
  );
}
