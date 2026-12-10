"use client";

import { useActionState } from "react";
import type { AccesoParaPanel } from "@/lib/coverages/galeria-panel-vista";
import {
  anularAccesoDeOngAction,
  darAccesoAOngAction,
  enlaceDeOngAction,
  mandarEnlaceDeOngPorCorreoAction,
  regenerarEnlaceDeOngAction,
  whatsappDeOngAction,
  type GaleriaState,
} from "./galeria-actions";

const VACIO: GaleriaState = { error: null, ok: null, url: null };

const fecha = (d: Date | null) =>
  d
    ? new Date(d).toLocaleString("es-AR", {
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      })
    : null;

/** El aviso de una acción: el error, o el mensaje con el enlace cuando lo hay. */
function Aviso({ estado }: { estado: GaleriaState }) {
  if (estado.error) return <p className="fo-alert-error text-sm">{estado.error}</p>;
  if (!estado.ok) return null;
  return (
    <div className="space-y-1">
      <p className="fo-alert-success text-sm">{estado.ok}</p>
      {estado.url ? (
        <p className="break-all rounded-[var(--fo-radius-sm)] border border-[var(--fo-border)] p-2 text-xs">
          {estado.url}
        </p>
      ) : null}
    </div>
  );
}

/** Una fila de acceso, con sus botones. */
function Acceso({
  acceso,
  deliverableId,
  coverageId,
}: {
  acceso: AccesoParaPanel;
  deliverableId: string;
  /** Para refrescar la ficha donde vive este panel después de cada acción. */
  coverageId: string;
}) {
  const [enlace, pedirEnlace, pidiendoEnlace] = useActionState(enlaceDeOngAction, VACIO);
  const [wa, pedirWa, pidiendoWa] = useActionState(whatsappDeOngAction, VACIO);
  const [correo, mandarCorreo, mandandoCorreo] = useActionState(
    mandarEnlaceDeOngPorCorreoAction,
    VACIO,
  );
  const [nuevo, regenerar, regenerando] = useActionState(regenerarEnlaceDeOngAction, VACIO);
  const [anulado, anular, anulando] = useActionState(anularAccesoDeOngAction, VACIO);

  const primera = fecha(acceso.primeraVez);
  const ultima = fecha(acceso.ultimaVez);

  return (
    <li className="space-y-2 rounded-[var(--fo-radius-sm)] border border-[var(--fo-border)] p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-sm font-medium">{acceso.nombre}</span>
        <span className="text-xs text-[var(--fo-muted)]">
          {acceso.anuladoEn ? "Anulado" : primera ? `Entró el ${primera}` : "Todavía no entró"}
          {!acceso.anuladoEn && ultima && ultima !== primera ? ` · última vez el ${ultima}` : ""}
          {acceso.descargas > 0
            ? ` · ${
                acceso.descargas === 1
                  ? "1 foto descargada"
                  : `${acceso.descargas} fotos descargadas`
              }`
            : ""}
        </span>
      </div>
      {acceso.email || acceso.phone ? (
        <p className="text-xs text-[var(--fo-muted)]">
          {[acceso.email, acceso.phone].filter(Boolean).join(" · ")}
        </p>
      ) : null}

      {acceso.anuladoEn ? null : (
        <div className="flex flex-wrap gap-2">
          <form action={pedirEnlace}>
            <input type="hidden" name="accessId" value={acceso.id} />
            <input type="hidden" name="coverageId" value={coverageId} />
            <button type="submit" className="fo-btn fo-btn-secondary min-h-9 text-xs" disabled={pidiendoEnlace}>
              Ver el enlace
            </button>
          </form>
          {acceso.phone ? (
            <form action={pedirWa}>
              <input type="hidden" name="accessId" value={acceso.id} />
            <input type="hidden" name="coverageId" value={coverageId} />
              <input type="hidden" name="deliverableId" value={deliverableId} />
              <button type="submit" className="fo-btn fo-btn-secondary min-h-9 text-xs" disabled={pidiendoWa}>
                Mandar por WhatsApp
              </button>
            </form>
          ) : null}
          {acceso.email ? (
            <form action={mandarCorreo}>
              <input type="hidden" name="accessId" value={acceso.id} />
            <input type="hidden" name="coverageId" value={coverageId} />
              <input type="hidden" name="deliverableId" value={deliverableId} />
              <button type="submit" className="fo-btn fo-btn-secondary min-h-9 text-xs" disabled={mandandoCorreo}>
                Mandar por correo
              </button>
            </form>
          ) : null}
          <form action={regenerar}>
            <input type="hidden" name="accessId" value={acceso.id} />
            <input type="hidden" name="coverageId" value={coverageId} />
            <button type="submit" className="fo-btn fo-btn-secondary min-h-9 text-xs" disabled={regenerando}>
              Generar un enlace nuevo
            </button>
          </form>
        </div>
      )}

      <Aviso estado={enlace} />
      <Aviso estado={wa} />
      <Aviso estado={correo} />
      <Aviso estado={nuevo} />

      {acceso.anuladoEn ? null : (
        <form action={anular} className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="accessId" value={acceso.id} />
            <input type="hidden" name="coverageId" value={coverageId} />
          <div className="fo-field-stack">
            <label className="fo-label" htmlFor={`anular-${acceso.id}`}>
              Anular el acceso
            </label>
            <input
              id={`anular-${acceso.id}`}
              name="confirmacion"
              className="fo-input"
              placeholder="Escribí «anular»"
            />
            <p className="fo-helper">
              El enlace deja de abrir las fotos en el momento. Se pide escribirlo porque no se
              puede volver atrás: habría que mandarle uno nuevo.
            </p>
          </div>
          <button
            type="submit"
            className="fo-btn fo-btn-danger-outline min-h-9 text-xs"
            disabled={anulando}
          >
            Anular
          </button>
        </form>
      )}
      <Aviso estado={anulado} />
    </li>
  );
}

