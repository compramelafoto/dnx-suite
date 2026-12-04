"use client";

import { useState, useTransition } from "react";
import { enviarMensajePedidoAction } from "@/app/actions/pedidos";
import { TEXTO_RECORDATORIO_WHATSAPP } from "@/lib/informes/recordatorio-whatsapp";

const ERROR_CONEXION = "No pudimos conectar con el servidor. Probá de nuevo.";

/**
 * «Recordar por WhatsApp»: abre WhatsApp con un recordatorio de pago para el contacto del pedido,
 * con el saldo y el enlace del pedido (donde ve el plan y puede pagar). Queda registrado en el
 * historial del pedido. Sólo lo monta quien tiene «Gestionar» en Pedidos; el servidor lo vuelve a mirar.
 */
export function RecordarPorWhatsapp({ pedidoId, compacto = false }: { pedidoId: string; compacto?: boolean }) {
  const [pendiente, iniciar] = useTransition();
  const [aviso, setAviso] = useState<{ texto: string; url?: string; error?: boolean } | null>(null);

  function recordar() {
    if (pendiente) return;
    setAviso(null);
    // La pestaña se abre en el clic (si no, el navegador la bloquea).
    const pestana = typeof window !== "undefined" ? window.open("", "_blank") : null;
    if (pestana) pestana.opener = null;
    iniciar(async () => {
      const r = await enviarMensajePedidoAction({ pedidoId, canal: "WHATSAPP", cuerpo: TEXTO_RECORDATORIO_WHATSAPP }).catch(() => ({
        ok: false as const,
        error: ERROR_CONEXION,
      }));
      if (!r.ok) {
        pestana?.close();
        setAviso({ texto: r.error, error: true });
        return;
      }
      if (r.whatsappUrl && pestana && !pestana.closed) {
        pestana.location.href = r.whatsappUrl;
        setAviso({ texto: "Se abrió WhatsApp y quedó anotado en el pedido." });
      } else {
        pestana?.close();
        setAviso({ texto: "Quedó anotado. El navegador no dejó abrir otra pestaña:", url: r.whatsappUrl ?? undefined });
      }
    });
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button type="button" onClick={recordar} disabled={pendiente} className={`fo-btn fo-btn-secondary ${compacto ? "text-xs" : "text-sm"}`}>
        {pendiente ? "Abriendo…" : "Recordar por WhatsApp"}
      </button>
      {aviso ? (
        <span role="status" className={`text-xs ${aviso.error ? "text-[var(--fo-danger)]" : "text-[var(--fo-muted)]"}`}>
          {aviso.texto}{" "}
          {aviso.url ? (
            <a href={aviso.url} target="_blank" rel="noopener noreferrer" className="text-[var(--fo-accent)] hover:underline">
              Abrir WhatsApp
            </a>
          ) : null}
        </span>
      ) : null}
    </span>
  );
}
