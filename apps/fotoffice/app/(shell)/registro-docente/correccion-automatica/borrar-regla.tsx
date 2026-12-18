"use client";

import { useRef, useState } from "react";
import { Trash2 } from "lucide-react";
import { BotonIcono } from "@/components/docente/boton-icono";
import { ConfirmarBorrado } from "@/components/docente/confirmar-borrado";
import { borrarReglaAction } from "./actions";

/**
 * Cesto de una regla guardada: pide confirmación y recién entonces borra.
 * El formulario escondido va aparte (fuera del de edición) y usa la misma acción y los mismos campos.
 */
export function BorrarRegla({ id, tipo }: { id: string; tipo?: "FOTOGRAFIA" }) {
  const form = useRef<HTMLFormElement>(null);
  const [confirmar, setConfirmar] = useState(false);
  return (
    <>
      <BotonIcono icono={Trash2} etiqueta="Borrar" peligro onClick={() => setConfirmar(true)} />
      <form ref={form} action={borrarReglaAction} hidden>
        {tipo ? <input type="hidden" name="tipo" value={tipo} /> : null}
        <input type="hidden" name="id" value={id} />
      </form>
      <ConfirmarBorrado
        abierto={confirmar}
        titulo="¿Borrar esta regla?"
        detalle="No se puede deshacer."
        onCancelar={() => setConfirmar(false)}
        onConfirmar={() => {
          setConfirmar(false);
          form.current?.requestSubmit();
        }}
      />
    </>
  );
}
