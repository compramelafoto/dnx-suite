"use client";

import { useActionState, useEffect, useRef, useTransition } from "react";
import { textoDelHorario } from "@/lib/puntos/horario";
import type { PuntoRecepcion } from "@/lib/puntos/puntos";
import { guardarPuntoAction, vincularGrupoAction, type EstadoTelegramConfig, type EstadoVinculoGrupo } from "./actions";
import { Mensaje } from "./telegram-form";

const INICIAL: EstadoTelegramConfig = { error: null };
const INICIAL_VINCULO: EstadoVinculoGrupo = { error: null };

// Lunes a sábado primero, domingo al final; el valor es el número de día (0 = domingo).
const DIAS: { valor: number; nombre: string }[] = [
  { valor: 1, nombre: "Lunes" }, { valor: 2, nombre: "Martes" }, { valor: 3, nombre: "Miércoles" }, { valor: 4, nombre: "Jueves" },
  { valor: 5, nombre: "Viernes" }, { valor: 6, nombre: "Sábado" }, { valor: 0, nombre: "Domingo" },
];
const MEDIOS = ["VHS", "DVD", "CD"] as const;

type Equipo = { userId: number; nombre: string }[];
type Circuitos = { id: string; nombre: string }[];

/** Alta o edición de un punto: con `punto` edita, sin él da de alta uno nuevo. */
function PuntoForm({ punto, equipo, circuitos }: { punto?: PuntoRecepcion; equipo: Equipo; circuitos: Circuitos }) {
  const [estado, guardar, guardandoAccion] = useActionState(guardarPuntoAction, INICIAL);
  const [pendiente, empezar] = useTransition();
  const guardando = guardandoAccion || pendiente;
  const formRef = useRef<HTMLFormElement>(null);
  const p = punto?.id ?? "nuevo";
  // Con `onSubmit` (y no `action`) React no vacía los campos al terminar: si hay un error se conserva lo escrito.
  // Sólo después de dar de alta un punto nuevo se limpia el formulario.
  useEffect(() => {
    if (!punto && estado.ok) formRef.current?.reset();
  }, [estado, punto]);
  return (
    <form
      ref={formRef}
      onSubmit={(e) => {
        e.preventDefault();
        const datos = new FormData(e.currentTarget);
        empezar(() => guardar(datos));
      }}
      className="space-y-3"
    >
      {punto ? <input type="hidden" name="id" value={punto.id} /> : null}
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="fo-field-stack">
          <label className="fo-label" htmlFor={`pr-nombre-${p}`}>Nombre</label>
          <input id={`pr-nombre-${p}`} name="nombre" required maxLength={120} defaultValue={punto?.nombre ?? ""} className="fo-input" />
        </div>
        <div className="fo-field-stack">
          <label className="fo-label" htmlFor={`pr-dir-${p}`}>Dirección</label>
          <input id={`pr-dir-${p}`} name="direccion" required maxLength={200} defaultValue={punto?.direccion ?? ""} className="fo-input" />
        </div>
        <div className="fo-field-stack">
          <label className="fo-label" htmlFor={`pr-loc-${p}`}>Localidad</label>
          <input id={`pr-loc-${p}`} name="localidad" maxLength={120} defaultValue={punto?.localidad ?? ""} className="fo-input" />
        </div>
      </div>

      <fieldset className="space-y-1">
        <legend className="fo-label">Días de atención</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {DIAS.map((d) => (
            <label key={d.valor} className="flex items-center gap-1.5">
              <input type="checkbox" name="dias" value={d.valor} defaultChecked={punto ? punto.dias.includes(d.valor) : d.valor >= 1 && d.valor <= 6} />
              {d.nombre}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="fo-field-stack">
          <label className="fo-label" htmlFor={`pr-desde-${p}`}>Desde (hora)</label>
          <input id={`pr-desde-${p}`} name="horaDesde" type="number" inputMode="numeric" min={0} max={23} step={1} required defaultValue={punto?.horaDesde ?? 8} className="fo-input" />
        </div>
        <div className="fo-field-stack">
          <label className="fo-label" htmlFor={`pr-hasta-${p}`}>Hasta (hora)</label>
          <input id={`pr-hasta-${p}`} name="horaHasta" type="number" inputMode="numeric" min={1} max={24} step={1} required defaultValue={punto?.horaHasta ?? 19} className="fo-input" />
        </div>
      </div>

      <fieldset className="space-y-1">
        <legend className="fo-label">Sábado (opcional, si tiene otro horario)</legend>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <label htmlFor={`pr-sab-desde-${p}`}>Sábado de</label>
          <input id={`pr-sab-desde-${p}`} name="horaDesdeSabado" type="number" inputMode="numeric" min={0} max={23} step={1} defaultValue={punto?.horaDesdeSabado ?? ""} className="fo-input w-20" />
          <label htmlFor={`pr-sab-hasta-${p}`}>a</label>
          <input id={`pr-sab-hasta-${p}`} name="horaHastaSabado" type="number" inputMode="numeric" min={1} max={24} step={1} defaultValue={punto?.horaHastaSabado ?? ""} className="fo-input w-20" />
          <span className="text-xs text-[var(--fo-muted)]">h. Vacío: el sábado atiende como el resto de la semana.</span>
        </div>
      </fieldset>

      <fieldset className="space-y-1">
        <legend className="fo-label">Medios que recibe</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {MEDIOS.map((m) => (
            <label key={m} className="flex items-center gap-1.5">
              <input type="checkbox" name="medios" value={m} defaultChecked={punto ? punto.medios.includes(m) : true} />
              {m}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="fo-field-stack">
          <label className="fo-label" htmlFor={`pr-resp-${p}`}>Responsable</label>
          <select id={`pr-resp-${p}`} name="responsableUserId" defaultValue={punto?.responsableUserId?.toString() ?? ""} className="fo-input">
            <option value="">Sin responsable</option>
            {equipo.map((e) => <option key={e.userId} value={e.userId}>{e.nombre}</option>)}
          </select>
        </div>
        <div className="fo-field-stack">
          <label className="fo-label" htmlFor={`pr-flujo-${p}`}>Flujo</label>
          <select id={`pr-flujo-${p}`} name="circuitId" defaultValue={punto?.circuitId ?? ""} className="fo-input">
            <option value="">Sin flujo</option>
            {circuitos.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
          </select>
        </div>
      </div>

      <label className="flex items-center gap-2">
        <input type="checkbox" name="activo" value="1" defaultChecked={punto?.activo ?? true} />
        Activo (recibe trabajos y turnos)
      </label>

      <Mensaje estado={estado} />
      <button type="submit" disabled={guardando} className="fo-btn fo-btn-primary">
        {guardando ? "Guardando…" : punto ? "Guardar los cambios" : "Agregar el punto"}
      </button>
    </form>
  );
}

/** «Vincular grupo de Telegram»: genera el enlace que agrega el bot al grupo del punto. */
function VincularGrupo({ puntoId }: { puntoId: string }) {
  const [estado, vincular, vinculando] = useActionState(vincularGrupoAction, INICIAL_VINCULO);
  return (
    <div className="space-y-2">
      <form action={vincular}>
        <input type="hidden" name="puntoId" value={puntoId} />
        <button type="submit" disabled={vinculando} className="fo-btn fo-btn-secondary text-sm">
          {vinculando ? "Generando…" : "Vincular grupo de Telegram"}
        </button>
      </form>
      <Mensaje estado={estado} />
      {estado.enlace ? (
        <div className="space-y-1">
          <p>
            <a href={estado.enlace} target="_blank" rel="noreferrer" className="text-[var(--fo-accent)] hover:underline break-all">{estado.enlace}</a>
          </p>
          <p className="text-xs text-[var(--fo-muted)]">Abrilo en el celular, elegí el grupo con Eve y tocá Agregar. El código vence en 30 minutos.</p>
        </div>
      ) : null}
    </div>
  );
}

export function PuntosRecepcion({ puntos, equipo, circuitos, botConectado }: { puntos: PuntoRecepcion[]; equipo: Equipo; circuitos: Circuitos; botConectado: boolean }) {
  const nombreDe = (id: number | null) => equipo.find((e) => e.userId === id)?.nombre ?? "Sin responsable";
  const flujoDe = (id: string | null) => circuitos.find((c) => c.id === id)?.nombre ?? "Sin flujo";
  return (
    <div className="space-y-4">
      {puntos.length === 0 ? (
        <p className="text-[var(--fo-muted)]">Todavía no hay puntos de recepción. Agregá el primero abajo.</p>
      ) : (
        <ul className="divide-y divide-[var(--fo-border)]">
          {puntos.map((p) => (
            <li key={p.id} className="space-y-2 py-3">
              <div>
                <p className="font-medium text-[var(--fo-text)]">
                  {p.nombre}
                  {!p.activo ? <span className="ml-2 text-xs font-normal text-[var(--fo-muted)]">(inactivo)</span> : null}
                </p>
                <p className="text-xs text-[var(--fo-muted)]">{p.direccion}{p.localidad ? `, ${p.localidad}` : ""}</p>
                <p className="text-xs text-[var(--fo-muted)]">Horario: {textoDelHorario(p)} · Medios: {p.medios.join(", ")}</p>
                <p className="text-xs text-[var(--fo-muted)]">Responsable: {nombreDe(p.responsableUserId)} · Flujo: {flujoDe(p.circuitId)}</p>
                <p className={`text-xs ${p.telegramChatId ? "text-[var(--fo-success)]" : "text-[var(--fo-muted)]"}`}>
                  {p.telegramChatId ? `Grupo vinculado: ${p.telegramChatNombre ?? "sin nombre"}` : "Sin grupo"}
                </p>
              </div>
              {botConectado ? <VincularGrupo puntoId={p.id} /> : <p className="text-xs text-[var(--fo-muted)]">Para vincular un grupo, primero conectá el bot (paso 2).</p>}
              <details>
                <summary className="cursor-pointer text-[var(--fo-accent)]">Editar</summary>
                <div className="pt-3"><PuntoForm punto={p} equipo={equipo} circuitos={circuitos} /></div>
              </details>
            </li>
          ))}
        </ul>
      )}
      <details open={puntos.length === 0}>
        <summary className="cursor-pointer font-medium text-[var(--fo-accent)]">Agregar un punto</summary>
        <div className="pt-3"><PuntoForm equipo={equipo} circuitos={circuitos} /></div>
      </details>
    </div>
  );
}
