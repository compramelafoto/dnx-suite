"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Check } from "lucide-react";

type Mostrar = (texto: string, deshacer?: () => void) => void;
type Aviso = { id: number; texto: string; deshacer?: () => void };

const DURACION_MS = 5000;

// Sin proveedor, mostrar no hace nada: una pantalla sin el layout docente no se rompe.
const AvisoContext = createContext<{ mostrar: Mostrar }>({ mostrar: () => {} });

export function useAviso() {
  return useContext(AvisoContext);
}

/** Muestra un aviso oscuro abajo durante 5 s, con «Deshacer» opcional. */
export function AvisoProvider({ children }: { children: ReactNode }) {
  const [aviso, setAviso] = useState<Aviso | null>(null);
  const siguienteId = useRef(0);
  const temporizador = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cerrar = useCallback(() => {
    if (temporizador.current) clearTimeout(temporizador.current);
    temporizador.current = null;
    setAviso(null);
  }, []);

  const mostrar = useCallback<Mostrar>(
    (texto, deshacer) => {
      if (temporizador.current) clearTimeout(temporizador.current);
      siguienteId.current += 1;
      setAviso({ id: siguienteId.current, texto, deshacer });
      temporizador.current = setTimeout(cerrar, DURACION_MS);
    },
    [cerrar],
  );

  useEffect(() => () => {
    if (temporizador.current) clearTimeout(temporizador.current);
  }, []);

  const valor = useMemo(() => ({ mostrar }), [mostrar]);

  return (
    <AvisoContext.Provider value={valor}>
      {children}
      <div aria-live="polite" role="status" className="pointer-events-none fixed inset-x-0 bottom-4 z-50 flex justify-center px-4">
        {aviso ? (
          <div
            key={aviso.id}
            className="pointer-events-auto inline-flex items-center gap-2.5 rounded-xl bg-[var(--doc-aviso-fondo)] px-3.5 py-2.5 text-[13px] text-white shadow-[var(--doc-sombra-dialogo)]"
          >
            <Check aria-hidden className="size-4 shrink-0" />
            <span>{aviso.texto}</span>
            {aviso.deshacer ? (
              <button
                type="button"
                onClick={() => {
                  aviso.deshacer?.();
                  cerrar();
                }}
                className="min-h-10 px-1 font-semibold underline sm:min-h-0"
              >
                Deshacer
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </AvisoContext.Provider>
  );
}
