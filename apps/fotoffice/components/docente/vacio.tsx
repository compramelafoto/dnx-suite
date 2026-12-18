import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

/** Pantalla vacía con guía: nunca una tarjeta en blanco. */
export function Vacio({
  icono: Icono,
  titulo,
  texto,
  accion,
}: {
  icono: LucideIcon;
  titulo: string;
  texto: string;
  accion?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-1 rounded-[var(--doc-radio-tarjeta)] border-2 border-dashed border-[var(--doc-borde-campo)] px-5 py-6 text-center text-[var(--doc-texto-2)]">
      <Icono aria-hidden className="mb-1 size-7 text-[var(--doc-tenue)]" />
      <b className="text-[var(--doc-texto)]">{titulo}</b>
      <p className="text-[13px]">{texto}</p>
      {accion ? <div className="mt-2.5">{accion}</div> : null}
    </div>
  );
}
