"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { ArrowRight, CalendarDays, CheckCircle2, ClipboardList, PartyPopper, Search, UserRound } from "lucide-react";
import { cerrarAction, moverAction } from "@/app/actions/circuitos";
import { FASES_DE_GRUPO, GRUPO_INFO, infoDeFase, type Grupo, type TarjetaGrupo } from "@/lib/proyectos/grupos-puro";
import { ESTILO_URGENCIA, fechaCorta } from "./en-curso/estado-tarjeta";

/** Color de la barra de cada columna, en el orden de las fases del grupo. */
const PALETA = ["bg-slate-400", "bg-pink-500", "bg-sky-500", "bg-amber-400", "bg-violet-500", "bg-teal-500", "bg-emerald-500"];

const SEMAFORO: Record<TarjetaGrupo["urgencia"], { punto: string; texto: string }> = {
  VENCIDO: { punto: "bg-[var(--fo-danger)]", texto: "Vencido" },
  HOY: { punto: "bg-amber-500", texto: "Vence hoy" },
  PRONTO: { punto: "bg-amber-400", texto: "Vence pronto" },
  OK: { punto: "bg-emerald-500", texto: "En tiempo" },
  SIN_FECHA: { punto: "bg-slate-300", texto: "Sin fecha" },
};

function textoVence(t: TarjetaGrupo): string {
  if (t.cerrado) return "Terminado";
  if (!t.vence) return "Sin fecha";
  if (t.urgencia === "VENCIDO") return `Venció ${fechaCorta(t.vence)}`;
  if (t.urgencia === "HOY") return "Vence hoy";
  return `Vence ${fechaCorta(t.vence)}`;
}

