"use client";

import { useActionState } from "react";
import { guardarAtencionAction, type EstadoWhatsappConfig } from "./actions";

const INICIAL: EstadoWhatsappConfig = { error: null };

type Props = {
  elegidas: number[];
  opciones: { userId: number; nombre: string }[];
  puntos: { nombre: string; responsable: string | null }[];
  dueno: string | null;
};

/**
 * Configuración → WhatsApp → «A quién pasa el bot los chats». El bot elige el destino según la charla;
 * acá se dice quiénes son atención al público. Todos los que ven la Bandeja siguen viendo cada chat.
 */
export function AtencionForm({ elegidas, opciones, puntos, dueno }: Props) {
  const [estado, guardar, guardando] = useActionState(guardarAtencionAction, INICIAL);
  return (
    <section className="fo-card space-y-4 p-5" aria-labelledby="wa-atencion-titulo">
      <div className="space-y-1">
        <h2 id="wa-atencion-titulo" className="text-base font-semibold">A quién pasa el bot los chats</h2>
        <p className="text-sm text-[var(--fo-muted)]">
          Cuando el bot no puede resolver algo, le deja el chat a quien corresponde y le aparece como «Nuevo para vos». Todo el equipo sigue viendo todos los chats.
        </p>
      </div>
      <ul className="space-y-1 text-sm">
        <li>
          <strong>Punto de recepción</strong> (material que se deja o se retira en un punto):{" "}
          {puntos.length === 0 ? "no hay puntos activos" : puntos.map((p) => `${p.nombre}: ${p.responsable ?? "sin responsable"}`).join(" · ")}
        </li>
        <li>
          <strong>Dueño</strong> (reclamos, devoluciones de dinero, descuentos especiales, propuestas comerciales): {dueno ?? "—"}
        </li>
      </ul>
      <form action={guardar} className="space-y-3">
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Atención al público (todo lo demás del estudio)</legend>
          <p className="text-xs text-[var(--fo-muted)]">Si elegís a varias personas, el chat va a la que tenga menos chats abiertos.</p>
          {opciones.map((o) => (
            <label key={o.userId} className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="atencion" value={o.userId} defaultChecked={elegidas.includes(o.userId)} />
              {o.nombre}
            </label>
          ))}
        </fieldset>
        {estado.error ? <p role="alert" className="text-sm text-[var(--fo-danger)]">{estado.error}</p> : null}
        {estado.ok ? <p role="status" className="text-sm text-[var(--fo-success)]">{estado.ok}</p> : null}
        <button type="submit" disabled={guardando} className="fo-btn fo-btn-primary">{guardando ? "Guardando…" : "Guardar"}</button>
      </form>
    </section>
  );
}
