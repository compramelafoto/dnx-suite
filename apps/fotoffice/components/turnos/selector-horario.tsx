"use client";

import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { dayNumberYmd, firstOfMonthYmd, miniMonthWeeks, monthLabelYmd, sameMonthYmd } from "@/lib/bookings/calendar-view";
import type { DiaConHorarios } from "@/lib/turnos/disponibilidad";

const DIAS_SEMANA = [
  ["Lun", "Lunes"],
  ["Mar", "Martes"],
  ["Mié", "Miércoles"],
  ["Jue", "Jueves"],
  ["Vie", "Viernes"],
  ["Sáb", "Sábado"],
  ["Dom", "Domingo"],
] as const;

/**
 * Elegir día y hora: un almanaque mensual donde sólo se pueden tocar los días con lugar y, al lado
 * (abajo en el celular), los horarios de ese día. El horario elegido viaja en el campo oculto
 * `inicio` (instante ISO). Todo en hora de Argentina (ya viene formateado del servidor).
 */
export function SelectorHorario({ dias, onElegir }: { dias: DiaConHorarios[]; onElegir?: (inicio: string | null) => void }) {
  const [dia, setDia] = useState<string>(dias[0]?.ymd ?? "");
  const [inicio, setInicio] = useState<string | null>(null);
  const actual = dias.find((d) => d.ymd === dia) ?? dias[0];
  const [mes, setMes] = useState<string>(() => (dias[0] ? firstOfMonthYmd(dias[0].ymd) : ""));

  function elegir(v: string | null) {
    setInicio(v);
    onElegir?.(v);
  }

  if (!actual) return null;

  const conLugar = new Map(dias.map((d) => [d.ymd, d]));
  // Las flechas no salen de los meses en los que hay algo para reservar.
  const primerMes = firstOfMonthYmd(dias[0].ymd);
  const ultimoMes = firstOfMonthYmd(dias[dias.length - 1].ymd);
  const semanas = miniMonthWeeks(mes).filter((semana) => semana.some((ymd) => sameMonthYmd(ymd, mes)));
  const mesConLugar = dias.some((d) => sameMonthYmd(d.ymd, mes));

  return (
    <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,15rem)] md:gap-8">
      <input type="hidden" name="inicio" value={inicio ?? ""} />
      <div>
        <p className="mb-3 text-sm font-medium">1. Elegí el día</p>
        <div className="mb-2 flex items-center justify-between">
          <button
            type="button"
            className="fo-icon-btn size-10 disabled:cursor-default disabled:opacity-30"
            aria-label="Mes anterior"
            disabled={mes <= primerMes}
            onClick={() => setMes((m) => firstOfMonthYmd(m, -1))}
          >
            <ChevronLeft className="size-5" />
          </button>
          <p className="text-base font-semibold first-letter:uppercase" aria-live="polite">
            {monthLabelYmd(mes)}
          </p>
          <button
            type="button"
            className="fo-icon-btn size-10 disabled:cursor-default disabled:opacity-30"
            aria-label="Mes siguiente"
            disabled={mes >= ultimoMes}
            onClick={() => setMes((m) => firstOfMonthYmd(m, 1))}
          >
            <ChevronRight className="size-5" />
          </button>
        </div>
        <table className="w-full table-fixed border-collapse text-center tabular-nums">
          <thead>
            <tr className="text-xs text-[var(--fo-muted)]">
              {DIAS_SEMANA.map(([corto, largo]) => (
                <th key={corto} scope="col" abbr={largo} className="h-8 font-medium">
                  {corto}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {semanas.map((semana) => (
              <tr key={semana[0]}>
                {semana.map((ymd) => {
                  if (!sameMonthYmd(ymd, mes)) return <td key={ymd} />;
                  const libre = conLugar.get(ymd);
                  const elegido = ymd === actual.ymd;
                  return (
                    <td key={ymd} className="p-0.5">
                      {libre ? (
                        <button
                          type="button"
                          aria-label={libre.etiqueta}
                          aria-pressed={elegido}
                          onClick={() => {
                            setDia(ymd);
                            elegir(null);
                          }}
                          className={`mx-auto flex size-10 items-center justify-center rounded-full text-sm font-semibold transition-colors ${
                            elegido
                              ? "bg-[var(--fo-accent)] text-[var(--fo-on-accent,#fff)]"
                              : "bg-[color-mix(in_srgb,var(--fo-accent)_14%,transparent)] hover:bg-[color-mix(in_srgb,var(--fo-accent)_32%,transparent)]"
                          }`}
                        >
                          {dayNumberYmd(ymd)}
                        </button>
                      ) : (
                        <span className="mx-auto flex size-10 items-center justify-center text-sm text-[var(--fo-muted-soft)] opacity-60">
                          {dayNumberYmd(ymd)}
                        </span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-3 text-xs text-[var(--fo-muted)]">
          {mesConLugar ? "Los días con color tienen horarios libres." : "Este mes no tiene horarios libres. Probá con otro."}
        </p>
      </div>
      <div>
        <p className="text-sm font-medium">2. Elegí el horario</p>
        <p className="mb-3 mt-1 text-sm text-[var(--fo-muted)] first-letter:uppercase" aria-live="polite">
          {actual.etiqueta}
        </p>
        <div className="grid grid-cols-3 gap-2 md:grid-cols-2" role="group" aria-label={`Horarios del ${actual.etiqueta}`}>
          {actual.horarios.map((h) => (
            <button
              key={h.inicio}
              type="button"
              aria-pressed={inicio === h.inicio}
              onClick={() => elegir(h.inicio)}
              className={`rounded-[var(--fo-radius-sm)] border px-3 py-2 text-sm tabular-nums transition ${
                inicio === h.inicio ? "border-[var(--fo-accent)] bg-[var(--fo-accent)] text-[var(--fo-on-accent,#fff)]" : "border-[var(--fo-border)] hover:border-[var(--fo-accent)]"
              }`}
            >
              {h.hora}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
