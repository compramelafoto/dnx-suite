"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { HORARIOS_FIJOS, preguntaPublicarYa } from "@/lib/historias/panel";
import {
  cambiarPublicar,
  conectarCuentas,
  guardarAjustesHistorias,
  publicarYa,
  rehacerHistoria,
  reintentarHistoria,
  sacarHistoria,
} from "./actions";

/**
 * Partes interactivas de Comunicación → Historias. Estilo pedido por Daniel: botones rectangulares
 * de borde fino, mayúsculas espaciadas, blanco y negro, tilde verde. Nada de píldoras ni naranja.
 */

const BOTON =
  "inline-flex items-center justify-center gap-1 border border-black bg-white px-3 py-1.5 text-[11px] font-medium uppercase tracking-[0.18em] text-black transition-colors hover:bg-black hover:text-white disabled:cursor-not-allowed disabled:opacity-40";
const ERROR_CONEXION = "No pudimos conectar con el servidor. Probá de nuevo.";
const ZONA = "America/Argentina/Buenos_Aires";

type Respuesta = { ok: true; mensaje?: string } | { ok: false; error: string };

function useAccion() {
  const router = useRouter();
  const [pendiente, iniciar] = useTransition();
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);
  function correr(fn: () => Promise<Respuesta>) {
    setAviso(null);
    iniciar(async () => {
      const r = await fn().catch((): Respuesta => ({ ok: false, error: ERROR_CONEXION }));
      setAviso(r.ok ? { ok: true, texto: r.mensaje ?? "Listo." } : { ok: false, texto: r.error });
      router.refresh();
    });
  }
  return { pendiente, aviso, correr };
}

export function Aviso({ aviso }: { aviso: { ok: boolean; texto: string } | null }) {
  if (!aviso) return null;
  return (
    <p role="status" className={`text-sm ${aviso.ok ? "text-green-700" : "text-red-700"}`}>
      {aviso.ok ? "✓ " : ""}
      {aviso.texto}
    </p>
  );
}

const horaCorta = (iso: string) =>
  new Intl.DateTimeFormat("es-AR", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: ZONA }).format(new Date(iso));

// ---------------------------------------------------------------------------
// Cuentas e interruptor
// ---------------------------------------------------------------------------

export type CuentaVista = { handle: string; username: string | null; status: string | null; verificada: string | null };

