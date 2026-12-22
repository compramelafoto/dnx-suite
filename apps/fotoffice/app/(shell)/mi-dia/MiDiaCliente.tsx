"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { ItemMiDia, MiDia } from "@/lib/mi-dia/vista";
import { conectarTelegram, noAplicaDesdeMiDia, tildarDesdeMiDia } from "./acciones";

// Componente de cliente: sólo importa tipos de `lib/mi-dia/vista` (puro) y las acciones de
// servidor. Nada de `datos.ts` ni de la base: todo llega por props desde la página.

const MENSAJE_FALLA = "No se pudo guardar el cambio. Probá de nuevo.";

const formatoDia = new Intl.DateTimeFormat("es-AR", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" });
const formatoCorto = new Intl.DateTimeFormat("es-AR", { timeZone: "UTC", weekday: "short", day: "numeric" });

const enFecha = (dia: string) => new Date(`${dia}T12:00:00.000Z`);
const mayuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** «Lunes 22 de diciembre». */
function diaLargo(dia: string): string {
  const p = Object.fromEntries(formatoDia.formatToParts(enFecha(dia)).map((x) => [x.type, x.value]));
  return `${mayuscula(p.weekday ?? "")} ${p.day} de ${p.month}`;
}

/** «Mar 23». */
function diaCorto(dia: string): string {
  const p = Object.fromEntries(formatoCorto.formatToParts(enFecha(dia)).map((x) => [x.type, x.value]));
  return `${mayuscula((p.weekday ?? "").replace(".", ""))} ${p.day}`;
}

/** «20/12». */
const diaYMes = (dia: string) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;

/**
 * La pantalla «Mi día»: lo atrasado y lo de hoy, con casilla para tildar y «No aplica» en las
 * tareas que no son obligatorias; lo nuevo, las cuotas para revisar (sólo quien administra), lo
 * que viene esta semana y las ventas del mes. Lo tildado desaparece enseguida; la página se
 * vuelve a pedir para traer los contadores al día.
 */
export function MiDiaCliente({ datos, hoy, ventas }: { datos: MiDia; hoy: string; ventas: string }) {
  const router = useRouter();
  const [pendiente, iniciar] = useTransition();
  const [ocultas, setOcultas] = useState<ReadonlySet<string>>(() => new Set());
  const [error, setError] = useState<string | null>(null);

  function actuar(item: ItemMiDia, accion: () => Promise<{ ok: true } | { ok: false; error: string }>) {
    setError(null);
    setOcultas((s) => new Set(s).add(item.id));
    const volver = () =>
      setOcultas((s) => {
        const n = new Set(s);
        n.delete(item.id);
        return n;
      });
    iniciar(async () => {
      try {
        const r = await accion();
        if (!r.ok) {
          volver();
          setError(r.error);
          return;
        }
        router.refresh();
      } catch {
        volver();
        setError(MENSAJE_FALLA);
      }
    });
  }

  const visibles = (items: ItemMiDia[]) => items.filter((i) => !ocultas.has(i.id));
  const atrasadas = visibles(datos.grupos.atrasadas);
  const deHoy = visibles(datos.grupos.hoy);
  const semana = datos.grupos.semana;
  const porcentaje = datos.totalHoy > 0 ? Math.round((datos.hechasHoy / datos.totalHoy) * 100) : 0;

  const fila = (item: ItemMiDia, fecha: string) => (
    <Fila
      key={`${item.tipo}-${item.id}`}
      item={item}
      fecha={fecha}
      deshabilitada={pendiente}
      onTildar={() => actuar(item, () => tildarDesdeMiDia(item.id, true))}
      onNoAplica={() => actuar(item, () => noAplicaDesdeMiDia(item.id))}
    />
  );

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm text-[var(--fo-muted)]">{diaLargo(hoy)}</p>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--fo-text)]">Buen día, {datos.nombre}</h1>
        </div>
        <div className="min-w-[16rem] space-y-1.5">
          <div className="flex justify-between text-sm">
            <span className="font-medium text-[var(--fo-text)]">
              Hecho hoy: {datos.hechasHoy} de {datos.totalHoy}
            </span>
            {datos.totalHoy > 0 ? <span className="text-[var(--fo-muted)]">{porcentaje} %</span> : null}
          </div>
          {datos.totalHoy > 0 ? (
            <div
              className="h-2.5 rounded-full bg-[var(--fo-border)]"
              role="progressbar"
              aria-label="Hecho hoy"
              aria-valuemin={0}
              aria-valuemax={datos.totalHoy}
              aria-valuenow={datos.hechasHoy}
            >
              <div className="h-2.5 rounded-full bg-[var(--fo-accent)]" style={{ width: `${porcentaje}%` }} />
            </div>
          ) : null}
        </div>
      </header>

      {error ? (
        <p role="alert" className="fo-card fo-alert-error text-sm text-[var(--fo-text)]">
          {error}
        </p>
      ) : null}

      <div className="flex flex-wrap items-start gap-6">
        <div className="min-w-0 flex-[999_1_36rem] space-y-5">
          {atrasadas.length > 0 ? (
            <section aria-labelledby="mi-dia-atrasadas" className="overflow-hidden rounded-[var(--fo-radius)] border border-red-200 bg-[var(--fo-surface)]">
              <h2 id="mi-dia-atrasadas" className="bg-red-50 px-4 py-3 text-base font-semibold text-red-800">
                Atrasadas · {atrasadas.length}
              </h2>
              <ul>{atrasadas.map((i) => fila(i, `Venció el ${diaYMes(i.vence)}`))}</ul>
            </section>
          ) : null}

          <section aria-labelledby="mi-dia-hoy" className="overflow-hidden rounded-[var(--fo-radius)] border border-[var(--fo-border)] bg-[var(--fo-surface)]">
            <h2 id="mi-dia-hoy" className="px-4 py-3 text-base font-semibold text-[var(--fo-text)]">
              Para hacer hoy{deHoy.length > 0 ? ` · ${deHoy.length}` : ""}
            </h2>
            {deHoy.length > 0 ? (
              <ul>{deHoy.map((i) => fila(i, "Hoy"))}</ul>
            ) : (
              <p className="border-t border-[var(--fo-border)] px-4 py-4 text-sm text-[var(--fo-muted)]">Nada pendiente para hoy.</p>
            )}
          </section>

          {datos.disponibles > 0 ? (
            <section aria-labelledby="mi-dia-nuevo" className="fo-card space-y-2">
              <h2 id="mi-dia-nuevo" className="text-base font-semibold text-[var(--fo-text)]">
                Lo nuevo
              </h2>
              <p className="text-sm text-[var(--fo-text)]">
                {datos.disponibles === 1 ? "Hay 1 consulta disponible" : `Hay ${datos.disponibles} consultas disponibles`}
                {" · "}
                <Link href="/bandeja?quien=disponibles" className="text-[var(--fo-accent)] underline">
                  Ir a la Bandeja
                </Link>
              </p>
            </section>
          ) : null}

          {datos.cuotasParaRevisar && (datos.cuotasParaRevisar.cantidad > 0 || datos.cuotasParaRevisar.atrasadas.length > 0) ? (
            <section aria-labelledby="mi-dia-cuotas" className="fo-card space-y-2">
              <h2 id="mi-dia-cuotas" className="text-base font-semibold text-[var(--fo-text)]">
                Cuotas para revisar
              </h2>
              {datos.cuotasParaRevisar.atrasadas.length > 0 ? (
                <>
                  <p className="text-sm text-[var(--fo-muted)]">Llevan 3 días o más sin cobrar:</p>
                  <ul className="space-y-1 text-sm">
                    {datos.cuotasParaRevisar.atrasadas.map((i) => (
                      <li key={`revisar-${i.id}`} className="text-[var(--fo-text)]">
                        {i.enlace ? (
                          <Link href={i.enlace} className="hover:underline">
                            {i.titulo}
                          </Link>
                        ) : (
                          i.titulo
                        )}
                        {i.detalle ? <span className="text-[var(--fo-muted)]"> · {i.detalle}</span> : null}
                      </li>
                    ))}
                  </ul>
                </>
              ) : null}
              {datos.cuotasParaRevisar.cantidad > 0 ? (
                <p className="text-sm text-[var(--fo-text)]">
                  {datos.cuotasParaRevisar.cantidad === 1
                    ? "Hay 1 cuota vencida antes de encender Mi día para revisar"
                    : `Hay ${datos.cuotasParaRevisar.cantidad} cuotas vencidas antes de encender Mi día para revisar`}
                  {" · "}
                  <Link href="/pedidos/informes" className="text-[var(--fo-accent)] underline">
                    Ir a Pedidos → Informes
                  </Link>
                </p>
              ) : null}
            </section>
          ) : null}
        </div>

        <aside className="min-w-0 flex-[1_1_18rem] space-y-5">
          <section aria-labelledby="mi-dia-semana" className="fo-card space-y-3">
            <h2 id="mi-dia-semana" className="text-base font-semibold text-[var(--fo-text)]">
              Esta semana
            </h2>
            {semana.length > 0 ? (
              <ul className="space-y-3 text-sm">
                {semana.map((i) => (
                  <li key={`${i.tipo}-${i.id}`} className="flex gap-3">
                    <span className="w-14 flex-none font-semibold text-[var(--fo-accent)]">{diaCorto(i.vence)}</span>
                    <span className="min-w-0 text-[var(--fo-text)]">
                      {i.enlace ? (
                        <Link href={i.enlace} className="hover:underline">
                          {i.titulo}
                        </Link>
                      ) : (
                        i.titulo
                      )}
                      {i.detalle ? <span className="text-[var(--fo-muted)]"> · {i.detalle}</span> : null}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-[var(--fo-muted)]">Nada más para esta semana.</p>
            )}
          </section>

          <section aria-label="Mis ventas del mes" className="fo-card">
            <p className="text-sm font-medium text-[var(--fo-text)]">{ventas}</p>
          </section>

          <Telegram conectado={datos.telegramConectado} />
        </aside>
      </div>
    </div>
  );
}

/** «Conectar Telegram»: pide un enlace al bot y lo ofrece para abrir (vale 30 minutos). */
function Telegram({ conectado }: { conectado: boolean }) {
  const [pendiente, iniciar] = useTransition();
  const [enlace, setEnlace] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (conectado) {
    return (
      <section aria-label="Telegram" className="fo-card">
        <p className="text-sm font-medium text-[var(--fo-text)]">Telegram conectado ✓</p>
      </section>
    );
  }

  function pedirEnlace() {
    setError(null);
    iniciar(async () => {
      try {
        const r = await conectarTelegram();
        if (r.ok) setEnlace(r.enlace);
        else setError(r.error);
      } catch {
        setError("No se pudo preparar el enlace de Telegram. Probá de nuevo.");
      }
    });
  }

  return (
    <section aria-label="Telegram" className="fo-card space-y-2">
      <p className="text-sm text-[var(--fo-text)]">Recibí tu resumen del día por Telegram cuando empieza tu horario.</p>
      {enlace ? (
        <>
          <a href={enlace} target="_blank" rel="noopener noreferrer" className="fo-btn fo-btn-primary inline-block text-sm">
            Abrir Telegram
          </a>
          <p className="text-xs text-[var(--fo-muted)]">En Telegram tocá «Iniciar». El enlace vale 30 minutos.</p>
        </>
      ) : (
        <button type="button" className="fo-btn fo-btn-secondary text-sm" disabled={pendiente} onClick={pedirEnlace}>
          Conectar Telegram
        </button>
      )}
      {error ? (
        <p role="alert" className="text-sm text-[var(--fo-danger)]">
          {error}
        </p>
      ) : null}
    </section>
  );
}

function Fila({
  item,
  fecha,
  deshabilitada,
  onTildar,
  onNoAplica,
}: {
  item: ItemMiDia;
  fecha: string;
  deshabilitada: boolean;
  onTildar: () => void;
  onNoAplica: () => void;
}) {
  const esTarea = item.tipo === "TAREA";
  return (
    <li className="flex flex-wrap items-center gap-3 border-t border-[var(--fo-border)] px-4 py-3 text-sm">
      {esTarea ? (
        <input
          type="checkbox"
          className="h-5 w-5 flex-none"
          checked={false}
          disabled={deshabilitada}
          aria-label={`Tildar ${item.titulo}`}
          onChange={onTildar}
        />
      ) : null}
      <div className="min-w-0 flex-[1_1_16rem]">
        <p className="font-medium text-[var(--fo-text)]">
          {item.enlace ? (
            <Link href={item.enlace} className="hover:underline">
              {item.titulo}
            </Link>
          ) : (
            item.titulo
          )}
          {esTarea && item.obligatoria ? <span className="ml-1 text-xs text-[var(--fo-danger)]">(obligatoria)</span> : null}
        </p>
        {item.detalle ? <p className="mt-0.5 text-xs text-[var(--fo-muted)]">{item.detalle}</p> : null}
      </div>
      {/* El texto de una cuota ya dice cuándo vence. */}
      {esTarea ? <span className="text-xs text-[var(--fo-muted)]">{fecha}</span> : null}
      {!esTarea && item.enlace ? (
        <Link href={item.enlace} className="fo-btn fo-btn-secondary text-sm">
          Abrir el cobro
        </Link>
      ) : null}
      {esTarea && item.puedeNoAplica ? (
        <details className="relative">
          <summary className="cursor-pointer list-none rounded-[var(--fo-radius-sm)] px-2 py-1 text-[var(--fo-muted)] hover:bg-[var(--fo-bg)]" aria-label={`Más opciones para ${item.titulo}`}>
            ⋯
          </summary>
          <div className="absolute right-0 z-10 mt-1 rounded-[var(--fo-radius-sm)] border border-[var(--fo-border)] bg-[var(--fo-surface)] p-1 shadow">
            <button
              type="button"
              className="whitespace-nowrap rounded-[var(--fo-radius-sm)] px-3 py-2 text-left text-sm text-[var(--fo-text)] hover:bg-[var(--fo-bg)] disabled:opacity-50"
              disabled={deshabilitada}
              onClick={onNoAplica}
            >
              No aplica
            </button>
          </div>
        </details>
      ) : null}
    </li>
  );
}
