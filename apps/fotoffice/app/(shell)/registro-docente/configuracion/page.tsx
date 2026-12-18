import Link from "next/link";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { Ayuda } from "@/components/docente/ayuda";
import { Tarjeta } from "@/components/docente/tarjeta";
import { requireRegistro } from "@/lib/registro-docente/contexto";
import { getModuleLevels } from "@/lib/permissions/module-access";
import { itemsInstitucion } from "@/lib/shell/items-institucion";
import { resolveWorkspaceRole } from "@/lib/workspace-role";
import { canManageWorkspaceSettings } from "@/lib/workspace-settings-access";

export const dynamic = "force-dynamic";

/**
 * Configuración del espacio solo docente.
 *
 * Ahí el menú no muestra la sección Institución (son pantallas de un negocio) sino un único
 * «Configuración» que trae acá: las mismas pantallas, en tarjetas, con las mismas condiciones
 * que el menú (`itemsInstitucion`). Configuración no se delega: sin ser dueña o admin del
 * espacio, se vuelve al registro.
 */
export default async function ConfiguracionDocentePage() {
  const { user, workspace } = await requireRegistro("VIEW");
  const rol = await resolveWorkspaceRole(user.id, workspace.id);
  if (!canManageWorkspaceSettings(rol)) redirect("/registro-docente");
  const levels = await getModuleLevels(user.id, workspace.id);
  const items = itemsInstitucion({ puedeConfigurar: true, levels });

  return (
    <div className="space-y-6">
      <PageHeader title="Configuración" />
      <Ayuda resumen="Los datos y ajustes de tu espacio.">
        Tu nombre y logo, quiénes trabajan con vos, las conexiones con otros servicios y los módulos encendidos. Elegí una tarjeta para
        abrir ese ajuste.
      </Ayuda>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {items.map(({ href, label, description, icon: Icono }) => (
          <li key={href}>
            <Link
              href={href}
              className="group block h-full rounded-[var(--doc-radio-tarjeta)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--doc-primario)]"
            >
              <Tarjeta className="flex h-full items-start gap-3 transition-colors duration-200 group-hover:border-[var(--doc-primario)] motion-reduce:transition-none">
                <span
                  aria-hidden
                  className="inline-flex size-10 shrink-0 items-center justify-center rounded-[var(--doc-radio-campo)] bg-[var(--doc-primario-suave)] text-[var(--doc-primario)]"
                >
                  <Icono className="size-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[14.5px] font-bold text-[var(--doc-texto)]">{label}</span>
                  <span className="mt-0.5 block text-[12.5px] text-[var(--doc-texto-2)]">{description}</span>
                </span>
              </Tarjeta>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
