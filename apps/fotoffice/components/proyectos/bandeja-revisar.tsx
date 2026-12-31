"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { Ban, CheckCircle2, Inbox, RotateCcw } from "lucide-react";
import { resolverRevisionAction } from "@/app/actions/proyectos-revisar";
import type { DecisionRevision, FilaRevisar } from "@/lib/proyectos/revisar-puro";

const fecha = (ymd: string | null) => (ymd ? ymd.split("-").reverse().join("/") : "—");

const BOTONES: { decision: DecisionRevision; texto: string; ayuda: string; icono: React.ReactNode; clase: string }[] = [
  { decision: "ENTREGADO", texto: "Ya se entregó", ayuda: "Se cierra como terminado", icono: <CheckCircle2 className="size-4" aria-hidden />, clase: "fo-btn fo-btn-primary" },
  { decision: "PENDIENTE", texto: "Sigue pendiente", ayuda: "Vuelve a su tablero, con el plazo contado desde hoy", icono: <RotateCcw className="size-4" aria-hidden />, clase: "fo-btn fo-btn-secondary" },
  { decision: "CANCELADO", texto: "Se canceló", ayuda: "Se cierra como cancelado", icono: <Ban className="size-4" aria-hidden />, clase: "fo-btn fo-btn-secondary" },
];

export function BandejaRevisar({ filas, puedeOperar }: { filas: FilaRevisar[]; puedeOperar: boolean }) {
  const router = useRouter();
  const [elegidos, setElegidos] = useState<Set<string>>(new Set());
  const [fechaEntrega, setFechaEntrega] = useState("");
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);
  const [pendiente, startTransition] = useTransition();

  const porFlujo = useMemo(() => {
    const m = new Map<string, FilaRevisar[]>();
    for (const f of filas) m.set(f.flujo, [...(m.get(f.flujo) ?? []), f]);
    return [...m.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0], "es"));
  }, [filas]);

  function alternar(ids: string[], marcar: boolean) {
    setElegidos((prev) => {
      const s = new Set(prev);
      for (const id of ids) {
        if (marcar) s.add(id);
        else s.delete(id);
      }
      return s;
    });
  }

  function resolver(decision: DecisionRevision) {
    const ids = [...elegidos];
    if (ids.length === 0) return;
    setAviso(null);
    startTransition(async () => {
      const r = await resolverRevisionAction({ ids, decision, ...(decision === "ENTREGADO" && fechaEntrega ? { fecha: fechaEntrega } : {}) });
      if (r.ok) {
        setElegidos(new Set());
        setAviso({ ok: true, texto: `Listo: ${r.resueltos} ${r.resueltos === 1 ? "proyecto resuelto" : "proyectos resueltos"}. No se le avisó nada a ningún cliente.` });
        router.refresh();
      } else {
        setAviso({ ok: false, texto: r.error });
      }
    });
  }

  if (filas.length === 0) {
    return (
      <div className="fo-card flex flex-col items-center gap-2 px-6 py-14 text-center text-sm text-[var(--fo-muted)]">
        <Inbox className="size-8" aria-hidden />
        <p>No queda nada para revisar.</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="fo-card space-y-1 px-4 py-3 text-sm text-[var(--fo-text-secondary)]">
        <p>
          Son proyectos que quedaron abiertos con el evento (o el último movimiento) de hace más de 60 días. Mientras estén acá no aparecen en los tableros ni cuentan como
          vencidos. Elegí uno o varios y decidí qué pasó con ellos. <strong>No se le avisa nada al cliente.</strong>
        </p>
      </div>

      {puedeOperar ? (
        <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 rounded-[var(--fo-radius-sm)] border border-[var(--fo-border)] bg-[var(--fo-bg-elevated)] px-3 py-2 shadow-[var(--fo-shadow-xs)]">
          <span className="text-sm font-medium">{elegidos.size === 0 ? "Elegí proyectos de la lista" : `${elegidos.size} elegidos`}</span>
          <span className="flex-1" />
          <label className="flex items-center gap-1.5 text-xs text-[var(--fo-muted)]">
            Fecha de entrega (opcional)
            <input type="date" value={fechaEntrega} onChange={(e) => setFechaEntrega(e.target.value)} className="fo-input w-auto py-1 text-xs" />
          </label>
          {BOTONES.map((b) => (
            <button key={b.decision} type="button" title={b.ayuda} disabled={elegidos.size === 0 || pendiente} onClick={() => resolver(b.decision)} className={`${b.clase} inline-flex items-center gap-1.5 text-sm disabled:opacity-50`}>
              {b.icono}
              {b.texto}
            </button>
          ))}
        </div>
      ) : null}

      {aviso ? (
        <p role="status" className={`rounded-[var(--fo-radius-sm)] px-3 py-2 text-sm ${aviso.ok ? "bg-[var(--fo-success-soft)] text-[var(--fo-success)]" : "bg-[var(--fo-danger-soft)] text-[var(--fo-danger)]"}`}>
          {aviso.texto}
        </p>
      ) : null}

      {porFlujo.map(([flujo, lista]) => {
        const todos = lista.every((f) => elegidos.has(f.id));
        return (
          <section key={flujo} className="fo-card overflow-hidden">
            <header className="flex items-center gap-2 border-b border-[var(--fo-border)] px-4 py-2.5">
              {puedeOperar ? (
                <input type="checkbox" checked={todos} onChange={(e) => alternar(lista.map((f) => f.id), e.target.checked)} aria-label={`Elegir todos los de ${flujo}`} />
              ) : null}
              <h2 className="text-sm font-semibold">{flujo}</h2>
              <span className="rounded-full bg-[var(--fo-surface-hover)] px-2 text-xs font-semibold tabular-nums">{lista.length}</span>
            </header>
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-[var(--fo-muted)]">
                <tr>
                  {puedeOperar ? <th className="w-8 px-4 py-2" /> : null}
                  <th className="px-2 py-2 font-medium">Proyecto</th>
                  <th className="px-2 py-2 font-medium">Cliente</th>
                  <th className="px-2 py-2 font-medium">Evento</th>
                  <th className="px-2 py-2 font-medium">Quedó en</th>
                  <th className="px-2 py-2 font-medium">Último movimiento</th>
                </tr>
              </thead>
              <tbody>
                {lista.map((f) => (
                  <tr key={f.id} className="border-t border-[var(--fo-border)]">
                    {puedeOperar ? (
                      <td className="px-4 py-2">
                        <input type="checkbox" checked={elegidos.has(f.id)} onChange={(e) => alternar([f.id], e.target.checked)} aria-label={`Elegir ${f.nombre}`} />
                      </td>
                    ) : null}
                    <td className="px-2 py-2">
                      <Link href={`/proyectos/${encodeURIComponent(f.id)}`} className="font-medium hover:underline">
                        {f.nombre}
                      </Link>
                      <span className="ml-1.5 text-xs text-[var(--fo-muted)]">{f.numero}</span>
                      {f.suspendido ? <span className="ml-1.5 rounded-full bg-amber-100 px-1.5 text-[10px] font-semibold text-amber-800">Suspendido</span> : null}
                    </td>
                    <td className="px-2 py-2">{f.cliente}</td>
                    <td className="px-2 py-2 tabular-nums">{fecha(f.evento)}</td>
                    <td className="px-2 py-2 text-[var(--fo-text-secondary)]">{f.etapa ?? "—"}</td>
                    <td className="px-2 py-2 tabular-nums text-[var(--fo-text-secondary)]">{fecha(f.ultimoMovimiento)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        );
      })}
    </div>
  );
}
