import type { HTMLAttributes, ReactNode } from "react";

type Punto = "verde" | "coral" | "ambar" | "celeste";

const PUNTOS: Record<Punto, string> = {
  verde: "bg-[var(--doc-primario-claro)]",
  coral: "bg-[var(--doc-peligro-acento)]",
  ambar: "bg-[var(--doc-aviso-claro)]",
  celeste: "bg-[var(--doc-info)]",
};

type Props = Omit<HTMLAttributes<HTMLElement>, "title"> & {
  titulo?: ReactNode;
  punto?: Punto;
  acciones?: ReactNode;
};

/** Tarjeta blanca con borde (sin sombra), punto de color y acciones opcionales en el encabezado. */
export function Tarjeta({ titulo, punto = "verde", acciones, className = "", children, ...resto }: Props) {
  return (
    <section
      className={`rounded-[var(--doc-radio-tarjeta)] border border-[var(--doc-borde)] bg-[var(--doc-superficie)] p-4 ${className}`}
      {...resto}
    >
      {titulo || acciones ? (
        <header className="mb-2.5 flex flex-wrap items-center gap-2">
          {titulo ? (
            <h3 className="flex min-w-0 flex-[1_1_12rem] items-center gap-2 text-[14.5px] font-bold text-[var(--doc-texto)]">
              <span aria-hidden className={`size-2.5 shrink-0 rounded-[4px] ${PUNTOS[punto]}`} />
              <span className="min-w-0 truncate">{titulo}</span>
            </h3>
          ) : (
            <div className="flex-1" />
          )}
          {acciones ? <div className="flex max-w-full flex-wrap items-center gap-1.5">{acciones}</div> : null}
        </header>
      ) : null}
      {children}
    </section>
  );
}
