import type { ButtonHTMLAttributes, Ref } from "react";
import type { LucideIcon } from "lucide-react";

type Variante = "primario" | "secundario" | "peligro";

const VARIANTES: Record<Variante, string> = {
  primario: "bg-[var(--doc-primario)] text-white hover:opacity-90",
  secundario:
    "bg-[var(--doc-superficie)] border border-[var(--doc-borde-campo)] text-[var(--doc-texto-boton)] hover:bg-[var(--doc-barra)]",
  peligro: "bg-[var(--doc-peligro)] text-white hover:opacity-90",
};

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  variante: Variante;
  icono?: LucideIcon;
  /** React 19: el ref llega como prop común. */
  ref?: Ref<HTMLButtonElement>;
};

/**
 * Clases de forma y color del Boton. Sirven también para un enlace (<a> o <Link>) que tiene que
 * verse como botón, sin anidar un <button> adentro.
 */
export function claseBoton(variante: Variante, className = ""): string {
  return `inline-flex min-h-10 items-center justify-center gap-1.5 rounded-[var(--doc-radio-campo)] px-3.5 py-2 text-[13px] font-semibold transition-colors duration-200 motion-reduce:transition-none disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-0 ${VARIANTES[variante]} ${className}`.trim();
}

/** Botón con texto del design system docente. No usa fo-btn: trae su propia forma y color. */
export function Boton({ variante, icono: Icono, className = "", children, type = "button", ...resto }: Props) {
  return (
    <button type={type} className={claseBoton(variante, className)} {...resto}>
      {Icono ? <Icono aria-hidden className="size-4 shrink-0" /> : null}
      {children}
    </button>
  );
}