export function TableroGrupo({ grupo, tarjetas, puedeOperar }: { grupo: Grupo; tarjetas: TarjetaGrupo[]; puedeOperar: boolean }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [flujo, setFlujo] = useState("");
  const [soloVencidos, setSoloVencidos] = useState(false);
  const [ocupada, setOcupada] = useState<string | null>(null);
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);
  const [, startTransition] = useTransition();
  const fases = FASES_DE_GRUPO[grupo];

  const flujos = useMemo(() => {
    const m = new Map<string, { nombre: string; n: number }>();
    for (const t of tarjetas) {
      const r = m.get(t.recorrido.id) ?? { nombre: t.recorrido.nombre, n: 0 };
      if (!t.cerrado) r.n += 1;
      m.set(t.recorrido.id, r);
    }
    return [...m.entries()].sort((a, b) => a[1].nombre.localeCompare(b[1].nombre, "es"));
  }, [tarjetas]);

  const visibles = useMemo(() => {
    const busca = q.trim().toLowerCase();
    return tarjetas.filter(
      (t) =>
        (!flujo || t.recorrido.id === flujo) &&
        (!soloVencidos || t.urgencia === "VENCIDO") &&
        (!busca || `${t.cliente} ${t.nombre} ${t.numero}`.toLowerCase().includes(busca)),
    );
  }, [tarjetas, q, flujo, soloVencidos]);

  const vencidos = tarjetas.filter((t) => t.urgencia === "VENCIDO").length;

  function ordenar(lista: TarjetaGrupo[]): TarjetaGrupo[] {
    const peso = { VENCIDO: 0, HOY: 1, PRONTO: 2, OK: 3, SIN_FECHA: 4 } as const;
    return [...lista].sort((a, b) => peso[a.urgencia] - peso[b.urgencia] || (a.vence ?? "9").localeCompare(b.vence ?? "9"));
  }

  function avanzar(t: TarjetaGrupo) {
    setOcupada(t.journeyId);
    setAviso(null);
    startTransition(async () => {
      const r = t.siguiente
        ? await moverAction({ journeyId: t.journeyId, destinoId: t.siguiente.id, esperado: t.enteredStageAt })
        : await cerrarAction({ journeyId: t.journeyId, salida: "TERMINADO", esperado: t.enteredStageAt });
      setOcupada(null);
      if (r.ok) {
        setAviso({ ok: true, texto: `${t.cliente}: ${t.siguiente ? `pasó a «${t.siguiente.nombre}»` : "terminado"}.` });
        router.refresh();
      } else {
        setAviso({ ok: false, texto: `${t.cliente}: ${r.error}` });
      }
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <label className="relative min-w-[220px] flex-1">
          <span className="sr-only">Buscar</span>
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-[var(--fo-muted)]" aria-hidden />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Buscar cliente, proyecto o número"
            className="fo-input w-full pl-8"
          />
        </label>
        <select value={flujo} onChange={(e) => setFlujo(e.target.value)} className="fo-input w-auto" aria-label="Flujo">
          <option value="">Todos los flujos</option>
          {flujos.map(([id, f]) => (
            <option key={id} value={id}>
              {f.nombre} ({f.n})
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => setSoloVencidos((v) => !v)}
          aria-pressed={soloVencidos}
          className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
            soloVencidos ? "border-[var(--fo-danger)] bg-[var(--fo-danger-soft)] text-[var(--fo-danger)]" : "border-[var(--fo-border)] text-[var(--fo-text-secondary)] hover:border-[var(--fo-danger)]"
          }`}
        >
          Sólo vencidos ({vencidos})
        </button>
      </div>

      {aviso ? (
        <p role="status" className={`rounded-[var(--fo-radius-sm)] px-3 py-2 text-sm ${aviso.ok ? "bg-[var(--fo-success-soft)] text-[var(--fo-success)]" : "bg-[var(--fo-danger-soft)] text-[var(--fo-danger)]"}`}>
          {aviso.texto}
        </p>
      ) : null}

      {tarjetas.length === 0 ? (
        <div className="fo-card flex flex-col items-center gap-2 px-6 py-14 text-center text-sm text-[var(--fo-muted)]">
          <ClipboardList className="size-8" aria-hidden />
          <p>No hay trabajos de {GRUPO_INFO[grupo].titulo.toLowerCase()} en curso.</p>
        </div>
      ) : (
        <div className="-mx-1 overflow-x-auto pb-2">
          <div className="grid gap-3 px-1" style={{ gridTemplateColumns: `repeat(${fases.length}, minmax(210px, 1fr))` }}>
            {fases.map((f, i) => {
              const lista = ordenar(visibles.filter((t) => t.fase === f));
              const info = infoDeFase(grupo, f);
              return (
                <section key={f} aria-label={info.titulo} className="flex min-h-[240px] min-w-0 flex-col gap-2">
                  <header className="rounded-[var(--fo-radius-sm)] bg-[var(--fo-surface-hover)] px-3 py-2">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="flex items-center gap-2 text-sm font-semibold">
                        <span className={`size-2.5 rounded-full ${PALETA[i % PALETA.length]}`} aria-hidden />
                        {info.titulo}
                      </h2>
                      <span className="rounded-full bg-[var(--fo-bg-elevated)] px-2 text-xs font-semibold tabular-nums">{lista.length}</span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-[var(--fo-muted)]">{info.ayuda}</p>
                  </header>
                  {lista.length === 0 ? (
                    <p className="rounded-[var(--fo-radius-sm)] border border-dashed border-[var(--fo-border)] px-3 py-6 text-center text-xs text-[var(--fo-muted-soft)]">Nada acá</p>
                  ) : (
                    lista.map((t) => <Tarjeta key={t.journeyId} t={t} puedeOperar={puedeOperar} ocupada={ocupada === t.journeyId} onAvanzar={() => avanzar(t)} />)
                  )}
                </section>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function Tarjeta({ t, puedeOperar, ocupada, onAvanzar }: { t: TarjetaGrupo; puedeOperar: boolean; ocupada: boolean; onAvanzar: () => void }) {
  const s = SEMAFORO[t.urgencia];
  return (
    <article
      className={`relative space-y-1.5 overflow-hidden rounded-[var(--fo-radius-sm)] border bg-[var(--fo-bg-elevated)] px-2.5 pb-2 pt-2.5 shadow-[var(--fo-shadow-xs)] transition hover:shadow-[var(--fo-shadow-sm)] ${
        t.urgencia === "VENCIDO" ? "border-[var(--fo-danger-border)]" : "border-[var(--fo-border)]"
      } ${ocupada ? "opacity-60" : ""}`}
    >
      {t.pasos > 0 ? (
        <div className="absolute inset-x-0 top-0 flex h-[3px] gap-px" aria-hidden>
          {Array.from({ length: t.pasos }, (_, i) => (
            <span key={i} className={`flex-1 ${i < t.paso ? "bg-[var(--fo-accent)]" : "bg-[var(--fo-border)]"}`} />
          ))}
        </div>
      ) : null}
      <div className="flex items-start gap-2">
        {!t.cerrado ? <span className={`mt-1.5 size-2.5 shrink-0 rounded-full ${s.punto}`} title={s.texto} aria-label={s.texto} /> : null}
        <div className="min-w-0 flex-1">
          <Link href={`/proyectos/${encodeURIComponent(t.proyectoId)}`} className="block truncate text-[13px] font-semibold text-[var(--fo-text)] hover:underline">
            {t.nombre}
          </Link>
          <p className="truncate text-[11px] text-[var(--fo-muted)]">{t.cliente}</p>
        </div>
        {t.evento ? (
          <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium tabular-nums text-[var(--fo-text-secondary)]" title="Fecha del evento">
            <PartyPopper className="size-3" aria-hidden />
            {fechaCorta(t.evento)}
          </span>
        ) : null}
      </div>
      <p className="truncate text-[11px] text-[var(--fo-text-secondary)]" title={`${t.recorrido.nombre} · ${t.etapa?.nombre ?? "Terminado"}`}>
        {t.recorrido.nombre} · {t.cerrado ? "Terminado" : `${t.etapa?.nombre ?? ""} · paso ${t.paso} de ${t.pasos}`}
      </p>
      <div className="flex items-center gap-1.5">
        <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 py-0.5 text-[10.5px] tabular-nums ${ESTILO_URGENCIA[t.urgencia]}`}>
          <CalendarDays className="size-3" aria-hidden />
          {textoVence(t)}
        </span>
        {t.responsable ? (
          <span className="inline-flex min-w-0 items-center gap-1 truncate text-[10.5px] text-[var(--fo-muted)]">
            <UserRound className="size-3 shrink-0" aria-hidden />
            {t.responsable}
          </span>
        ) : null}
        <span className="flex-1" />
        {!t.cerrado && puedeOperar ? (
          <button
            type="button"
            onClick={onAvanzar}
            disabled={ocupada}
            title={t.siguiente ? `Pasar a «${t.siguiente.nombre}»` : "Terminar el trabajo"}
            className="inline-flex max-w-[140px] items-center gap-1 rounded-[var(--fo-radius-sm)] border border-[var(--fo-border)] px-1.5 py-0.5 text-[10.5px] font-semibold text-[var(--fo-text)] transition hover:border-[var(--fo-accent)] disabled:opacity-50"
          >
            <span className="truncate">{t.siguiente ? t.siguiente.nombre : "Terminar"}</span>
            {t.siguiente ? <ArrowRight className="size-3 shrink-0" aria-hidden /> : <CheckCircle2 className="size-3 shrink-0" aria-hidden />}
          </button>
        ) : null}
      </div>
    </article>
  );
}
