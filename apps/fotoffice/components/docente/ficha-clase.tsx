import Link from "next/link";
import type { ReactNode } from "react";
import type { TipoClase } from "@/lib/registro-docente/ui";
import { Etiqueta } from "./etiqueta";

type Props = {
  numero: number;
  titulo: string;
  subtitulo?: string;
  tipo: TipoClase;
  /** Si viene, el título es un enlace a la clase. */
  href?: string;
  /** A la izquierda, antes del número (por ejemplo la manija de arrastre). */
  manija?: ReactNode;
  /** A la derecha (botones de la fila). */
  acciones?: ReactNode;
};

/** La franja de la izquierda: coral para el TP, verde agua para el resto. */
const FRANJA: Record<TipoClase, string> = {
  CLASE: "bg-[var(--doc-primario-claro)]",
  TAREA: "bg-[var(--doc-primario-claro)]",
  TP: "bg-[var(--doc-peligro-acento)]",
};

/** Fila de una clase dentro de una unidad: franja de color, número, título (una línea), etiqueta y acciones. */
export function FichaClase({ numero, titulo, subtitulo, tipo, href, manija, acciones }: Props) {
  const claseTitulo = "block line-clamp-2 text-[14px] font-semibold text-[var(--doc-texto)] sm:truncate";
  return (
    <div className="relative flex min-w-0 items-center gap-2 rounded-[var(--doc-radio-campo)] border border-[var(--doc-borde)] bg-[var(--doc-superficie)] py-2 pl-3 pr-2">
      <span aria-hidden className={`absolute inset-y-0 left-0 w-1 rounded-l-[var(--doc-radio-campo)] ${FRANJA[tipo]}`} />
      {manija ? <div className="shrink-0">{manija}</div> : null}
      <span className="w-6 shrink-0 text-center text-[13px] font-bold text-[var(--doc-texto-2)]">{numero}</span>
      <div className="min-w-0 flex-1">
        {href ? (
          <Link href={href} title={titulo} className={`${claseTitulo} hover:underline`}>
            {titulo}
          </Link>
        ) : (
          <span title={titulo} className={claseTitulo}>
            {titulo}
          </span>
        )}
        {subtitulo ? <span className="hidden truncate text-[12px] sm:block text-[var(--doc-texto-2)]">{subtitulo}</span> : null}
      </div>
      {tipo === "TP" ? <Etiqueta tono="coral" className="shrink-0">TP</Etiqueta> : null}
      {tipo === "TAREA" ? <Etiqueta tono="celeste" className="shrink-0">Tarea</Etiqueta> : null}
      {acciones ? <div className="flex shrink-0 items-center gap-1">{acciones}</div> : null}
    </div>
  );
}
