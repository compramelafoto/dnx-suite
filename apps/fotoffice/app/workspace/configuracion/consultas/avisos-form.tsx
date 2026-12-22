"use client";

import Link from "next/link";
import { useActionState } from "react";
import { guardarAvisosAction, type EstadoConsultasConfig } from "./actions";

export type AjustesAvisos = {
  responsableUserId: number | null;
  notificarCorreo: boolean;
  crearTarea: boolean;
  eventosPorDia: number;
  consultasEventos: "RESPONSABLE" | "DISPONIBLES";
  comisionVentaEventoPct: number;
};

const INICIAL: EstadoConsultasConfig = { error: null };

/**
 * Pestaña Avisos: quién se entera de cada consulta nueva y cómo. El texto del correo es la
 * plantilla del sistema "Aviso de consulta nueva", que se edita en Plantillas → Automáticos.
 */
export function AvisosForm({ ajustes, responsables }: { ajustes: AjustesAvisos; responsables: { id: number; nombre: string }[] }) {
  const [estado, guardar, guardando] = useActionState(guardarAvisosAction, INICIAL);
  // Un responsable guardado que ya no tiene "Gestionar" igual se muestra, para no perderlo sin
  // aviso; si se guarda así, el servidor lo rechaza y pide elegir otro.
  const actualFuera = ajustes.responsableUserId !== null && !responsables.some((r) => r.id === ajustes.responsableUserId);
  return (
    <section className="fo-card space-y-4 p-5" aria-labelledby="avisos-titulo">
      <div className="space-y-1">
        <h2 id="avisos-titulo" className="text-base font-semibold">
          Avisos de consultas nuevas
        </h2>
        <p className="text-sm text-[var(--fo-muted)]">
          Cuando llega una consulta (del formulario web o cargada por el equipo), avisamos a una persona por correo y le
          dejamos la tarea «Responder consulta». Las consultas importadas desde un CSV no avisan.
        </p>
      </div>
      <form action={guardar} className="space-y-4">
        <div className="fo-field-stack max-w-md">
          <label className="fo-label" htmlFor="avisos-responsable">
            Responsable de las consultas nuevas
          </label>
          <select
            id="avisos-responsable"
            name="responsable"
            defaultValue={ajustes.responsableUserId === null ? "" : String(ajustes.responsableUserId)}
            className="fo-input"
          >
            <option value="">Nadie en particular (avisa al dueño)</option>
            {actualFuera ? (
              <option value={String(ajustes.responsableUserId)}>La persona elegida ya no puede gestionar Consultas: elegí otra</option>
            ) : null}
            {responsables.map((r) => (
              <option key={r.id} value={String(r.id)}>
                {r.nombre}
              </option>
            ))}
          </select>
          <p className="text-xs text-[var(--fo-muted)]">Sólo aparecen las personas del equipo con «Gestionar» en Consultas.</p>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="correo" value="1" defaultChecked={ajustes.notificarCorreo} />
          Mandar un correo
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="tarea" value="1" defaultChecked={ajustes.crearTarea} />
          Crear la tarea «Responder consulta»
        </label>
        <div className="fo-field-stack max-w-md border-t border-[var(--fo-border)] pt-4">
          <label className="fo-label" htmlFor="avisos-eventos">
            Eventos que podés cubrir el mismo día
          </label>
          <input id="avisos-eventos" name="eventos" type="number" min={1} max={20} step={1} required defaultValue={ajustes.eventosPorDia} className="fo-input w-24" />
          <p className="text-xs text-[var(--fo-muted)]">
            Es el semáforo de las consultas: la fecha se pone en rojo cuando ya hay esta cantidad de eventos contratados ese día, en amarillo si
            hay alguno o hay otras consultas, y en verde si está libre.
          </p>
        </div>
        <div className="fo-field-stack max-w-md border-t border-[var(--fo-border)] pt-4">
          <label className="fo-label" htmlFor="avisos-consultas-eventos">
            Consultas de eventos
          </label>
          <select id="avisos-consultas-eventos" name="consultasEventos" defaultValue={ajustes.consultasEventos} className="fo-input">
            <option value="RESPONSABLE">Asignarlas a la responsable</option>
            <option value="DISPONIBLES">Dejarlas disponibles para el equipo</option>
          </select>
          <p className="text-xs text-[var(--fo-muted)]">
            Cuando el bot termina de atender una consulta de XV, boda u otro evento. Si quedan disponibles, cualquiera del equipo la puede
            tomar desde la Bandeja y gana la comisión cuando el cliente paga la seña.
          </p>
        </div>
        <div className="fo-field-stack max-w-md">
          <label className="fo-label" htmlFor="avisos-comision-evento">
            Comisión por venta de evento (%)
          </label>
          <input
            id="avisos-comision-evento"
            name="comisionEvento"
            type="number"
            min={0}
            max={50}
            step={1}
            required
            defaultValue={ajustes.comisionVentaEventoPct}
            className="fo-input w-24"
          />
          <p className="text-xs text-[var(--fo-muted)]">Del total del contrato. Va de 0 a 50.</p>
          <p className="text-xs text-[var(--fo-muted)]">Cambiar el porcentaje recalcula las comisiones de eventos ya anotadas.</p>
        </div>
        <p className="text-sm text-[var(--fo-muted)]">
          El texto del correo se edita en{" "}
          <Link href="/workspace/configuracion/plantillas?canal=automaticos" className="text-[var(--fo-accent)] hover:underline">
            Plantillas → Automáticos
          </Link>
          .
        </p>
        <button type="submit" className="fo-btn fo-btn-primary text-sm" disabled={guardando}>
          Guardar
        </button>
        {estado?.error ? (
          <p role="alert" className="text-sm text-[var(--fo-danger)]">
            {estado.error}
          </p>
        ) : estado?.ok ? (
          <p role="status" className="text-sm text-[var(--fo-success)]">
            {estado.ok}
          </p>
        ) : null}
      </form>
    </section>
  );
}
