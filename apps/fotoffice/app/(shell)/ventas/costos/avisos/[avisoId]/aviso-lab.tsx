"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { formatMinorArs } from "@/lib/membership/money";
import type { FilaActualizacion } from "@/lib/labs-compartidos/precios";
import { actualizarPreciosAction, dejarAsiAction, usarListaCompartidaAction } from "./actions";

const MOTIVOS: Record<FilaActualizacion["motivo"], string> = {
  SUBE: "",
  BAJA: "El costo bajó",
  A_MANO: "Tiene el precio puesto a mano",
};

type Props = {
  avisoId: string;
  listaId: string;
  estado: string;
  proveedor: string;
  nuevos: number;
  desaparecidos: string[];
  privadaManda: boolean;
  filas: FilaActualizacion[];
};

export function AvisoLab({ avisoId, listaId, estado, proveedor, nuevos, desaparecidos, privadaManda, filas }: Props) {
  const router = useRouter();
  const pendienteAviso = estado === "PENDIENTE";
  const [tildados, setTildados] = useState(() => new Set(filas.filter((f) => f.tildado).map((f) => f.productId)));
  const [error, setError] = useState<string | null>(null);
  const [ocupado, startTransition] = useTransition();

  function alternar(id: string) {
    setTildados((prev) => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  function actualizar() {
    setError(null);
    startTransition(async () => {
      const r = await actualizarPreciosAction(avisoId, [...tildados]);
      if (!r.ok) return setError(r.error);
      router.push("/ventas/costos");
    });
  }

  function dejar() {
    setError(null);
    startTransition(async () => {
      const r = await dejarAsiAction(avisoId);
      if (!r.ok) return setError(r.error);
      router.push("/ventas/costos");
    });
  }

  function usarCompartida() {
    setError(null);
    startTransition(async () => {
      const r = await usarListaCompartidaAction(avisoId);
      if (!r.ok) return setError(r.error);
      router.refresh();
    });
  }

  return (
    <div className="space-y-6">
      {!pendienteAviso ? (
        <p className="fo-card p-4 text-sm text-[var(--fo-muted)]" role="status">
          Este aviso ya se resolvió.
        </p>
      ) : null}

      {pendienteAviso && privadaManda ? (
        <section className="fo-card space-y-3 p-5" role="status">
          <p className="text-sm">Tenés una lista propia de {proveedor} más nueva. No cambiamos tus costos.</p>
          <div>
            <button type="button" className="fo-btn fo-btn-primary text-sm" disabled={ocupado} onClick={usarCompartida}>
              Usar la lista compartida
            </button>
          </div>
        </section>
      ) : null}

      {nuevos > 0 ? (
        <section className="fo-card space-y-1 p-5">
          <p className="text-sm">{nuevos === 1 ? "1 producto nuevo del laboratorio" : `${nuevos} productos nuevos del laboratorio`}</p>
          <Link href={`/ventas/costos/listas/${listaId}`} className="text-sm text-[var(--fo-accent)] underline">
            Ver productos nuevos
          </Link>
        </section>
      ) : null}

      {desaparecidos.length > 0 ? (
        <section className="fo-card p-5">
          <p className="text-sm">Ya no están en la lista del laboratorio: {desaparecidos.join(", ")}.</p>
        </section>
      ) : null}

      {filas.length > 0 ? (
        <section className="space-y-3">
          <h2 className="text-base font-semibold">Vista previa de tus precios</h2>
          <div className="overflow-x-auto rounded-[var(--fo-radius)] border border-[var(--fo-border)]">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="bg-[var(--fo-bg-elevated)] text-[var(--fo-muted)]">
                <tr>
                  <th className="px-3 py-2 font-semibold">Actualizar</th>
                  <th className="px-3 py-2 font-semibold">Producto</th>
                  <th className="px-3 py-2 font-semibold">Precio actual</th>
                  <th className="px-3 py-2 font-semibold">Precio nuevo</th>
                  <th className="px-3 py-2 font-semibold">Ganancia</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--fo-border)] bg-[var(--fo-surface)]">
                {filas.map((f) => (
                  <tr key={f.productId}>
                    <td className="px-3 py-2">
                      <input
                        type="checkbox"
                        checked={tildados.has(f.productId)}
                        disabled={!pendienteAviso || ocupado}
                        onChange={() => alternar(f.productId)}
                        aria-label={`Actualizar el precio de ${f.nombre}`}
                      />
                    </td>
                    <td className="px-3 py-2">
                      <div className="font-medium">{f.nombre}</div>
                      {MOTIVOS[f.motivo] ? <div className="text-xs text-[var(--fo-muted)]">{MOTIVOS[f.motivo]}</div> : null}
                    </td>
                    <td className="px-3 py-2 tabular-nums">{formatMinorArs(f.precioAntesMinor)}</td>
                    <td className="px-3 py-2 tabular-nums">
                      <strong>{formatMinorArs(f.precioNuevoMinor)}</strong>
                    </td>
                    <td className="px-3 py-2 tabular-nums text-[var(--fo-muted)]">{String(f.gananciaPct).replace(".", ",")} %</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {error ? (
        <p className="fo-alert-error text-sm" role="alert">
          {error}
        </p>
      ) : null}

      {pendienteAviso ? (
        <div className="flex flex-wrap gap-2">
          {filas.length > 0 ? (
            <button type="button" className="fo-btn fo-btn-primary text-sm" disabled={ocupado || tildados.size === 0} onClick={actualizar}>
              {ocupado ? "Actualizando…" : "Actualizar mis precios"}
            </button>
          ) : null}
          <button type="button" className="fo-btn fo-btn-ghost text-sm" disabled={ocupado} onClick={dejar}>
            Dejar así
          </button>
        </div>
      ) : null}
    </div>
  );
}