export function CuentasYPublicar({
  cuentas,
  publicar,
  puedeGestionar,
}: {
  cuentas: CuentaVista[];
  publicar: boolean;
  puedeGestionar: boolean;
}) {
  const { pendiente, aviso, correr } = useAccion();
  return (
    <section aria-labelledby="cuentas-titulo" className="space-y-4 border border-black p-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <h2 id="cuentas-titulo" className="text-[11px] font-semibold uppercase tracking-[0.2em]">
            Cuentas de Instagram
          </h2>
          <ul className="space-y-1 text-sm">
            {cuentas.map((c) => {
              const activa = c.status === "ACTIVE";
              return (
                <li key={c.handle} className="flex flex-wrap items-baseline gap-2">
                  <span className="font-medium">@{c.handle}</span>
                  {activa ? (
                    <span className="text-green-700">✓ Conectada</span>
                  ) : c.status ? (
                    <span className="text-red-700">Sin permiso para publicar: hay que reconectarla</span>
                  ) : (
                    <span className="text-[var(--fo-muted)]">Sin conectar</span>
                  )}
                  {c.verificada ? <span className="text-xs text-[var(--fo-muted)]">· revisada {horaCorta(c.verificada)}</span> : null}
                </li>
              );
            })}
          </ul>
        </div>
        {puedeGestionar ? (
          <button type="button" className={BOTON} disabled={pendiente} onClick={() => correr(() => conectarCuentas())}>
            Conectar
          </button>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-3 border-t border-black/20 pt-4">
        <button
          type="button"
          role="switch"
          aria-checked={publicar}
          disabled={!puedeGestionar || pendiente}
          onClick={() => {
            if (!publicar && !window.confirm("¿Encender «Publicar»? Desde ahora las historias de la cola salen solas en Instagram, en su horario.")) return;
            correr(() => cambiarPublicar(!publicar));
          }}
          className={`${BOTON} min-w-40 ${publicar ? "bg-black text-white" : ""}`}
        >
          <span aria-hidden className={`inline-flex h-4 w-4 items-center justify-center border ${publicar ? "border-white text-green-400" : "border-black"}`}>
            {publicar ? "✓" : ""}
          </span>
          Publicar
        </button>
        <p className="text-sm">
          {publicar ? (
            <>
              <span className="font-medium">Encendido:</span> las historias salen solas en su horario.
            </>
          ) : (
            <>
              <span className="font-medium">Apagado:</span> se preparan las historias pero no salen.
            </>
          )}
        </p>
      </div>
      <Aviso aviso={aviso} />
    </section>
  );
}

// ---------------------------------------------------------------------------
// Cola
// ---------------------------------------------------------------------------

export type FilaVista = {
  id: string;
  galeriaId: string;
  evento: string;
  motivo: string;
  estado: string;
  scheduleAt: string;
  previa: string | null;
  etiquetas: string[];
  error: string | null;
};

const MOTIVO: Record<string, string> = { ANIVERSARIO: "Aniversario", CUMPLE: "Cumpleaños" };

function Historia({ h, handle, publicar, puedeGestionar }: { h: FilaVista; handle: string; publicar: boolean; puedeGestionar: boolean }) {
  const { pendiente, aviso, correr } = useAccion();
  return (
    <li className="flex gap-3 border-b border-black/15 py-3 last:border-b-0">
      <div className="w-20 shrink-0">
        {h.previa ? (
          <a href={h.previa} target="_blank" rel="noreferrer" title="Ver la historia en grande">
            {/* URL firmada del R2 privado, vence en 1 hora: no pasa por el optimizador de imágenes. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={h.previa} alt={`Historia de ${h.evento}`} className="aspect-[9/16] w-20 border border-black object-cover" loading="lazy" />
          </a>
        ) : (
          <div className="flex aspect-[9/16] w-20 items-center justify-center border border-dashed border-black/40 p-1 text-center text-[10px] uppercase tracking-wider text-[var(--fo-muted)]">
            Se dibuja 2 días antes
          </div>
        )}
      </div>
      <div className="min-w-0 flex-1 space-y-1 text-sm">
        <p className="text-[11px] uppercase tracking-[0.15em]">
          <time dateTime={h.scheduleAt}>{horaCorta(h.scheduleAt)}</time>
          {MOTIVO[h.motivo] ? <span className="ml-2 border border-black px-1">{MOTIVO[h.motivo]}</span> : null}
          {h.estado === "PROGRAMADA" ? <span className="ml-2 text-green-700">✓ Lista</span> : null}
        </p>
        <p className="font-medium">
          <a href={`/galerias/${encodeURIComponent(h.galeriaId)}?tab=configuracion`} className="hover:underline">
            {h.evento}
          </a>
        </p>
        <p className="break-words text-xs text-[var(--fo-muted)]">{h.etiquetas.map((e) => `@${e}`).join(" ")}</p>
        {h.error ? <p className="text-xs text-red-700">{h.error}</p> : null}
        {puedeGestionar ? (
          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              className={BOTON}
              disabled={pendiente}
              onClick={() => window.confirm(`¿Sacar esta historia de ${h.evento}? No sale y no se vuelve a programar.`) && correr(() => sacarHistoria(h.id))}
            >
              Sacar
            </button>
            <button type="button" className={BOTON} disabled={pendiente} onClick={() => correr(() => rehacerHistoria(h.id))}>
              Rehacer
            </button>
            <button
              type="button"
              className={BOTON}
              disabled={pendiente}
              onClick={() => {
                // Apagado: se pide confirmar y la acción recibe `confirmado: true` (el servidor la rechaza sin eso).
                const p = preguntaPublicarYa({ publicar, handle, evento: h.evento });
                if (window.confirm(p.texto)) correr(() => publicarYa(h.id, p.confirmado));
              }}
            >
              Publicar ya
            </button>
          </div>
        ) : null}
        {pendiente ? <p className="text-xs text-[var(--fo-muted)]">Trabajando… (dibujar una historia tarda unos segundos)</p> : null}
        <Aviso aviso={aviso} />
      </div>
    </li>
  );
}

export function Cola({
  columnas,
  publicar,
  puedeGestionar,
}: {
  columnas: { handle: string; filas: FilaVista[] }[];
  /** Interruptor «Publicar»: apagado, «Publicar ya» pide confirmación. */
  publicar: boolean;
  puedeGestionar: boolean;
}) {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {columnas.map((c) => (
        <section key={c.handle} aria-label={`Cola de @${c.handle}`} className="border border-black p-4">
          <h2 className="text-[11px] font-semibold uppercase tracking-[0.2em]">
            @{c.handle} <span className="font-normal text-[var(--fo-muted)]">· {c.filas.length}</span>
          </h2>
          {c.filas.length === 0 ? (
            <p className="pt-3 text-sm text-[var(--fo-muted)]">No hay historias en los próximos 7 días.</p>
          ) : (
            <ul>
              {c.filas.map((h) => (
                <Historia key={h.id} h={h} handle={c.handle} publicar={publicar} puedeGestionar={puedeGestionar} />
              ))}
            </ul>
          )}
        </section>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Historial: reintentar una que falló
// ---------------------------------------------------------------------------

/** «Reintentar» de una historia FALLIDA. Pudo haber salido igual: se pide revisar Instagram antes. */
export function Reintentar({ id, handle }: { id: string; handle: string }) {
  const { pendiente, aviso, correr } = useAccion();
  return (
    <div className="space-y-1 pt-1">
      <button
        type="button"
        className={BOTON}
        disabled={pendiente}
        onClick={() => {
          if (window.confirm(`Antes de reintentar, revisá en Instagram si la historia ya salió. ¿Reintentar ahora en @${handle}?`)) {
            correr(() => reintentarHistoria(id, true));
          }
        }}
      >
        Reintentar
      </button>
      {pendiente ? <p className="text-xs text-[var(--fo-muted)]">Publicando…</p> : null}
      <Aviso aviso={aviso} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Ajustes
// ---------------------------------------------------------------------------

export function AjustesHistorias({
  inicial,
  puedeGestionar,
}: {
  inicial: { porDiaPorCuenta: number; porEvento: number; horarios: string[] };
  puedeGestionar: boolean;
}) {
  const { pendiente, aviso, correr } = useAccion();
  const [v, setV] = useState({
    porDiaPorCuenta: String(inicial.porDiaPorCuenta),
    porEvento: String(inicial.porEvento),
    // Sólo los horarios del cron que publica; uno viejo fuera de la lista se descarta al guardar.
    horarios: inicial.horarios.filter((h) => HORARIOS_FIJOS.includes(h)),
  });
  const bloqueado = !puedeGestionar || pendiente;
  return (
    <form
      className="max-w-xl space-y-4 border border-black p-4"
      aria-label="Ajustes de las historias"
      onSubmit={(e) => {
        e.preventDefault();
        correr(() => guardarAjustesHistorias(v));
      }}
    >
      <div className="fo-field-stack">
        <label className="fo-label" htmlFor="h-por-dia">Historias por día en cada cuenta</label>
        <input id="h-por-dia" type="number" min={1} max={10} step={1} className="fo-input max-w-28" value={v.porDiaPorCuenta} onChange={(e) => setV({ ...v, porDiaPorCuenta: e.target.value })} disabled={bloqueado} />
        <p className="text-xs text-[var(--fo-muted)]">Entre 1 y 10. Los saludos de cumpleaños y aniversario también cuentan.</p>
      </div>
      <div className="fo-field-stack">
        <label className="fo-label" htmlFor="h-por-evento">Historias por evento</label>
        <input id="h-por-evento" type="number" min={1} max={5} step={1} className="fo-input max-w-28" value={v.porEvento} onChange={(e) => setV({ ...v, porEvento: e.target.value })} disabled={bloqueado} />
        <p className="text-xs text-[var(--fo-muted)]">Entre 1 y 5, con al menos 2 días entre una y otra del mismo evento.</p>
      </div>
      <fieldset className="fo-field-stack">
        <legend className="fo-label">Horarios</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-2">
          {HORARIOS_FIJOS.map((h) => (
            <label key={h} className="inline-flex items-center gap-2 text-sm tabular-nums">
              <input
                type="checkbox"
                checked={v.horarios.includes(h)}
                onChange={(e) =>
                  setV({ ...v, horarios: e.target.checked ? [...v.horarios, h].sort() : v.horarios.filter((x) => x !== h) })
                }
                disabled={bloqueado}
              />
              {h}
            </label>
          ))}
        </div>
        <p className="text-xs text-[var(--fo-muted)]">Hora argentina. Son los horarios en que corre la publicación automática: tildá en cuáles sale una historia.</p>
      </fieldset>
      {puedeGestionar ? (
        <button type="submit" className={BOTON} disabled={bloqueado}>
          Guardar ajustes
        </button>
      ) : (
        <p className="text-sm text-[var(--fo-muted)]">Para cambiar los ajustes hace falta gestionar Comunicación.</p>
      )}
      <Aviso aviso={aviso} />
    </form>
  );
}