/**
 * Los accesos de la organización a una entrega: a quién se le dio, si entró, y los botones para
 * mandarle el enlace, renovarlo o anularlo.
 *
 * Qué se muestra y qué no lo decidió `vistaDelPanel` en el servidor: acá no hay ninguna regla
 * escondida, y al voluntario esta lista le llega vacía, no oculta.
 */
export function AccesosDeOng({
  deliverableId,
  coverageId,
  accesos,
  puedeDarAcceso,
  porQueNo,
  aviso,
}: {
  deliverableId: string;
  coverageId: string;
  accesos: AccesoParaPanel[];
  puedeDarAcceso: boolean;
  porQueNo: string | null;
  aviso: string | null;
}) {
  const [alta, darAcceso, dando] = useActionState(darAccesoAOngAction, VACIO);

  return (
    <div className="space-y-3">
      <h4 className="text-xs font-semibold uppercase tracking-wide text-[var(--fo-muted)]">
        El acceso de la organización
      </h4>

      {aviso ? <p className="fo-helper">{aviso}</p> : null}
      {porQueNo ? <p className="text-sm text-[var(--fo-muted)]">{porQueNo}</p> : null}

      {accesos.length > 0 ? (
        <ul className="space-y-2">
          {accesos.map((acceso) => (
            <Acceso
              key={acceso.id}
              acceso={acceso}
              deliverableId={deliverableId}
              coverageId={coverageId}
            />
          ))}
        </ul>
      ) : null}

      {puedeDarAcceso ? (
        <form action={darAcceso} className="space-y-2">
          <input type="hidden" name="deliverableId" value={deliverableId} />
          <input type="hidden" name="coverageId" value={coverageId} />
          <div className="grid gap-2 sm:grid-cols-3">
            <div className="fo-field-stack">
              <label className="fo-label" htmlFor={`nombre-${deliverableId}`}>
                A nombre de
              </label>
              <input
                id={`nombre-${deliverableId}`}
                name="name"
                className="fo-input"
                placeholder="Quién lo recibe"
                required
              />
            </div>
            <div className="fo-field-stack">
              <label className="fo-label" htmlFor={`correo-${deliverableId}`}>
                Correo
              </label>
              <input
                id={`correo-${deliverableId}`}
                name="email"
                type="email"
                className="fo-input"
              />
            </div>
            <div className="fo-field-stack">
              <label className="fo-label" htmlFor={`tel-${deliverableId}`}>
                WhatsApp
              </label>
              <input id={`tel-${deliverableId}`} name="phone" className="fo-input" />
            </div>
          </div>
          <p className="fo-helper">
            Con el correo se lo puede mandar desde acá; con el WhatsApp, abrir el chat con el texto
            escrito. Sin ninguno de los dos, el enlace se copia y se manda a mano.
          </p>
          <button type="submit" className="fo-btn fo-btn-primary min-h-10 text-sm" disabled={dando}>
            Dar acceso a la organización
          </button>
        </form>
      ) : null}

      <Aviso estado={alta} />
    </div>
  );
}
