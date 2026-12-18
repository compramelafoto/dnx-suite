import type { HTMLAttributes } from "react";

type Tono = "celeste" | "coral" | "ambar" | "verde" | "piedra";

const TONOS: Record<Tono, string> = {
  celeste: "bg-[var(--doc-info-suave)] text-[var(--doc-info)]",
  coral: "bg-[var(--doc-tp-suave)] text-[var(--doc-tp)]",
  ambar: "bg-[var(--doc-aviso-suave)] text-[var(--doc-aviso)]",
  verde: "bg-[var(--doc-primario-suave)] text-[var(--doc-primario)]",
  piedra: "bg-[var(--doc-piedra-suave)] text-[var(--doc-piedra)]",
};

type Props = HTMLAttributes<HTMLSpanElement> & { tono: Tono };

/** Etiqueta chica redondeada (condición, tipo de clase, estado). */
export function Etiqueta({ tono, className = "", children, ...resto }: Props) {
  return (
    <span
      className={`inline-flex items-center rounded-[var(--doc-radio-etiqueta)] px-2 py-0.5 text-[11px] font-semibold ${TONOS[tono]} ${className}`}
      {...resto}
    >
      {children}
    </span>
  );
}
