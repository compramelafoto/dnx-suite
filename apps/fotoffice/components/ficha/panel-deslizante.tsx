"use client";

import { useEffect, useRef, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronDown, ChevronUp, Maximize2, X } from "lucide-react";
import { ENTIDAD, estiloDeEntidad, type Entidad } from "@/lib/entidades/colores";

const CAMPOS = "input, select, textarea, [contenteditable='true']";

/**
 * Panel lateral deslizante: una consulta, un proyecto o un pedido abierto a la derecha, sin salir
 * del tablero o de la lista. Entra deslizándose; lo de atrás queda a la vista y se sigue usando
 * (tocar otra tarjeta o fila cambia el panel). En el teléfono ocupa toda la pantalla.
 * «Cerrar» y Esc vuelven con los filtros; «Abrir completa» va a la página de siempre; en las
 * listas, ↑/↓ pasan al anterior o al siguiente. El contenido llega armado desde el servidor (la
 * misma página, en `?vista=panel`).
 */
export function PanelDeslizante({
  entidad,
  id,
  hrefCerrar,
  hrefCompleta,
  hrefAnterior = null,
  hrefSiguiente = null,
  children,
}: {
  entidad: Entidad;
  id: string;
  hrefCerrar: string;
  hrefCompleta: string;
  hrefAnterior?: string | null;
  hrefSiguiente?: string | null;
  children: ReactNode;
}) {
  const router = useRouter();
  const ref = useRef<HTMLElement>(null);
  const nombre = ENTIDAD[entidad].singular;

  // Con cada elemento nuevo: arriba de todo y el foco en el panel (para el lector de pantalla y Esc).
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.scrollTop = 0;
    el.focus({ preventScroll: true });
  }, [id]);

  useEffect(() => {
    function tecla(e: KeyboardEvent) {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      // Las teclas adentro de un campo o de una ventana abierta (notas, cobro…) no mueven el panel.
      const destino = e.target as HTMLElement | null;
      if (destino?.closest?.(CAMPOS) || document.querySelector("dialog[open]")) return;
      const a = e.key === "Escape" ? hrefCerrar : e.key === "ArrowUp" ? hrefAnterior : e.key === "ArrowDown" ? hrefSiguiente : null;
      if (!a) return;
      e.preventDefault();
      router.push(a, { scroll: false });
    }
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [router, hrefCerrar, hrefAnterior, hrefSiguiente]);

  const boton = "inline-flex min-h-9 items-center gap-1.5 rounded-md px-2 py-1 hover:bg-white/15";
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
          {hrefAnterior ? (
            <Link href={hrefAnterior} scroll={false} className={boton} aria-label="Anterior" title="Anterior (↑)">
              <ChevronUp className="size-4" aria-hidden />
            </Link>
          ) : null}
          {hrefSiguiente ? (
            <Link href={hrefSiguiente} scroll={false} className={boton} aria-label="Siguiente" title="Siguiente (↓)">
              <ChevronDown className="size-4" aria-hidden />
            </Link>
          ) : null}
          <Link href={hrefCompleta} className={boton}>
            <Maximize2 className="size-3.5" aria-hidden />
            Abrir completa
          </Link>
          <Link href={hrefCerrar} scroll={false} className={boton} title="Cerrar (Esc)">
            <X className="size-3.5" aria-hidden />
            Cerrar
          </Link>
        </span>
      </div>
      <div className="p-4 sm:p-5">{children}</div>
    </aside>
  );
}
