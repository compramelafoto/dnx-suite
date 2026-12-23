import Link from "next/link";
import { BookOpen, CalendarCheck, PlayCircle } from "lucide-react";
import { FotofficeLogo } from "@/components/fotoffice-logo";
import { NavToggle } from "./nav-toggle";
import { ShellNav } from "./shell-nav";
import { RoleSelector } from "./role-selector";
import type { RoleSelector as RoleSelectorData } from "@/lib/portal/profiles";
import type { PersonVocabulary } from "@/lib/vocabulario/personas";
import type { ModuleLevels } from "@/lib/permissions/levels";

export function ShellSidebar({
  workspaceName,
  levels,
  actions,
  features = [],
  canManageWorkspaceSettings,
  organizationType,
  platformAdmin,
  vocabulary,
  roleSelector = null,
  openGroups = [],
  bandejaNoLeidos = 0,
  bandejaDerivados = 0,
  bandejaDisponibles = 0,
  logoPropio = null,
  logoNegativo = null,
  soloDocente = false,
  miDia = false,
}: {
  /**
   * Nombre de la organización activa. Antes acá decía "Venta de cursos", fijo en el código:
   * una asociación con el módulo de cursos apagado leía debajo de su logo el nombre de un
   * módulo que no tiene.
   */
  workspaceName: string | null;
  /** Nivel en cada módulo, de `getModuleLevels`. Un módulo apagado viene en NONE. */
  levels: ModuleLevels;
  /** Acciones sensibles vigentes que el menú necesita (`cash.configure`, `coverages.coordinate`). */
  actions: readonly string[];
  /** Funciones que usa el workspace y deciden alguna pantalla (`box-mensual`). */
  features?: readonly string[];
  /** Sólo para la sección Institución: Configuración no se delega. */
  canManageWorkspaceSettings: boolean;
  /** Tipo de organización (etapa 0.1): ordena las secciones del menú por familia. */
  organizationType: string | null;
  platformAdmin: boolean;
  vocabulary: PersonVocabulary;
  /** Socio y equipo en esta institución: el selector de rol (Comisión/Administración activo). */
  roleSelector?: RoleSelectorData | null;
  /** Grupos del menú que la persona dejó desplegados (cookie `fo_nav_grupos`). */
  openGroups?: readonly string[];
  /** Mensajes sin leer de la Bandeja de WhatsApp (0 si no hay o no corresponde). */
  bandejaNoLeidos?: number;
  /** Chats derivados a quien mira y todavía no abiertos. */
  bandejaDerivados?: number;
  /** Consultas de eventos libres en Disponibles. */
  bandejaDisponibles?: number;
  /** Con colores propios del panel, el logo del negocio va en lugar del de FOTOFFICE. */
  logoPropio?: string | null;
  /**
   * El logo en negativo, el que la institución subió para fondo oscuro. Tiene prioridad sobre
   * `logoPropio` acá y sólo acá: esta barra es lo único oscuro del panel.
   */
  logoNegativo?: string | null;
  /** Espacio que sólo usa el Registro docente: el menú reduce Institución a «Configuración». */
  soloDocente?: boolean;
  /** «Mi día» encendido en el espacio: el enlace a la pantalla de cada persona, al pie junto a «Instructivos». */
  miDia?: boolean;
}) {
  return (
    <aside className="min-h-full md:min-h-screen border-b md:border-b-0 md:border-r border-[var(--fo-border)] bg-[var(--fo-bg-elevated)] p-4 md:p-5">
      <div className="mb-8 flex items-start justify-between gap-2">
        <Link
          href="/workspace"
          className="block min-w-0 rounded-[var(--fo-radius-sm)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fo-accent)]"
        >
          <span className="sr-only">Fotoffice — ir al inicio</span>
          <div className="px-0 py-1 md:py-2">
            {logoNegativo ? (
              // Al doble de alto y sin recorte redondo: el logo en negativo ya viene recortado al
              // trazo y con fondo transparente, así que no hay placa que redondear ni aire que
              // compensar — se lo deja respirar a lo ancho de la barra.
              // eslint-disable-next-line @next/next/no-img-element
              <img src={logoNegativo} alt="" className="h-[5.5rem] w-full object-contain object-left" />
            ) : logoPropio ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={logoPropio} alt="" className="h-11 w-11 rounded-full object-contain" />
            ) : (
              <FotofficeLogo variant="sidebar" />
            )}
          </div>
          {workspaceName ? (
            <span className="block truncate text-xs text-[var(--fo-muted)] mt-2.5">
              {workspaceName}
            </span>
          ) : null}
        </Link>
        <NavToggle variant="sidebar" />
      </div>
      {/* En el teléfono esto está dentro del cajón del menú, que ya contiene esta barra. */}
      <RoleSelector selector={roleSelector} className="mb-6" />
      <ShellNav
        levels={levels}
        actions={actions}
        features={features}
        canManageWorkspaceSettings={canManageWorkspaceSettings}
        organizationType={organizationType}
        platformAdmin={platformAdmin}
        vocabulary={vocabulary}
        openGroups={openGroups}
        bandejaNoLeidos={bandejaNoLeidos}
        bandejaDerivados={bandejaDerivados}
        bandejaDisponibles={bandejaDisponibles}
        soloDocente={soloDocente}
      />
      {/* Al pie, a mano para todo el equipo: «Mi día» (si está encendido), las guías paso a paso de cada pantalla y los cursos en video. */}
      <div className="mt-8 border-t border-[var(--fo-border)] pt-4">
        {miDia ? (
          <Link
            href="/mi-dia"
            className="flex items-center gap-2 rounded-[var(--fo-radius-sm)] px-2 py-2 text-sm text-[var(--fo-muted)] hover:bg-[var(--fo-bg)] hover:text-[var(--fo-text)]"
          >
            <CalendarCheck className="h-4 w-4" aria-hidden />
            Mi día
          </Link>
        ) : null}
        <Link
          href="/instructivos"
          className="flex items-center gap-2 rounded-[var(--fo-radius-sm)] px-2 py-2 text-sm text-[var(--fo-muted)] hover:bg-[var(--fo-bg)] hover:text-[var(--fo-text)]"
        >
          <BookOpen className="h-4 w-4" aria-hidden />
          Instructivos
        </Link>
        <Link
          href="/tutoriales"
          target="_blank"
          className="flex items-center gap-2 rounded-[var(--fo-radius-sm)] px-2 py-2 text-sm text-[var(--fo-muted)] hover:bg-[var(--fo-bg)] hover:text-[var(--fo-text)]"
        >
          <PlayCircle className="h-4 w-4" aria-hidden />
          Tutoriales en video
        </Link>
      </div>
    </aside>
  );
}
