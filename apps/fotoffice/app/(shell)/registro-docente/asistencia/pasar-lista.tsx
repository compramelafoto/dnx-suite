"use client";

import Link from "next/link";
import { Boton, claseBoton } from "@/components/docente";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { horaArgentina } from "@/lib/registro-docente/asistencia";
import {
  alConfirmarEnvio,
  alRechazarEnvio,
  cambiarHora,
  claveDePlanilla,
  completarPresentes,
  cuerpoDeEnvio,
  fusionarPlanilla,
  guardarPlanillaLocal,
  leerPlanillasLocales,
  marcar,
  marcarHoraDocente,
  marcarSinClase,
  planillaVacia,
  planillasParaEnviar,
  resumen,
  type Planilla,
} from "@/lib/registro-docente/cola-asistencia";
import { esFalloDeConexion } from "@/lib/eventos/acreditacion/ui/offline-queue";
import type { DatosPasarLista } from "@/lib/registro-docente/servidor";
import { ContadorCargados, FilaAsistencia } from "./fila-asistencia";

/** Cada cuánto reintenta solo mientras quede algo sin mandar (ms). */
const REINTENTO_MS = 30_000;

function sumarDias(iso: string, n: number): string {
  const d = new Date(`${iso}T12:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function fechaLarga(iso: string): string {
  const t = new Date(`${iso}T12:00:00.000Z`).toLocaleDateString("es-AR", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" });
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** Planillas que vinieron del servidor, por clave. */
function planillasDelServidor(cursos: DatosPasarLista): Map<string, Planilla> {
  const m = new Map<string, Planilla>();
  for (const c of cursos) {
    for (const k of c.clases) {
      m.set(claveDePlanilla(c.id, k.fecha), {
        cursoId: c.id,
        fecha: k.fecha,
        sinClase: k.sinClase,
        motivo: k.motivo,
        horaDocente: k.horaDocente,
        registros: Object.fromEntries(k.registros.map((r) => [r.estudianteId, { estado: r.estado, horaLlegada: r.horaLlegada, anotadaAt: r.anotadaAt }])),
        pendiente: false,
        error: null,
      });
    }
  }
  return m;
}

export function PasarLista({ cursos, hoy }: { cursos: DatosPasarLista; hoy: string }) {
  const [cursoId, setCursoId] = useState(cursos[0]?.id ?? "");
  const [fecha, setFecha] = useState(hoy);
  const [planillas, setPlanillas] = useState<Map<string, Planilla>>(() => planillasDelServidor(cursos));
  const [listo, setListo] = useState(false);
  const [enLinea, setEnLinea] = useState(true);
  const [enviando, setEnviando] = useState(false);
  const [mensaje, setMensaje] = useState<string | null>(null);
  const planillasRef = useRef(planillas);
  const enviandoRef = useRef(false);

  // Al abrir: junta lo del servidor con lo que quedó guardado en el celular sin mandar.
  useEffect(() => {
    const locales = leerPlanillasLocales();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- el almacenamiento del celular sólo existe al montar
    setPlanillas((prev) => {
      const m = new Map(prev);
      for (const l of locales) {
        const k = claveDePlanilla(l.cursoId, l.fecha);
        const f = fusionarPlanilla(m.get(k), l);
        if (f) m.set(k, f);
      }
      return m;
    });
    setEnLinea(navigator.onLine);
    setListo(true);
  }, []);

  useEffect(() => {
    planillasRef.current = planillas;
    if (!listo) return;
    for (const p of planillas.values()) guardarPlanillaLocal(p);
  }, [planillas, listo]);

  const enviar = useCallback(async () => {
    if (enviandoRef.current) return;
    const pendientes = planillasParaEnviar(planillasRef.current.values());
    if (!pendientes.length) return;
    enviandoRef.current = true;
    setEnviando(true);
    let sinConexion = false;
    for (const p of pendientes) {
      try {
        const res = await fetch("/api/registro-docente/asistencia", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(cuerpoDeEnvio(p)),
        });
        if (res.ok) {
          setPlanillas((prev) => {
            const m = new Map(prev);
            const k = claveDePlanilla(p.cursoId, p.fecha);
            const actual = m.get(k);
            if (actual) m.set(k, alConfirmarEnvio(actual, p));
            return m;
          });
        } else {
          const json = (await res.json().catch(() => ({}))) as { error?: string };
          setPlanillas((prev) => {
            const m = new Map(prev);
            const k = claveDePlanilla(p.cursoId, p.fecha);
            const actual = m.get(k);
            if (actual) m.set(k, alRechazarEnvio(actual, json.error ?? `Error ${res.status}`));
            return m;
          });
        }
      } catch (e) {
        if (esFalloDeConexion(e)) {
          sinConexion = true;
          break;
        }
        throw e;
      }
    }
    setMensaje(sinConexion ? "Sin señal: la lista queda guardada en este celular y se manda sola cuando vuelva." : null);
    if (sinConexion) setEnLinea(false);
    enviandoRef.current = false;
    setEnviando(false);
  }, []);

  useEffect(() => {
    const alVolver = () => {
      setEnLinea(true);
      void enviar();
    };
    const alCaer = () => setEnLinea(false);
    window.addEventListener("online", alVolver);
    window.addEventListener("offline", alCaer);
    return () => {
      window.removeEventListener("online", alVolver);
      window.removeEventListener("offline", alCaer);
    };
  }, [enviar]);

  const pendientes = [...planillas.values()].filter((p) => p.pendiente);
  const conError = pendientes.filter((p) => p.error);
  const hayPendientes = pendientes.some((p) => !p.error);

  // Manda apenas hay algo nuevo, y reintenta cada 30 s: el wifi de la escuela a veces «está» pero
  // no sale a internet, y ahí el aviso de «volvió la conexión» nunca llega.
  useEffect(() => {
    if (!listo || !hayPendientes) return;
    const primero = setTimeout(() => void enviar(), 800);
    const id = setInterval(() => void enviar(), REINTENTO_MS);
    return () => {
      clearTimeout(primero);
      clearInterval(id);
    };
  }, [listo, hayPendientes, planillas, enviar]);

  const curso = cursos.find((c) => c.id === cursoId);
  const estudiantes = useMemo(
    () => (curso ? curso.estudiantes.filter((e) => !e.baja || e.baja > fecha) : []),
    [curso, fecha],
  );
  const ids = useMemo(() => estudiantes.map((e) => e.id), [estudiantes]);
  const clave = claveDePlanilla(cursoId, fecha);
  const planilla = planillas.get(clave) ?? planillaVacia(cursoId, fecha);
  const cuenta = resumen(planillas.get(clave), ids);

  const actualizar = (f: (p: Planilla) => Planilla) =>
    setPlanillas((prev) => {
      const m = new Map(prev);
      m.set(clave, f(m.get(clave) ?? planillaVacia(cursoId, fecha)));
      return m;
    });

  if (!cursos.length) {
    return <div className="rounded-[var(--doc-radio-tarjeta)] border border-[var(--doc-borde)] bg-[var(--doc-superficie)] p-6 text-sm text-[var(--doc-texto-2)]">Primero cargá una escuela y sus cursos en «Escuelas y cursos».</div>;
  }

  return (
    <div className="space-y-4">
      <div
        className={`flex flex-wrap items-center justify-between gap-2 rounded-[var(--doc-radio-campo)] border p-3 text-sm ${enLinea ? "border-[var(--doc-borde)] bg-[var(--doc-superficie)]" : "border-[var(--doc-aviso-claro)] bg-[var(--doc-aviso-suave)] text-[var(--doc-aviso)]"}`}
        role="status"
      >
        <span>
          {enLinea ? "● Con conexión" : "○ Sin señal"}
          {pendientes.length ? ` · ${pendientes.length} ${pendientes.length === 1 ? "lista sin mandar" : "listas sin mandar"}` : listo ? " · Todo guardado" : ""}
          {enviando ? " · Mandando…" : ""}
        </span>
        {hayPendientes ? (
          <Boton variante="secundario" onClick={() => void enviar()}>
            Mandar ahora
          </Boton>
        ) : null}
      </div>
      {mensaje ? <p className="rounded-[var(--doc-radio-campo)] bg-[var(--doc-aviso-suave)] p-3 text-sm text-[var(--doc-aviso)]">{mensaje}</p> : null}
      {conError.map((p) => (
        <div key={claveDePlanilla(p.cursoId, p.fecha)} className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--doc-radio-campo)] bg-[var(--doc-peligro-suave)] p-3 text-sm text-[var(--doc-peligro)]">
          <span>
            {cursos.find((c) => c.id === p.cursoId)?.nombre ?? "Curso"} ({p.fecha.split("-").reverse().join("/")}): {p.error}
          </span>
          <Boton
            variante="secundario"
            onClick={() =>
              setPlanillas((prev) => {
                const m = new Map(prev);
                m.set(claveDePlanilla(p.cursoId, p.fecha), { ...p, error: null });
                return m;
              })
            }
          >
            Reintentar
          </Boton>
        </div>
      ))}

      <div className="flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Curso">
        {cursos.map((c) => (
          <button
            key={c.id}
            type="button"
            role="tab"
            aria-selected={c.id === cursoId}
            onClick={() => setCursoId(c.id)}
            className={`min-h-11 shrink-0 rounded-full border px-4 text-sm ${c.id === cursoId ? "border-[var(--doc-primario)] bg-[var(--doc-primario-suave)] font-semibold text-[var(--doc-primario)]" : "border-[var(--doc-borde-campo)] bg-[var(--doc-superficie)] text-[var(--doc-texto-boton)]"}`}
          >
            {c.nombre}
          </button>
        ))}
      </div>

      <div className="flex items-center gap-2">
        <Boton variante="secundario" onClick={() => setFecha(sumarDias(fecha, -1))} aria-label="Día anterior" title="Día anterior">
          ‹
        </Boton>
        <input type="date" value={fecha} max={hoy} onChange={(e) => e.target.value && setFecha(e.target.value)} className="min-h-11 flex-1 rounded-[var(--doc-radio-campo)] border border-[var(--doc-borde-campo)] bg-[var(--doc-superficie)] px-3 text-[var(--doc-texto)]" aria-label="Fecha de la clase" />
        <Boton variante="secundario" onClick={() => setFecha(sumarDias(fecha, 1))} disabled={fecha >= hoy} aria-label="Día siguiente" title="Día siguiente">
          ›
        </Boton>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-[var(--doc-texto-2)]">
          {fechaLarga(fecha)}
          {curso ? ` · ${curso.escuela}` : ""}
        </p>
        {curso ? (
          <Link href={`/registro-docente/cursos/${curso.id}/clase`} className="text-sm font-semibold text-[var(--doc-primario)] hover:underline">
            Ver la clase de hoy
          </Link>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <label htmlFor="hora-docente">Llegué a las</label>
        <input
          id="hora-docente"
          type="time"
          value={planilla.horaDocente ?? ""}
          onChange={(e) => actualizar((p) => marcarHoraDocente(p, e.target.value || null, new Date()))}
          className="min-h-11 w-28 rounded-[var(--doc-radio-campo)] border border-[var(--doc-borde-campo)] bg-[var(--doc-superficie)] px-3 text-[var(--doc-texto)]"
        />
        {!planilla.horaDocente ? (
          <Boton variante="secundario" onClick={() => actualizar((p) => marcarHoraDocente(p, horaArgentina(), new Date()))}>
            Ahora
          </Boton>
        ) : null}
      </div>

      <label className="flex min-h-11 items-center gap-2 text-sm text-[var(--doc-texto)]">
        <input type="checkbox" className="size-5 accent-[var(--doc-primario)]" checked={planilla.sinClase} onChange={(e) => actualizar((p) => marcarSinClase(p, e.target.checked, p.motivo, new Date()))} />
        No hubo clase (paro, jornada, feriado, licencia)
      </label>
      {planilla.sinClase ? (
        <input
          value={planilla.motivo ?? ""}
          maxLength={120}
          onChange={(e) => actualizar((p) => marcarSinClase(p, true, e.target.value, new Date()))}
          placeholder="Motivo"
          className="min-h-11 w-full rounded-[var(--doc-radio-campo)] border border-[var(--doc-borde-campo)] bg-[var(--doc-superficie)] px-3 text-[var(--doc-texto)]"
        />
      ) : (
        <>
          <p className="text-sm text-[var(--doc-texto)]">
            <strong>{cuenta.PRESENTE + cuenta.sinMarcar}</strong> presentes · <strong>{cuenta.AUSENTE}</strong> ausentes · <strong>{cuenta.TARDE}</strong> tarde
            {cuenta.RETIRO ? ` · ${cuenta.RETIRO} se retiraron` : ""}
            {cuenta.JUSTIFICADA ? ` · ${cuenta.JUSTIFICADA} justificadas` : ""}
          </p>
          {estudiantes.length === 0 ? (
            <p className="rounded-[var(--doc-radio-tarjeta)] border border-[var(--doc-borde)] bg-[var(--doc-superficie)] p-4 text-sm text-[var(--doc-texto-2)]">Este curso todavía no tiene padrón.</p>
          ) : (
            <>
              <ContadorCargados cargados={estudiantes.length - cuenta.sinMarcar} total={estudiantes.length} />
              <ul className="overflow-hidden rounded-[var(--doc-radio-campo)] border border-[var(--doc-borde)]">
                {estudiantes.map((e, i) => {
                  const r = planilla.registros[e.id];
                  return (
                    <FilaAsistencia
                      key={e.id}
                      numero={i + 1}
                      nombre={e.nombre}
                      estado={r?.estado ?? "PRESENTE"}
                      horaLlegada={r?.horaLlegada ?? null}
                      alMarcar={(s) => actualizar((p) => marcar(p, ids, e.id, s, new Date(), s === "TARDE" ? horaArgentina() : null))}
                      alCambiarHora={(h) => actualizar((p) => cambiarHora(p, e.id, h, new Date()))}
                    />
                  );
                })}
              </ul>
            </>
          )}
          {estudiantes.length && Object.keys(planilla.registros).length === 0 ? (
            <Boton variante="primario" onClick={() => actualizar((p) => completarPresentes(p, ids, new Date()))} className="min-h-11 w-full">
              Guardar: vinieron todos
            </Boton>
          ) : null}
          <p className="text-xs text-[var(--doc-texto-2)]">P presente · A ausente · T tarde (anota la hora) · R se retiró · J justificada</p>
        </>
      )}
    </div>
  );
}
