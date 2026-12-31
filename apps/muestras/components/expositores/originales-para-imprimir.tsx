"use client";

import { useState } from "react";
import { tamanoLegible, type OriginalGuardado } from "@/lib/expositores/original";
import { botonFino, enlace, nota } from "./estilos";

/** La ruta que valida el permiso y redirige a la descarga firmada. */
export const urlDelOriginal = (exhibitorWorkId: string) => `/api/expositores/original/${encodeURIComponent(exhibitorWorkId)}`;

type ObraConOriginal = { id: string; titulo: string; autor: string; enLaMuestra: boolean; original?: OriginalGuardado | null };

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * "Originales para imprimir": cuántas obras tienen el archivo en alta, la lista de enlaces y bajar
 * todos de una (uno tras otro; el navegador puede pedir permiso para descargar varios archivos).
 * Sin ZIP: los originales pesan hasta 100 MB y armarlo cargaría la función.
 */
export function OriginalesParaImprimir({ obras }: { obras: ObraConOriginal[] }) {
  const [soloEnLaMuestra, setSoloEnLaMuestra] = useState(true);
  const [bajando, setBajando] = useState<{ va: number; de: number } | null>(null);
  if (!obras.length) return null;

  const conOriginal = obras.filter((o) => o.original);
  const sinOriginal = obras.filter((o) => o.original === null);
  const elegidas = conOriginal.filter((o) => !soloEnLaMuestra || o.enLaMuestra);

  const bajarTodos = async () => {
    setBajando({ va: 0, de: elegidas.length });
    for (const [i, o] of elegidas.entries()) {
      setBajando({ va: i + 1, de: elegidas.length });
      const a = document.createElement("a");
      a.href = urlDelOriginal(o.id);
      // Como descarga: si alguna falla, no se va de la página (el nombre lo pone el servidor).
      a.download = "";
      a.rel = "noopener";
      document.body.appendChild(a);
      a.click();
      a.remove();
      // Un respiro entre archivos: algunos navegadores descartan descargas pegadas.
      await esperar(1500);
    }
    setBajando(null);
  };

  return (
    <section className="space-y-3">
      <h2 className="text-xl">Originales para imprimir</h2>
      <p className="text-[15px]">
        {conOriginal.length} de {obras.length} {obras.length === 1 ? "obra tiene" : "obras tienen"} el archivo original en alta.
        {sinOriginal.length ? ` Faltan ${sinOriginal.length}.` : ""}
      </p>
      {conOriginal.length ? (
        <>
          <label className="flex items-center gap-2 text-[15px]">
            <input type="checkbox" checked={soloEnLaMuestra} onChange={(e) => setSoloEnLaMuestra(e.target.checked)} disabled={bajando != null} />
            Sólo las obras que ya están en la muestra
          </label>
          <p className="flex flex-wrap items-center gap-3">
            <button type="button" className={botonFino} disabled={bajando != null || elegidas.length === 0} onClick={bajarTodos}>
              {bajando ? `Bajando ${bajando.va} de ${bajando.de}…` : `Descargar todos los originales (${elegidas.length})`}
            </button>
          </p>
          <p className={nota}>Se bajan uno tras otro. Si el navegador pregunta si permitís descargar varios archivos, aceptá.</p>
          <details className="text-[15px]">
            <summary className="cursor-pointer">Ver la lista de enlaces</summary>
            <ul className="mt-2 space-y-1">
              {elegidas.map((o) => (
                <li key={o.id}>
                  <a href={urlDelOriginal(o.id)} className={enlace}>{o.autor} — {o.titulo}</a>
                  {o.original ? <span className={nota}> · {o.original.nombre ?? "sin nombre"}, {tamanoLegible(o.original.bytes)}</span> : null}
                </li>
              ))}
            </ul>
          </details>
        </>
      ) : null}
      {sinOriginal.length ? (
        <details className="text-[15px]">
          <summary className="cursor-pointer">Quiénes no subieron el original</summary>
          <ul className="mt-2 space-y-1">
            {sinOriginal.map((o) => <li key={o.id}>{o.autor} — {o.titulo}{o.enLaMuestra ? "" : " (todavía no está en la muestra)"}</li>)}
          </ul>
        </details>
      ) : null}
    </section>
  );
}
