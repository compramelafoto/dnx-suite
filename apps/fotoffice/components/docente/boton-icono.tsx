import type { ButtonHTMLAttributes } from "react";
import type { LucideIcon } from "lucide-react";

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "aria-label" | "title"> & {
  icono: LucideIcon;
  /** Va en aria-label y en title: el botón no tiene texto visible. */
  etiqueta: string;
  peligro?: boolean;
};

/** Botón con solo ícono: 40 px en celular (se toca con el dedo) y 30 px desde sm. */
export function BotonIcono({ icono: Icono, etiqueta, peligro = false, className = "", type = "button", ...resto }: Props) {
  const color = peligro
    ? "bg-[var(--doc-peligro-suave)] text-[var(--doc-peligro)]"
    : "text-[var(--doc-texto-2)] hover:bg-[var(--doc-barra)]";
  return (
    <button
      type={type}
      aria-label={etiqueta}
      title={etiqueta}
      className={`inline-flex size-10 shrink-0 items-center justify-center rounded-lg transition-colors duration-200 motion-reduce:transition-none disabled:opacity-50 sm:size-[30px] ${color} ${className}`}
      {...resto}
    >
      <Icono aria-hidden className="size-4" />
    </button>
  );
}
