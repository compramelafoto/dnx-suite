import type { ReactNode } from "react";
import { PageHeader } from "@/components/page-header";
import { requireActiveWorkspaceRole } from "@/lib/access/active-context";
import { puede } from "@/lib/access/policy";
import { leerAjustes } from "@/lib/conector/ajustes";
import { conectorEncendido, emisor } from "@/lib/conector/config";
import { fechaYHora } from "@/lib/conector/herramientas/comun";
import { cambiarEstudioAction, cambiarPersonaAction, desconectarAction } from "./actions";

export const dynamic = "force-dynamic";

function Seccion({ id, titulo, children }: { id: string; titulo: string; children: ReactNode }) {
  return (
    <section className="fo-card space-y-3 p-5 text-sm" aria-labelledby={id}>
      <h2 id={id} className="text-base font-semibold">{titulo}</h2>
      {children}
    </section>
  );
}

const Vacio = ({ children }: { children: ReactNode }) => <p className="text-[var(--fo-muted)]">{children}</p>;

/** Configuración → Claude: quién puede manejar el estudio desde Claude y qué hizo cada uno. Permiso: `configurar`. */
export default async function ConfiguracionClaudePage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { workspace, role } = await requireActiveWorkspaceRole();
  if (!puede(role, "configurar")) {
    return (
      <div className="max-w-xl space-y-6">
        <PageHeader title="Claude" />
        <p className="text-sm text-[var(--fo-muted)]">Sólo el dueño o un administrador pueden configurar Claude.</p>
      </div>
    );
  }
  if (!conectorEncendido()) {
    return (
      <div className="max-w-xl space-y-6">
        <PageHeader title="Claude" />
        <p className="text-sm text-[var(--fo-muted)]">La conexión con Claude todavía no está disponible.</p>
      </div>
    );
  }
  const [{ error }, a] = await Promise.all([searchParams, leerAjustes(workspace.id)]);

  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader title="Claude" description="Tu equipo puede usar FOTOFFICE hablando con Claude: consultar, crear y cambiar lo mismo que ya puede desde las pantallas." />
      {error ? <p role="alert" className="fo-card p-4 text-sm text-[var(--fo-danger)]">{error}</p> : null}

      <Seccion id="claude-estudio" titulo="En este estudio">
        <p className="text-[var(--fo-muted)]">
          {a.encendido
            ? "Está encendido. El dueño y los administradores ya pueden conectarse; al resto lo habilitás abajo."
            : "Está apagado: nadie del estudio puede usarlo."}
        </p>
        <form action={cambiarEstudioAction}>
          <input type="hidden" name="encendido" value={a.encendido ? "0" : "1"} />
          <button type="submit" className={`fo-btn ${a.encendido ? "fo-btn-secondary" : "fo-btn-primary"}`}>{a.encendido ? "Apagar" : "Encender"}</button>
        </form>
      </Seccion>

      <Seccion id="claude-personas" titulo="Quiénes pueden usarlo">
        <p className="text-[var(--fo-muted)]">Cada persona ve y hace en Claude lo mismo que le permite su perfil en FOTOFFICE.</p>
        <ul className="divide-y divide-[var(--fo-border)]">
          {a.personas.map((p) => (
            <li key={p.userId} className="flex flex-wrap items-center justify-between gap-3 py-2">
              <span>
                {p.nombre}
                <span className="block text-xs text-[var(--fo-muted)]">{p.administra ? "Administra el estudio: siempre puede" : p.habilitada ? "Puede usarlo" : "No puede usarlo"}</span>
              </span>
              {p.administra ? null : (
                <form action={cambiarPersonaAction}>
                  <input type="hidden" name="userId" value={p.userId} />
                  <input type="hidden" name="habilitada" value={p.habilitada ? "0" : "1"} />
                  <button type="submit" className="fo-btn fo-btn-secondary" aria-label={`${p.habilitada ? "Quitar permiso a" : "Habilitar a"} ${p.nombre}`}>
                    {p.habilitada ? "Quitar permiso" : "Habilitar"}
                  </button>
                </form>
              )}
            </li>
          ))}
        </ul>
      </Seccion>

      <Seccion id="claude-conectar" titulo="Cómo se conecta cada persona">
        <ol className="list-decimal space-y-1 pl-5">
          <li>En Claude, abrí Configuración → Conectores y elegí «Agregar conector personalizado».</li>
          <li>
            Ponele de nombre FOTOFFICE y pegá esta dirección: <code className="break-all">{emisor()}</code>
          </li>
          <li>Tocá «Conectar», entrá con tu cuenta de FOTOFFICE y tocá «Permitir».</li>
        </ol>
      </Seccion>

      <Seccion id="claude-conexiones" titulo="Conexiones activas">
        {a.conexiones.length === 0 ? <Vacio>Todavía no se conectó nadie.</Vacio> : (
          <ul className="divide-y divide-[var(--fo-border)]">
            {a.conexiones.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
                <span>
                  {c.nombre}
                  <span className="block text-xs text-[var(--fo-muted)]">
                    Desde el {fechaYHora(c.desde)}{c.ultimoUso ? ` · último uso ${fechaYHora(c.ultimoUso)}` : ""}
                  </span>
                </span>
                <form action={desconectarAction}>
                  <input type="hidden" name="conexionId" value={c.id} />
                  <button type="submit" className="fo-btn fo-btn-secondary" aria-label={`Desconectar a ${c.nombre}`}>Desconectar</button>
                </form>
              </li>
            ))}
          </ul>
        )}
      </Seccion>

      <Seccion id="claude-registro" titulo="Últimos cambios hechos desde Claude">
        {a.registro.length === 0 ? <Vacio>Todavía no hay cambios.</Vacio> : (
          <ul className="divide-y divide-[var(--fo-border)]">
            {a.registro.map((r) => (
              <li key={r.id} className="py-2">
                {r.detalle}
                <span className="block text-xs text-[var(--fo-muted)]">{r.nombre} · {fechaYHora(r.cuando)}</span>
              </li>
            ))}
          </ul>
        )}
      </Seccion>
    </div>
  );
}
