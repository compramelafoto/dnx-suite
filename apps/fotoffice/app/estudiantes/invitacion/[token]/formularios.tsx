"use client";

import { useActionState } from "react";
import { aceptarInvitacionAction, crearContrasenaAction, type EstadoAceptar } from "./actions";
import type { EstadoContrasena } from "@/lib/registro-docente/crear-cuenta";

export function FormularioConfirmar({ invitacionId }: { invitacionId: string }) {
  const [estado, accion, pendiente] = useActionState<EstadoAceptar, FormData>(aceptarInvitacionAction, { error: null });
  return (
    <form action={accion} className="space-y-3">
      <input type="hidden" name="invitacionId" value={invitacionId} />
      <button type="submit" className="fo-btn fo-btn-primary text-sm" disabled={pendiente}>
        {pendiente ? "Confirmando…" : "Confirmar"}
      </button>
      {estado.error ? <p className="text-sm text-[var(--fo-danger)]">{estado.error}</p> : null}
    </form>
  );
}

/** Para quien no usa Google: no pide ni muestra contraseñas, sólo dispara el correo de "crear contraseña". */
export function FormularioCrearContrasena({ token }: { token: string }) {
  const [estado, accion, pendiente] = useActionState<EstadoContrasena, FormData>(crearContrasenaAction, {
    estado: "INICIAL",
    mensaje: "",
  });

  if (estado.estado === "ENVIADO") {
    return (
      <p role="status" className="text-sm leading-relaxed text-[var(--fo-success,#047857)]">
        {estado.mensaje}
      </p>
    );
  }
  return (
    <div className="space-y-2">
      <form action={accion}>
        <input type="hidden" name="token" value={token} />
        <button type="submit" className="fo-btn fo-btn-secondary text-sm" disabled={pendiente}>
          {pendiente ? "Enviando…" : "Crear mi contraseña"}
        </button>
      </form>
      {estado.mensaje ? (
        <p role="status" className="text-xs leading-relaxed text-[var(--fo-danger,#b91c1c)]">
          {estado.mensaje}
        </p>
      ) : null}
    </div>
  );
}
