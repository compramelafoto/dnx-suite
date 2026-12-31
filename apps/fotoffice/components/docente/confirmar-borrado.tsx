"use client";

import { useEffect, useId, useRef } from "react";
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
  const idTitulo = useId();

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
      aria-labelledby={idTitulo}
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
      <h2 id={idTitulo} className="text-[15px] font-bold">
        {titulo}
      </h2>
      {detalle ? <p className="mt-1.5 text-[12.5px] text-[var(--doc-texto-2)]">{detalle}</p> : null}
      <div className="mt-3.5 flex justify-end gap-2">
        <Boton ref={cancelar} variante="secundario" disabled={pendiente} onClick={onCancelar}>
          Cancelar
        </Boton>
        <Boton variante="peligro" disabled={pendiente} onClick={onConfirmar}>
          Borrar
        </Boton>
      </div>
    </dialog>
  );
}
