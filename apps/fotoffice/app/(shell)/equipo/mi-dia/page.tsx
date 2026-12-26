import { redirect } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { INFO_AGENTE } from "@/lib/agentes/catalogo";
import { leerResponsables } from "@/lib/agentes/responsables";
import { requireEquipo } from "@/lib/equipo/acceso";
import { fechaLegible, horaParaCampo, hoyArgentina, NOMBRES_DIAS } from "@/lib/equipo/fechas";
import { listarMiembros } from "@/lib/equipo/repositorio";
import { contextoDeMiDia } from "@/lib/mi-dia/acceso";
import { leerAjustesMiDia, listarTareasFijas, type TareaFija } from "@/lib/mi-dia/ajustes";
import {
  cambiarResponsableAction,
  cambiarRolAction,
  guardarAgentesEncendidoAction,
  guardarAjustesMiDiaAction,
  guardarTareaFijaAction,
} from "./actions";

export const dynamic = "force-dynamic";

type Persona = { userId: number; nombre: string };

const ROLES = [
  { rol: "POSTVENTA", etiqueta: "Postventa" },
  { rol: "ESTUDIO", etiqueta: "Estudio" },
] as const;

const conMayuscula = (s: string) => s[0].toUpperCase() + s.slice(1);

/** El valor del campo «Quién la hace» de una tarea fija: `POSTVENTA`, `ESTUDIO` o `PERSONA:<id>`. */
function quienDe(t: Pick<TareaFija, "rol" | "rolUserId">): string {
  if (t.rol === "PERSONA" && t.rolUserId !== null) return `PERSONA:${t.rolUserId}`;
  if (t.rol === "POSTVENTA" || t.rol === "ESTUDIO") return t.rol;
  return "";
}

function textoQuien(t: TareaFija, personas: Persona[]): string {
  if (t.rol === "POSTVENTA") return "Postventa";
  if (t.rol === "ESTUDIO") return "Estudio";
  if (t.rol === "PERSONA") return personas.find((p) => p.userId === t.rolUserId)?.nombre ?? "Una persona que ya no está";
  return "Sin elegir";
}

function OpcionesPersonas({ personas }: { personas: Persona[] }) {
  return personas.map((p) => (
    <option key={p.userId} value={p.userId}>
      {p.nombre}
    </option>
  ));
}

/** Los campos de una tarea fija, para el alta y para cada edición. */
function CamposTareaFija({ t, personas, prefijo }: { t: Omit<TareaFija, "id"> & { id?: string }; personas: Persona[]; prefijo: string }) {
  return (
    <>
      {t.id ? <input type="hidden" name="id" value={t.id} /> : null}
      <div className="fo-field-stack min-w-64 flex-1">
        <label className="fo-label" htmlFor={`${prefijo}-title`}>
          Qué hay que hacer
        </label>
        <input id={`${prefijo}-title`} name="title" required maxLength={200} defaultValue={t.title} className="fo-input" />
      </div>
      <div className="fo-field-stack">
        <label className="fo-label" htmlFor={`${prefijo}-dia`}>
          Día
        </label>
        <select id={`${prefijo}-dia`} name="diaSemana" defaultValue={t.diaSemana} className="fo-input">
          {NOMBRES_DIAS.map((d, i) => (
            <option key={d} value={i}>
              {conMayuscula(d)}
            </option>
          ))}
        </select>
      </div>
      <div className="fo-field-stack">
        <label className="fo-label" htmlFor={`${prefijo}-hora`}>
          Hora
        </label>
        <input id={`${prefijo}-hora`} name="hora" type="time" required defaultValue={horaParaCampo(t.horaMin)} className="fo-input w-32" />
      </div>
      <div className="fo-field-stack">
        <label className="fo-label" htmlFor={`${prefijo}-desde`}>
          Desde
        </label>
        <input id={`${prefijo}-desde`} name="desde" type="date" required defaultValue={t.desde} className="fo-input" />
      </div>
      <div className="fo-field-stack">
        <label className="fo-label" htmlFor={`${prefijo}-quien`}>
          Quién la hace
        </label>
        <select id={`${prefijo}-quien`} name="quien" required defaultValue={quienDe(t)} className="fo-input">
          <option value="" disabled>
            Elegí…
          </option>
          <option value="POSTVENTA">Postventa</option>
          <option value="ESTUDIO">Estudio</option>
          {personas.map((p) => (
            <option key={p.userId} value={`PERSONA:${p.userId}`}>
              {p.nombre}
            </option>
          ))}
        </select>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="activa" defaultChecked={t.activa} />
        Activa
      </label>
    </>
  );
}

