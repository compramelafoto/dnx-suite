import type { ReactNode } from "react";

type Props = {
  numero: number;
  titulo: string;
  clases: number;
  descripcion?: string | null;
  acciones?: ReactNode;
};

/** Cabecera de una unidad: degradé verde agua, texto blanco y la cuenta de clases. */
export function EncabezadoUnidad({ numero, titulo, clases, descripcion, acciones }: Props) {
  return (
    <header className="flex min-w-0 flex-col gap-2 rounded-[var(--doc-radio-tarjeta)] bg-gradient-to-r from-[var(--doc-primario)] to-[var(--doc-primario-claro)] px-4 py-3 text-white sm:flex-row sm:items-center sm:gap-3">
      <div className="min-w-0 flex-1">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-white/85">
          Unidad {numero} · {clases} {clases === 1 ? "clase" : "clases"}
        </p>
        <h3 title={titulo} className="line-clamp-2 text-[16px] font-bold sm:truncate">
          {titulo}
        </h3>
        {descripcion ? <p className="truncate text-[12.5px] text-white/85">{descripcion}</p> : null}
      </div>
      {acciones ? <div className="flex max-w-full flex-wrap items-center gap-1.5 sm:shrink-0 sm:self-center">{acciones}</div> : null}
    </header>
  );
}
