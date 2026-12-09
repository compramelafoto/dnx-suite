"use client";

import { useCallback, useState } from "react";
import type { FotoDeAlbum } from "@/lib/smugmug/album";
import { VisorDeGaleria } from "./visor";

/**
 * La grilla de miniaturas de una galería, y el visor que se abre al tocar una.
 *
 * **Las miniaturas se piden directo al CDN de SmugMug**, no pasan por FOTOFFICE: son fotos
 * públicas y hacerlas pasar por nuestro servidor sería pagar ancho de banda por nada y hacerlo
 * más lento. La única foto que sí pasa por FOTOFFICE es la que alguien descarga, porque ahí hay
 * que decidir el tamaño y dejar registro (ver la ruta de la foto suelta).
 *
 * `loading="lazy"` y `decoding="async"`: una página de 50 miniaturas de un álbum de 1.386 fotos
 * no tiene por qué cargarlas todas antes de que se vea algo.
 *
 * Se usa `<img>` y no `next/image` a propósito: el optimizador tendría que bajar cada foto de
 * SmugMug para volver a servirla, y son fotos que ya vienen en el tamaño justo del CDN.
 */
export function GrillaDeGaleria({
  fotos,
  puedeDescargar,
  urlDeDescarga,
}: {
  fotos: FotoDeAlbum[];
  /** Si esta persona puede bajar una foto suelta. */
  puedeDescargar: boolean;
  /**
   * La dirección de descarga de cada foto, por clave de foto, ya armada en el servidor
   * (`rutasDeDescarga`). Tiene que ser un objeto de texto y no una función: entre un componente
   * de servidor y uno de cliente sólo viajan datos, y una función corta la página con un error.
   */
  urlDeDescarga?: Record<string, string>;
}) {
  const [abierta, setAbierta] = useState<number | null>(null);

  const cerrar = useCallback(() => setAbierta(null), []);
  const mover = useCallback(
    (cuanto: number) =>
      setAbierta((actual) => {
        if (actual === null) return null;
        const siguiente = actual + cuanto;
        if (siguiente < 0 || siguiente >= fotos.length) return actual;
        return siguiente;
      }),
    [fotos.length],
  );

  if (fotos.length === 0) {
    return (
      <p className="text-sm leading-relaxed text-[var(--fo-muted)]">
        El álbum todavía no tiene fotos.
      </p>
    );
  }

  return (
    <>
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
        {fotos.map((foto, i) => (
          <li key={foto.imageKey}>
            <button
              type="button"
              onClick={() => setAbierta(i)}
              className="block w-full overflow-hidden rounded-[var(--fo-radius-sm)] focus-visible:outline focus-visible:outline-2"
              aria-label={foto.titulo ? `Ver ${foto.titulo}` : `Ver la foto ${i + 1}`}
            >
              <img
                src={foto.miniatura}
                alt={foto.titulo ?? ""}
                loading="lazy"
                decoding="async"
                className="aspect-square w-full bg-[var(--fo-surface-2)] object-cover"
              />
            </button>
          </li>
        ))}
      </ul>

      {abierta !== null && fotos[abierta] ? (
        <VisorDeGaleria
          foto={fotos[abierta]}
          posicion={abierta + 1}
          total={fotos.length}
          puedeDescargar={puedeDescargar}
          urlDeDescarga={urlDeDescarga?.[fotos[abierta].imageKey]}
          onCerrar={cerrar}
          onAnterior={abierta > 0 ? () => mover(-1) : undefined}
          onSiguiente={abierta < fotos.length - 1 ? () => mover(1) : undefined}
        />
      ) : null}
    </>
  );
}
