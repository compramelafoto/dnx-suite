"use client";

import { useEffect, useRef, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Maximize2, X } from "lucide-react";
import { ENTIDAD, estiloDeEntidad } from "@/lib/entidades/colores";

const CAMPOS = "input, select, textarea, [contenteditable='true']";

/**
 * Panel lateral del tablero (Consultas, Proyectos): la consulta o el proyecto abierto a la
 * derecha, sin salir del tablero. Entra deslizándose; el tablero queda a la vista y se sigue
 * usando (tocar otra tarjeta cambia el panel). En el teléfono ocupa toda la pantalla.
 * «Cerrar» y Esc vuelven al tablero con sus filtros; «Abrir completa» va a la página de siempre.
 * El contenido llega armado desde el servidor (la misma página, en `?vista=panel`).
 */
export function PanelDelTablero({
  entidad,
  id,
  hrefCerrar,
  hrefCompleta,
  children,
}: {
  entidad: "consulta" | "proyecto";
  id: string;
  hrefCerrar: string;
  hrefCompleta: string;
  children: ReactNode;
}) {
  const router = useRouter();
  const ref = useRef<HTMLElement>(null);
  const nombre = ENTIDAD[entidad].singular;

  // Con cada consulta nueva: arriba de todo y el foco en el panel (para el lector de pantalla y Esc).
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.scrollTop = 0;
    el.focus({ preventScroll: true });
  }, [id]);

  useEffect(() => {
    function tecla(e: KeyboardEvent) {
      if (e.key !== "Escape" || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      // Esc adentro de un campo o de una ventana abierta (notas, ganada/perdida) no cierra el panel.
      const destino = e.target as HTMLElement | null;
      if (destino?.closest?.(CAMPOS) || document.querySelector("dialog[open]")) return;
      e.preventDefault();
      router.push(hrefCerrar, { scroll: false });
    }
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [router, hrefCerrar]);

  return (
    <aside
      ref={ref}
      tabIndex={-1}
      aria-label={`Panel lateral: ${nombre.toLocaleLowerCase("es")}`}
      style={estiloDeEntidad(entidad)}
      className="fixed inset-y-0 right-0 z-[35] w-full overflow-y-auto overscroll-contain border-l border-[var(--fo-border)] bg-[var(--fo-bg)] shadow-2xl outline-none sm:w-[min(44rem,92vw)] motion-safe:animate-[fo-deslizar_200ms_ease-out]"
    >
      <div className="sticky top-0 z-10 flex items-center justify-between gap-2 bg-[var(--ent)] px-4 py-2 text-sm font-medium text-white">
        <span>{nombre}</span>
        <span className="flex items-center gap-1">
          <Link href={hrefCompleta} className="inline-flex min-h-9 items-center gap-1.5 rounded-md px-2 py-1 hover:bg-white/15">
            <Maximize2 className="size-3.5" aria-hidden />
            Abrir completa
          </Link>
          <Link href={hrefCerrar} scroll={false} className="inline-flex min-h-9 items-center gap-1.5 rounded-md px-2 py-1 hover:bg-white/15" title="Cerrar (Esc)">
            <X className="size-3.5" aria-hidden />
            Cerrar
          </Link>
        </span>
      </div>
      <div className="p-4 sm:p-5">{children}</div>
    </aside>
  );
}
