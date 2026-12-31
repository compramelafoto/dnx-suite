"use client";

import { useActionState } from "react";
import type { EstadoContrasena } from "@/lib/registro-docente/crear-cuenta";
import { crearCuentaAction, solicitarAltaAction, type EstadoSolicitud } from "./actions";

export function FormularioSolicitud({ codigo }: { codigo: string }) {
  const [estado, accion, pendiente] = useActionState<EstadoSolicitud, FormData>(solicitarAltaAction, { error: null });
  return (
    <form action={accion} className="space-y-3">
      <input type="hidden" name="codigo" value={codigo} />
      <label className="block space-y-1 text-sm">
        <span>Apellido</span>
        <input name="apellido" required maxLength={80} autoComplete="family-name" className="fo-input w-full" />
      </label>
      <label className="block space-y-1 text-sm">
        <span>Nombre</span>
        <input name="nombre" required maxLength={80} autoComplete="given-name" className="fo-input w-full" />
      </label>
      <button type="submit" className="fo-btn fo-btn-primary text-sm" disabled={pendiente}>
        {pendiente ? "Enviando…" : "Pedir mi alta"}
      </button>
      {estado.error ? <p className="text-sm text-[var(--fo-danger)]">{estado.error}</p> : null}
    </form>
  );
}

/** Para quien no usa Google: pide el correo y dispara el correo de «crear contraseña». No muestra contraseñas. */
export function FormularioCrearCuenta({ codigo }: { codigo: string }) {
  const [estado, accion, pendiente] = useActionState<EstadoContrasena, FormData>(crearCuentaAction, {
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
      <form action={accion} className="space-y-2">
        <input type="hidden" name="codigo" value={codigo} />
        <label className="block space-y-1 text-sm">
          <span>Tu correo</span>
          <input name="email" type="email" required autoComplete="email" className="fo-input w-full" />
        </label>
        <button type="submit" className="fo-btn fo-btn-secondary text-sm" disabled={pendiente}>
          {pendiente ? "Enviando…" : "Crear mi cuenta"}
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
