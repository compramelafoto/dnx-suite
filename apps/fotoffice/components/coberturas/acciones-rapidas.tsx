import Link from "next/link";
import { ClipboardList, Images, MapPin, MessageCircle, Phone } from "lucide-react";
import type { AccionRapida, ClaveDeAccion } from "@/lib/coverages/acciones-rapidas";

/**
 * Los atajos de una fila de la bandeja, como botones de ícono.
 *
 * Qué se ofrece y a dónde lleva lo decide `lib/coverages/acciones-rapidas.ts`: acá sólo se
 * dibuja. Este archivo no sabe qué es una entrega emparejada ni cuál de los tres teléfonos gana.
 *
 * **`z-10` y `relative` no son decoración.** La fila entera es un enlace que se estira por
 * encima de la tarjeta (ver `page.tsx`); sin esto, ese enlace queda arriba de los íconos y se
 * los come: tocar «Ver la galería» abriría el pedido.
 *
 * Cada botón lleva su texto en `aria-label` —el ícono solo no dice nada a un lector de
 * pantalla— y en `data-tip`, que es como el resto del panel muestra la leyenda al pasar el
 * mouse.
 */

const ICONOS: Record<ClaveDeAccion, typeof Images> = {
  galeria: Images,
  llamar: Phone,
  whatsapp: MessageCircle,
  mapa: MapPin,
  // Una cámara acá se lee como «las fotos están de este lado» y manda a la ficha: es el viaje
  // en falso que reportó Foto Positiva. La ficha es una planilla, y así se dibuja.
  cobertura: ClipboardList,
};

/** El verde de WhatsApp, el mismo que usa el encabezado de las fichas. */
const CLASE_WHATSAPP =
  "!border-transparent !bg-[#1f9d55] !text-white hover:!brightness-110";

export function AccionesRapidas({ acciones }: { acciones: AccionRapida[] }) {
  if (acciones.length === 0) return null;

  return (
    <div
      className="relative z-10 flex shrink-0 items-center gap-1.5"
      role="group"
      aria-label="Acciones rápidas"
    >
      {acciones.map((a) => {
        const Icono = ICONOS[a.clave];
        const clase = `fo-icon-btn !size-9 ${a.clave === "whatsapp" ? CLASE_WHATSAPP : ""}`;
        /*
          `tel:` y `https://wa.me/...` no son rutas de la aplicación: con `Link` el enrutador
          intentaría navegar adentro del panel. Van como `<a>`, igual que en el encabezado de
          las fichas.
        */
        if (a.externo || a.clave === "llamar") {
          return (
            <a
              key={a.clave}
              href={a.href}
              {...(a.externo ? { target: "_blank", rel: "noopener noreferrer" } : {})}
              className={clase}
              data-tip={a.etiqueta}
              aria-label={a.etiqueta}
            >
              <Icono className="size-4" aria-hidden />
            </a>
          );
        }
        return (
          <Link
            key={a.clave}
            href={a.href}
            className={clase}
            data-tip={a.etiqueta}
            aria-label={a.etiqueta}
          >
            <Icono className="size-4" aria-hidden />
          </Link>
        );
      })}
    </div>
  );
}
