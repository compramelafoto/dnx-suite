"use client";

import { useEffect, useRef } from "react";
import { Trash2 } from "lucide-react";
import { Boton } from "./boton";

type Props = {
  abierto: boolean;
  titulo: string;
  detalle?: string;
  pendiente?: boolean;
  onConfirmar: () => void;
  onCancelar: () => void;
};

/** Confirmación de borrado: <dialog> nativo modal. Escape cancela y el foco arranca en «Cancelar». */
export function ConfirmarBorrado({ abierto, titulo, detalle, pendiente = false, onConfirmar, onCancelar }: Props) {
  const dialogo = useRef<HTMLDialogElement>(null);
  const cancelar = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const el = dialogo.current;
    if (!abierto || !el) return;
    // jsdom y otros entornos no traen showModal: sin él el diálogo queda como bloque normal.
    if (typeof el.showModal === "function" && !el.open) el.showModal();
    cancelar.current?.focus();
  }, [abierto]);

  if (!abierto) return null;

  return (
    <dialog
      ref={dialogo}
      aria-labelledby="confirmar-borrado-titulo"
      // Escape dispara «cancel»: lo frenamos para que el cierre lo decida quien lo usa.
      onCancel={(e) => {
        e.preventDefault();
        if (!pendiente) onCancelar();
      }}
      className="m-auto w-[min(340px,calc(100vw-32px))] rounded-[var(--doc-radio-tarjeta)] border-0 bg-[var(--doc-superficie)] p-[18px] text-[var(--doc-texto)] shadow-[var(--doc-sombra-dialogo)] backdrop:bg-black/40"
    >
      <div className="mb-2.5 flex size-10 items-center justify-center rounded-xl bg-[var(--doc-peligro-suave)] text-[var(--doc-peligro)]">
        <Trash2 aria-hidden className="size-5" />
      </div>
      <h2 id="confirmar-borrado-titulo" className="text-[15px] font-bold">
        {titulo}
      </h2>
      {detalle ? <p className="mt-1.5 text-[12.5px] text-[var(--doc-texto-2)]">{detalle}</p> : null}
      <div className="mt-3.5 flex justify-end gap-2">
        <button
          ref={cancelar}
          type="button"
          disabled={pendiente}
          onClick={onCancelar}
          className="inline-flex min-h-10 items-center justify-center rounded-[var(--doc-radio-campo)] border border-[var(--doc-borde-campo)] bg-[var(--doc-superficie)] px-3.5 py-2 text-[13px] font-semibold text-[var(--doc-texto-boton)] transition-colors duration-200 hover:bg-[var(--doc-barra)] motion-reduce:transition-none disabled:opacity-50 sm:min-h-0"
        >
          Cancelar
        </button>
        <Boton variante="peligro" disabled={pendiente} onClick={onConfirmar}>
          Borrar
        </Boton>
      </div>
    </dialog>
  );
}