/**
 * Equipo → «Mi día»: el interruptor, a quién va lo que no tiene a nadie, quién hace postventa y
 * estudio, el responsable de cada agente y las tareas fijas de cada semana. Sólo dueño o administrador.
 */
export default async function MiDiaEquipoPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const ctx = await requireEquipo();
  const miDia = await contextoDeMiDia();
  if (!miDia?.esAdmin || miDia.workspaceId !== ctx.workspaceId) redirect("/dashboard");
  const sp = await searchParams;
  const [ajustes, tareas, miembros, responsables] = await Promise.all([
    leerAjustesMiDia(ctx.workspaceId),
    listarTareasFijas(ctx.workspaceId),
    listarMiembros(ctx.workspaceId),
    leerResponsables(ctx.workspaceId),
  ]);
  const personas: Persona[] = miembros.map((m) => ({ userId: m.userId, nombre: m.nombre }));
  // Los agentes con responsable sólo valen con «Mi día» encendido (ver `agentesVigentes`).
  const miDiaEncendido = ajustes.encendido && ajustes.encendidoDesde !== null;

  return (
    <div className="max-w-4xl space-y-6">
      <PageHeader
        title="«Mi día»"
        description="Lo que cada persona del equipo tiene que hacer hoy. Acá se prende, se elige quién hace cada parte y se cargan las tareas de todas las semanas."
      />
      {sp.error ? (
        <p className="fo-card p-4 text-sm text-[var(--fo-danger)]" role="alert">
          {sp.error}
        </p>
      ) : null}
      {sp.ok ? <p className="fo-card p-4 text-sm text-[var(--fo-success)]">Guardado.</p> : null}

      <form action={guardarAjustesMiDiaAction} className="fo-card space-y-4 p-5">
        <label className="flex items-center gap-2 text-sm font-medium">
          <input type="checkbox" name="encendido" defaultChecked={ajustes.encendido} />
          «Mi día» encendido
        </label>
        <p className="text-sm text-[var(--fo-muted)]">
          {ajustes.encendidoDesde
            ? `Se prendió por primera vez el ${fechaLegible(ajustes.encendidoDesde)}. Apagarlo y volver a prenderlo no cambia esa fecha.`
            : "Todavía no se prendió nunca. Apagado, el inicio, los circuitos y Proyectos funcionan como siempre."}
        </p>
        <div className="fo-field-stack">
          <label className="fo-label" htmlFor="respaldoUserId">
            Si nadie tiene asignada una tarea, va a:
          </label>
          <select id="respaldoUserId" name="respaldoUserId" defaultValue={ajustes.respaldoUserId ?? ""} className="fo-input max-w-sm">
            <option value="">Nadie</option>
            <OpcionesPersonas personas={personas} />
          </select>
        </div>
        <button type="submit" className="fo-btn fo-btn-primary text-sm">
          Guardar
        </button>
      </form>

      <section className="fo-card space-y-4 p-5">
        <div>
          <h2 className="text-base font-semibold">Quién hace cada parte</h2>
          <p className="text-sm text-[var(--fo-muted)]">Al cambiar la persona, las tareas abiertas de esa parte pasan a la nueva. Las que ya están hechas no se tocan.</p>
        </div>
        {ROLES.map(({ rol, etiqueta }) => (
          <form key={rol} action={cambiarRolAction} className="flex flex-wrap items-end gap-3">
            <input type="hidden" name="rol" value={rol} />
            <div className="fo-field-stack">
              <label className="fo-label" htmlFor={`rol-${rol}`}>
                {etiqueta}:
              </label>
              <select id={`rol-${rol}`} name="userId" defaultValue={ajustes.roles[rol] ?? ""} className="fo-input min-w-56">
                <option value="">Nadie</option>
                <OpcionesPersonas personas={personas} />
              </select>
            </div>
            <button type="submit" className="fo-btn fo-btn-secondary text-sm">
              Cambiar
            </button>
          </form>
        ))}
      </section>

      <section className="fo-card space-y-4 p-5">
        <div>
          <h2 className="text-base font-semibold">Agentes</h2>
          <p className="text-sm text-[var(--fo-muted)]">Quién responde por lo que propone cada agente y cuánto tiempo tiene para aprobarlo.</p>
        </div>
        <form action={guardarAgentesEncendidoAction} className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-sm font-medium">
            <input type="checkbox" name="agentesEncendido" defaultChecked={ajustes.agentesEncendido} disabled={!miDiaEncendido} />
            Agentes con responsable
          </label>
          <button type="submit" className="fo-btn fo-btn-secondary text-sm" disabled={!miDiaEncendido}>
            Guardar
          </button>
          {miDiaEncendido ? null : (
            <p className="w-full text-sm text-[var(--fo-muted)]">Los agentes con responsable funcionan solo con Mi día encendido.</p>
          )}
        </form>
        {responsables.map((r) => (
          <form key={r.agente} action={cambiarResponsableAction} className="flex flex-wrap items-end gap-3">
            <input type="hidden" name="agente" value={r.agente} />
            <p className="min-w-64 text-sm font-medium">{INFO_AGENTE[r.agente].nombre}</p>
            <div className="fo-field-stack">
              <label className="fo-label" htmlFor={`agente-${r.agente}-persona`}>
                Responsable
              </label>
              <select id={`agente-${r.agente}-persona`} name="userId" defaultValue={r.userId ?? ""} className="fo-input min-w-56">
                <option value="">Daniel (como hoy)</option>
                <OpcionesPersonas personas={personas} />
              </select>
            </div>
            {r.agente === "SALUDOS" ? (
              <p className="text-sm text-[var(--fo-muted)]">Vence el mismo día del saludo</p>
            ) : (
              <div className="fo-field-stack">
                <label className="fo-label" htmlFor={`agente-${r.agente}-plazo`}>
                  Plazo para aprobar (horas)
                </label>
                <input
                  id={`agente-${r.agente}-plazo`}
                  name="plazoHoras"
                  type="number"
                  min={1}
                  max={168}
                  step={1}
                  defaultValue={r.plazoHoras ?? ""}
                  className="fo-input w-32"
                />
              </div>
            )}
            <button type="submit" className="fo-btn fo-btn-secondary text-sm">
              Cambiar
            </button>
          </form>
        ))}
      </section>

      <section className="space-y-3">
        <div>
          <h2 className="text-base font-semibold">Tareas fijas</h2>
          <p className="text-sm text-[var(--fo-muted)]">Se crean solas todas las semanas, el día y la hora que elijas (hora de Argentina).</p>
        </div>

        {tareas.length === 0 ? <p className="fo-card p-4 text-sm text-[var(--fo-muted)]">Todavía no hay tareas fijas.</p> : null}
        {tareas.map((t) => (
          <div key={t.id} className="fo-card space-y-3 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-medium">
                  {t.title}
                  {t.activa ? null : <span className="ml-2 text-sm text-[var(--fo-muted)]">(en pausa)</span>}
                </p>
                <p className="text-sm text-[var(--fo-muted)]">
                  Cada {NOMBRES_DIAS[t.diaSemana]} a las {horaParaCampo(t.horaMin)} · {textoQuien(t, personas)} · desde el {fechaLegible(t.desde)}
                </p>
              </div>
              <form action={guardarTareaFijaAction}>
                <input type="hidden" name="id" value={t.id} />
                <input type="hidden" name="title" value={t.title} />
                <input type="hidden" name="diaSemana" value={t.diaSemana} />
                <input type="hidden" name="hora" value={horaParaCampo(t.horaMin)} />
                <input type="hidden" name="desde" value={t.desde} />
                <input type="hidden" name="quien" value={quienDe(t)} />
                {t.activa ? null : <input type="hidden" name="activa" value="on" />}
                <button type="submit" className="fo-btn fo-btn-ghost text-sm">
                  {t.activa ? "Pausar" : "Reanudar"}
                </button>
              </form>
            </div>
            <details>
              <summary className="cursor-pointer text-sm">Editar</summary>
              <form action={guardarTareaFijaAction} className="mt-3 flex flex-wrap items-end gap-3">
                <CamposTareaFija t={t} personas={personas} prefijo={`tf-${t.id}`} />
                <button type="submit" className="fo-btn fo-btn-primary text-sm">
                  Guardar
                </button>
              </form>
            </details>
          </div>
        ))}

        <form action={guardarTareaFijaAction} className="fo-card space-y-3 p-4">
          <h3 className="text-sm font-semibold">Nueva tarea fija</h3>
          <div className="flex flex-wrap items-end gap-3">
            <CamposTareaFija
              t={{ title: "", diaSemana: 0, horaMin: 9 * 60, desde: hoyArgentina(), rol: null, rolUserId: null, activa: true }}
              personas={personas}
              prefijo="tf-nueva"
            />
            <button type="submit" className="fo-btn fo-btn-primary text-sm">
              Agregar
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
