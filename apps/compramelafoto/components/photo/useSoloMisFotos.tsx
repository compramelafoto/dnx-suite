"use client";

import { useCallback, useMemo, useState, type ReactNode } from "react";
import { resumenSoloMisFotos } from "@/lib/hidden-album/solo-mis-fotos";

/**
 * Botón «SOLO las fotos donde aparezco yo» para los álbumes con fotos ocultas hasta la selfie.
 * `visibles`: todas las fotos que puede ver. `reconocidas`: donde se reconoció su rostro.
 * Las fotos ya elegidas no se tocan: el filtro sólo cambia qué se muestra en la grilla.
 */
export function useSoloMisFotos(
  visibles: readonly number[],
  reconocidas: readonly number[] | null
): { filtrar: (ids: number[]) => number[]; activo: boolean; boton: ReactNode } {
  const [pedido, setPedido] = useState(false);
  const { disponible, propias, total } = useMemo(
    () => resumenSoloMisFotos(visibles, reconocidas),
    [visibles, reconocidas]
  );
  const activo = pedido && disponible;
  const filtrar = useCallback(
    (ids: number[]) => {
      if (!activo || !reconocidas) return ids;
      const set = new Set(reconocidas);
      return ids.filter((id) => set.has(id));
    },
    [activo, reconocidas]
  );

  const boton = disponible ? (
    <div className="mb-4 rounded-xl border border-[#e7e1da] bg-white p-4 text-center">
      <p className="m-0 mb-3 text-sm text-[#4b4f56]" role="status">
        {activo
          ? propias === 1
            ? "Estás viendo sólo la foto donde aparecés."
            : `Estás viendo sólo las ${propias} fotos donde aparecés.`
          : `Estás viendo ${total} fotos, incluidas las de detalles y las que no tienen rostros.`}
      </p>
      <button
        type="button"
        onClick={() => setPedido(!activo)}
        className={`min-h-12 w-full rounded-xl border-2 border-[#c27b3d] px-5 py-2 text-base font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c27b3d] sm:w-auto ${
          activo ? "bg-white text-[#a8652e]" : "bg-[#c27b3d] text-white hover:bg-[#a8652e]"
        }`}
      >
        {activo ? `Ver todas las fotos (${total})` : `SOLO las fotos donde aparezco yo (${propias})`}
      </button>
    </div>
  ) : null;

  return { filtrar, activo, boton };
}
