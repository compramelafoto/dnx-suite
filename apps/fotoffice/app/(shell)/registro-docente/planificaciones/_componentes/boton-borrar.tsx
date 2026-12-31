"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";
import { Boton } from "@/components/docente/boton";
import { BotonIcono } from "@/components/docente/boton-icono";
import { ConfirmarBorrado } from "@/components/docente/confirmar-borrado";

/**
 * Botón de borrar con confirmación en la misma pantalla (sin `window.confirm`): el primer toque
 * abre un cuadro que pregunta qué se va a borrar y recién el segundo borra.
 * Por defecto es solo el cesto; con `conTexto` es un botón rojo con el texto visible
 * (para lo más destructivo, que no debe pasar desapercibido).
 */
export function BotonBorrar({
  etiqueta = "Borrar",
  pregunta,
  detalle,
  conTexto = false,
  onConfirmar,
  pendiente,
}: {
  etiqueta?: string;
  pregunta: string;
  detalle?: string;
  conTexto?: boolean;
  onConfirmar: () => void;
  pendiente?: boolean;
}) {
  const [abierto, setAbierto] = useState(false);
  return (
    <>
      {conTexto ? (
        <Boton variante="peligro" icono={Trash2} disabled={pendiente} onClick={() => setAbierto(true)}>
          {etiqueta}
        </Boton>
      ) : (
        <BotonIcono icono={Trash2} etiqueta={etiqueta} peligro disabled={pendiente} onClick={() => setAbierto(true)} />
      )}
      <ConfirmarBorrado
        abierto={abierto}
        titulo={pregunta}
        detalle={detalle}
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
