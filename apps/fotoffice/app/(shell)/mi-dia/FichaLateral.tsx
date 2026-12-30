"use client";

import Link from "next/link";
import { useEffect, useRef, type ReactNode } from "react";
import { ExternalLink, Mail, MessageCircle, Phone, X } from "lucide-react";
import { fechaCorta, type ItemMiDia } from "@/lib/mi-dia/vista";

/**
 * Ficha lateral de una tarea de «Mi día»: el cliente, cómo contactarlo, la fecha del evento y el
 * resto de los datos del trabajo, sin salir de la lista. Esc o el fondo la cierran. Componente de
 * cliente: los datos ya vienen en el ítem.
 */
export function FichaLateral({
  item,
  deshabilitada,
  onCerrar,
  onTildar,
}: {
  item: ItemMiDia;
  deshabilitada: boolean;
  onCerrar: () => void;
  onTildar: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const f = item.ficha;

  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
    function tecla(e: KeyboardEvent) {
      if (e.key === "Escape") onCerrar();
    }
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [onCerrar]);

  if (!f) return null;
  const titulo = [f.titulo, f.numero].filter(Boolean).join(" · ");

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <button type="button" aria-label="Cerrar la ficha" className="absolute inset-0 bg-black/30" onClick={onCerrar} />
      <div
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={`Datos de ${f.titulo}`}
        className="relative flex h-full w-full max-w-md flex-col overflow-y-auto bg-[var(--fo-surface)] shadow-xl outline-none"
      >
        <div className="flex items-start gap-2 border-b border-[var(--fo-border)] px-4 py-3">
          <div className="min-w-0 flex-1">
            <p className="text-xs text-[var(--fo-muted)]">Tarea</p>
            <p className="font-medium text-[var(--fo-text)]">{item.titulo}</p>
          </div>
          <button type="button" className="fo-icon-btn" aria-label="Cerrar" title="Cerrar (Esc)" onClick={onCerrar}>
            <X className="size-4" />
          </button>
        </div>

        <div className="space-y-5 p-4 text-sm">
          <section className="space-y-2">
            <p className="text-xs font-medium uppercase tracking-wide text-[var(--fo-muted)]">Cliente</p>
            <p className="text-base font-semibold text-[var(--fo-text)]">{f.cliente ?? "Sin nombre"}</p>
            <div className="flex flex-wrap gap-2">
              {f.whatsapp ? (
                <a href={`https://wa.me/${f.whatsapp}`} target="_blank" rel="noopener noreferrer" className="fo-btn fo-btn-primary !min-h-9 text-sm">
                  <MessageCircle className="size-4" aria-hidden />
                  WhatsApp
                </a>
              ) : null}
              {f.telefono ? (
                <a href={`tel:${f.telefono.replace(/[^\d+]/g, "")}`} className="fo-btn fo-btn-secondary !min-h-9 text-sm">
                  <Phone className="size-4" aria-hidden />
                  {f.telefono}
                </a>
              ) : null}
              {f.email ? (
                <a href={`mailto:${f.email}`} className="fo-btn fo-btn-secondary !min-h-9 text-sm">
                  <Mail className="size-4" aria-hidden />
                  {f.email}
                </a>
              ) : null}
            </div>
            {!f.telefono && !f.email ? <p className="text-xs text-[var(--fo-muted)]">Sin teléfono ni correo cargados.</p> : null}
          </section>

          <section className="space-y-1">
            <p className="text-xs font-medium uppercase tracking-wide text-[var(--fo-muted)]">{f.sujeto}</p>
            <dl className="divide-y divide-[var(--fo-border)] rounded-[var(--fo-radius-sm)] border border-[var(--fo-border)]">
              <Dato nombre="Trabajo">{titulo}</Dato>
              {f.tipoEvento ? <Dato nombre="Tipo de evento">{f.tipoEvento}</Dato> : null}
              <Dato nombre="Fecha del evento">{f.evento ? fechaCorta(f.evento) : "Sin fecha"}</Dato>
              {f.lugar ? <Dato nombre="Lugar">{f.lugar}</Dato> : null}
              {f.entrega ? <Dato nombre="Entrega">{fechaCorta(f.entrega)}</Dato> : null}
              {f.etapa ? <Dato nombre="Etapa">{f.etapa}</Dato> : null}
              {f.responsable ? <Dato nombre="Responsable">{f.responsable}</Dato> : null}
              {f.pedido ? (
                <Dato nombre="Pedido">
                  <Link href={f.pedido.href} className="text-[var(--fo-accent)] hover:underline">
                    {f.pedido.numero}
                  </Link>
                </Dato>
              ) : null}
              <Dato nombre="La tarea vence">{fechaCorta(item.vence)}</Dato>
            </dl>
          </section>

          {f.nota ? (
            <section className="space-y-1">
              <p className="text-xs font-medium uppercase tracking-wide text-[var(--fo-muted)]">Notas</p>
              <p className="whitespace-pre-line text-[var(--fo-text)]">{f.nota}</p>
            </section>
          ) : null}
        </div>

        <div className="mt-auto flex flex-wrap gap-2 border-t border-[var(--fo-border)] px-4 py-3">
          <Link href={f.href} className="fo-btn fo-btn-secondary text-sm">
            <ExternalLink className="size-4" aria-hidden />
            Abrir {f.sujeto.toLowerCase()}
          </Link>
          {item.tipo === "TAREA" ? (
            <button type="button" className="fo-btn fo-btn-primary text-sm" disabled={deshabilitada} onClick={onTildar}>
              Marcar como hecha
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function Dato({ nombre, children }: { nombre: string; children: ReactNode }) {
  return (
    <div className="flex gap-3 px-3 py-2">
      <dt className="w-32 flex-none text-[var(--fo-muted)]">{nombre}</dt>
      <dd className="min-w-0 flex-1 text-[var(--fo-text)]">{children}</dd>
    </div>
  );
}
