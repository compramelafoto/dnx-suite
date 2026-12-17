"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";
import { BotonIcono } from "@/components/docente/boton-icono";
import { ConfirmarBorrado } from "@/components/docente/confirmar-borrado";

/**
 * Botón de borrar con confirmación en la misma pantalla (sin `window.confirm`): el primer toque
 * abre un cuadro que pregunta qué se va a borrar y recién el segundo borra.
 */
export function BotonBorrar({
  etiqueta = "Borrar",
  pregunta,
  onConfirmar,
  pendiente,
}: {
  etiqueta?: string;
  pregunta: string;
  onConfirmar: () => void;
  pendiente?: boolean;
  /** Se acepta por compatibilidad con quienes lo pasan; el aspecto lo da el design system. */
  className?: string;
}) {
  const [abierto, setAbierto] = useState(false);
  return (
    <>
      <BotonIcono icono={Trash2} etiqueta={etiqueta} peligro disabled={pendiente} onClick={() => setAbierto(true)} />
      <ConfirmarBorrado
        abierto={abierto}
        titulo={pregunta}
        pendiente={pendiente}
        onCancelar={() => setAbierto(false)}
        onConfirmar={() => {
          onConfirmar();
          setAbierto(false);
        }}
      />
    </>
  );
}
