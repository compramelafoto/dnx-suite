import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@repo/db";
import { requireActiveWorkspace, isCoursesSalesEnabledForWorkspace } from "@/lib/workspace";
import { isMissingCoursesSalesSchemaError } from "@/lib/courses-sales/prisma-errors";
import { MisTareas } from "@/components/circuitos/mis-tareas";
import { misTareasDelInicio } from "@/lib/circuitos/inicio";
import { MisEntregas } from "@/components/proyectos/mis-entregas";
import { MeTocaAhora } from "@/components/proyectos/me-toca";
import { meTocaDelInicio } from "@/lib/proyectos/me-toca";
import { misEntregasDelInicio } from "@/lib/proyectos/entregas";
import { invitacionesPendientesWhere } from "@/lib/course-marketplace/access";
import { puedePedirReventa } from "@/lib/course-marketplace/mercado";
import { AvisosListaLab } from "@/components/ventas/avisos-lista-lab";
import { avisosPendientes } from "@/lib/labs-compartidos/avisos";
import { getModuleLevel, hasModuleAction } from "@/lib/permissions/module-access";
import { hasLevel } from "@/lib/permissions/levels";
import { SALES_CATALOG_ACTION } from "@/lib/permissions/actions";
import { SALES_MODULE_KEY } from "@/lib/sales/constants";
import { moduleOffNotice } from "@/lib/dashboard/module-off-notice";
import { esDuenoOAdministrador, miDiaEncendido } from "@/lib/mi-dia/acceso";
import { inicioVaAMiDia } from "@/lib/mi-dia/encendido";
import { resolveWorkspaceRole } from "@/lib/workspace-role";

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ courses?: string; module?: string; evaluaciones?: string; forbidden?: string }>;
}) {
  const { user, workspace } = await requireActiveWorkspace();
  const sp = await searchParams;
  // Una guarda rebotó porque el módulo está apagado (cursos, socios, captación, evaluaciones).
  const avisoModuloApagado = moduleOffNotice(sp);
  const forbiddenAdmin = sp.forbidden === "admin";

  // «Mi día» encendido: el equipo (STAFF) empieza ahí; dueño y administradores ven un enlace.
  // Si una guarda rebotó con un aviso, se queda acá para mostrarlo.
  const miDia = workspace !== null && (await miDiaEncendido(workspace.id));
  const rolEnEspacio = miDia && workspace !== null ? await resolveWorkspaceRole(user.id, workspace.id) : null;
  if (inicioVaAMiDia({ encendido: miDia, rol: rolEnEspacio, hayAviso: Boolean(avisoModuloApagado) || forbiddenAdmin })) redirect("/mi-dia");
  const verMiDia = miDia && esDuenoOAdministrador(rolEnEspacio);

  const memberships = await prisma.membership.count({ where: { userId: user.id } });
  const coursesOn =
    workspace !== null ? await isCoursesSalesEnabledForWorkspace(workspace.id) : false;

  // Sólo con `operar` y Captación encendida; vacío o con error, no se muestra (nunca rompe el inicio).
  const tareas = workspace !== null ? await misTareasDelInicio(user, workspace.id, new Date()) : null;

  // Los proyectos propios con fecha final en los próximos 7 días o vencidos (sólo con "Ver" en Proyectos).
  const entregas = workspace !== null ? await misEntregasDelInicio(user, workspace.id, new Date()) : null;

  // Los trabajos que hoy están a mi cargo en su etapa (responsable del recorrido = yo).
  const meToca = workspace !== null ? await meTocaDelInicio(user, workspace.id, new Date()) : null;

  let branding: { publicSlug: string; commercialName: string } | null = null;
  if (workspace !== null) {
    try {
      branding = await prisma.fotofficeWorkspaceBranding.findUnique({
        where: { workspaceId: workspace.id },
        select: { publicSlug: true, commercialName: true },
      });
    } catch (e) {
      if (!isMissingCoursesSalesSchemaError(e)) throw e;
    }
  }

  // Si la tabla todavía no existe en la base, el aviso no debe tumbar el tablero.
  let invitacionesPendientes = 0;
  if (workspace !== null) {
    try {
      invitacionesPendientes = await prisma.courseBeneficiary.count({
        where: invitacionesPendientesWhere(workspace.id, user.email),
      });
    } catch {
      console.error("[dashboard] no se pudieron contar las invitaciones de cursos compartidos");
    }
  }

  let pedidosDeReventa = 0;
  if (workspace !== null) {
    try {
      // Sólo quien puede responder (cursos MANAGE + dueño o admin) ve el aviso.
      if (await puedePedirReventa(user.id, workspace.id)) {
        pedidosDeReventa = await prisma.courseResaleAgreement.count({
          where: { status: "PENDIENTE", course: { workspaceId: workspace.id } },
        });
      }
    } catch {
      console.error("[dashboard] no se pudieron contar los pedidos de reventa");
    }
  }

  // Los avisos de listas de laboratorios los ve y resuelve quien puede tocar el catálogo (`sales.catalog`).
  let avisosLab: Awaited<ReturnType<typeof avisosPendientes>> = [];
  if (workspace !== null) {
    try {
      const [nivel, puedeCatalogo] = await Promise.all([
        getModuleLevel(user.id, workspace.id, SALES_MODULE_KEY),
        hasModuleAction(user.id, workspace.id, SALES_MODULE_KEY, SALES_CATALOG_ACTION),
      ]);
      if (puedeCatalogo && hasLevel(nivel, "MANAGE")) avisosLab = await avisosPendientes(workspace.id);
    } catch {
      console.error("[dashboard] no se pudieron leer los avisos de listas de laboratorios");
    }
  }

  return (
    <div className="space-y-10">
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight text-[var(--fo-text)]">
          Hola{user.name ? `, ${user.name.split(" ")[0]}` : ""}
        </h1>
        <p className="text-sm text-[var(--fo-muted)] max-w-2xl leading-relaxed">
          Panel de Fotoffice. Gestioná la venta de cursos de tu workspace cuando el módulo esté
          activo.
        </p>
      </header>

      {verMiDia ? (
        <p className="text-sm">
          <Link href="/mi-dia" className="fo-btn fo-btn-secondary">
            Ver mi día
          </Link>
        </p>
      ) : null}

      <AvisosListaLab avisos={avisosLab} />

      {invitacionesPendientes > 0 ? (
        <div className="fo-card" role="status">
          <p className="text-sm font-medium text-[var(--fo-text)]">
            Te sumaron como beneficiario de {invitacionesPendientes} {invitacionesPendientes === 1 ? "curso" : "cursos"}
          </p>
          <p className="mt-2 text-sm">
            <Link href="/dashboard/cursos-compartidos" className="text-[var(--fo-accent)] underline">
              Ver invitaciones
            </Link>
          </p>
        </div>
      ) : null}

      {pedidosDeReventa > 0 ? (
        <div className="fo-card" role="status">
          <p className="text-sm font-medium text-[var(--fo-text)]">
            {pedidosDeReventa === 1 ? "Una institución quiere vender uno de tus cursos" : `${pedidosDeReventa} pedidos para vender tus cursos`}
          </p>
          <p className="mt-2 text-sm">
            <Link href="/dashboard/mercado-de-cursos/acuerdos" className="text-[var(--fo-accent)] underline">
              Ver los pedidos
            </Link>
          </p>
        </div>
      ) : null}

      {forbiddenAdmin ? (
        <div className="fo-card fo-alert-error" role="alert">
          <p className="text-sm text-[var(--fo-text)] font-medium">Acceso denegado</p>
          <p className="text-sm text-[var(--fo-muted)] mt-2 leading-relaxed">
            No tenés permisos para el panel de administración general. Si creés que es un error,
            contactá a un SUPER_ADMIN.
          </p>
        </div>
      ) : null}

      {avisoModuloApagado ? (
        <div
          className="fo-card fo-alert-warning"
          role="status"
        >
          <p className="text-sm text-[var(--fo-text)] font-medium">Módulo desactivado</p>
          <p className="text-sm text-[var(--fo-muted)] mt-2 leading-relaxed">{avisoModuloApagado}</p>
        </div>
      ) : null}

      {meToca ? <MeTocaAhora trabajos={meToca} /> : null}
      {tareas ? <MisTareas grupos={tareas} /> : null}
      {entregas ? <MisEntregas entregas={entregas} /> : null}

      {memberships === 0 ? (
        <div className="fo-card">
          <p className="text-sm text-[var(--fo-muted)] leading-relaxed">
            Tu usuario no tiene workspaces asignados. Pedí a un administrador que te invite a un
            workspace.
          </p>
        </div>
      ) : null}

      <div className="grid gap-6 md:grid-cols-2">
        <div className="fo-card space-y-3">
          <h2 className="text-base font-semibold text-[var(--fo-text)]">Workspace</h2>
          <p className="text-sm text-[var(--fo-muted)]">
            {workspace ? (
              <>
                <span className="text-[var(--fo-text)] font-medium">{workspace.name}</span>
                {branding ? (
                  <>
                    <br />
                    Nombre comercial: {branding.commercialName}
                    <br />
                    Slug público:{" "}
                    <code className="text-xs bg-[var(--fo-code-bg)] px-1.5 py-0.5 rounded border border-[var(--fo-border)]">
                      {branding.publicSlug}
                    </code>
                  </>
                ) : coursesOn ? (
                  <>
                    <br />
                    Configurá branding y slug público en{" "}
                    <Link href="/courses/settings" className="text-[var(--fo-accent)] underline">
                      Configuración del módulo
                    </Link>
                    .
                  </>
                ) : (
                  <>
                    <br />
                    Cuando el módulo esté activo podrás configurar marca y slug público para las
                    landings.
                  </>
                )}
              </>
            ) : (
              "No hay workspace activo."
            )}
          </p>
        </div>

        <div className="fo-card space-y-3">
          <h2 className="text-base font-semibold text-[var(--fo-text)]">Venta de cursos</h2>
          {coursesOn ? (
            <p className="text-sm text-[var(--fo-muted)] leading-relaxed">
              El módulo está activo. Podés gestionar{" "}
              <Link href="/dashboard/courses" className="text-[var(--fo-accent)] underline">
                cursos
              </Link>
              ,{" "}
              <Link href="/courses/teachers" className="text-[var(--fo-accent)] underline">
                docentes
              </Link>{" "}
              e{" "}
              <Link href="/courses/leads" className="text-[var(--fo-accent)] underline">
                inscripciones
              </Link>
              .
            </p>
          ) : (
            <p className="text-sm text-[var(--fo-muted)] leading-relaxed">
              El módulo no está habilitado para este workspace. Los ítems de menú del módulo no se
              muestran hasta que un administrador de plataforma lo active.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
