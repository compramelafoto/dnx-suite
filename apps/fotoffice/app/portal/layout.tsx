import type { ReactNode } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { prisma } from "@repo/db";
import { requireAuth } from "@/lib/auth";
import { resolvePortalViewer } from "@/lib/portal/viewer";
import { esPantallaDeEnlaceDeCorreo, PORTAL_PATHNAME_HEADER } from "@/lib/portal/enlace-de-correo";
import { resolveFotofficeUserKind } from "@/lib/portal/user-kind";
import { getEnabledModuleKeysForWorkspace } from "@/lib/modules/gating";
import { resolveEstudianteDocentePortalMenu, resolvePortalMenu, resolveStudentPortalMenu } from "@/lib/portal/menu";
import { destinoDelEstudianteDocente, ESPERA_ESTUDIANTE_HOME } from "@/lib/portal/destination";
import { getDuesSettings } from "@/lib/membership/settings";
import { loadPersonVocabulary } from "@/lib/vocabulario/load";
import { rutaAsociarse } from "@/lib/course-classroom/asociarse";
import { PortalShell } from "@/components/portal/portal-shell";
import { EstiloDelPanel } from "@/components/shell/estilo-del-panel";
import { accountMenu, listUserProfiles, roleSelector } from "@/lib/portal/profiles";
import { loadActivePlacement } from "@/lib/sponsors/placements";
import { SponsorLogoMarquee } from "@/components/sponsors/logo-marquee";
import { PortalSponsorWelcome } from "@/components/sponsors/portal-welcome";

/**
 * El marco de todo el portal.
 *
 * Está acá y no en cada pantalla por lo que pasaba antes: el encabezado con la identidad del
 * socio y la navegación existían solo en la portada. Quien entraba a sus cuotas o a su carnet
 * se quedaba sin saber quién es ni cómo volver, y cada pantalla nueva tenía que acordarse de
 * montarlo. En un layout no se puede olvidar.
 *
 * La comprobación de acceso también vive acá, por el mismo motivo: es una sola, corre en el
 * servidor y cubre todo lo que cuelgue de `/portal`, incluida cualquier pantalla futura.
 */
export default async function PortalLayout({ children }: { children: ReactNode }) {
  const user = await requireAuth();
  const viewer = await resolvePortalViewer(user.id);

  if (!viewer) {
    /*
      Las dos pantallas que llegan por un enlace de correo se dibujan igual, en un marco mínimo.

      Es el otro lado del defecto del enlace de coberturas. Quien lo abre tiene en la mano una
      dirección que le mandaron, y puede no ser socio de nadie: el coordinador que administra la
      institución, alguien con la ficha de baja, alguien a quien se lo reenviaron. A esa persona
      el redirect de abajo la dejaba en el panel —o en el login— sin una palabra, y ni siquiera
      llegaba a la pantalla que le podía explicar qué pasó. Ahora llega: la pantalla resuelve la
      institución desde el enlace y le dice el motivo (ver `lib/coverages/acceso-por-enlace.ts`).

      Marco mínimo y no el del portal, a propósito: el encabezado del portal lleva la identidad de
      una institución y el menú del socio, y acá justamente no sabemos si esta persona es de
      ninguna. La autorización no se afloja ni un poco — cada una de esas dos pantallas la
      resuelve por su cuenta contra la base, y sin acceso no muestra ni un dato de la cobertura.
    */
    const pathname = (await headers()).get(PORTAL_PATHNAME_HEADER);
    if (esPantallaDeEnlaceDeCorreo(pathname)) {
      return <div className="mx-auto w-full max-w-3xl px-4 py-8">{children}</div>;
    }

    // Ni socio ni alumno: no tiene nada que hacer acá. Si administra una institución se lo
    // devuelve a su panel; si no, al inicio de sesión.
    const kind = await resolveFotofficeUserKind(user.id);
    // Estudiante del registro docente sin espacio que mostrar: a la espera, no al `/login`
    // (que lo devolvería acá y armaría un bucle).
    if (destinoDelEstudianteDocente(kind)) redirect(ESPERA_ESTUDIANTE_HOME);
    redirect(kind === "TEAM" ? "/workspace" : "/login");
  }

  // El estudiante de secundaria (registro docente) lleva los colores y el nombre del espacio de
  // su docente y un menú de un solo ítem: sin selector de rol, sin sponsors, sin nada de socios.
  if (viewer.kind === "ESTUDIANTE_DOCENTE") {
    const [branding, vocabulary] = await Promise.all([
      prisma.fotofficeWorkspaceBranding.findUnique({
        where: { workspaceId: viewer.workspace.id },
        select: { commercialName: true, logoUrl: true, panelColor: true },
      }),
      loadPersonVocabulary(viewer.workspace.id),
    ]);
    return (
      <>
        <EstiloDelPanel panelColor={branding?.panelColor} />
        <PortalShell
          items={resolveEstudianteDocentePortalMenu()}
          vocabulary={vocabulary}
          institution={{
            name: branding?.commercialName?.trim() || viewer.workspace.name,
            logoUrl: branding?.logoUrl ?? null,
          }}
          member={{ fullName: viewer.fullName, memberNumber: null, category: null, photoUrl: null }}
        >
          {children}
        </PortalShell>
      </>
    );
  }

  // El alumno no lleva selector de rol: sin ficha de socio activa, `roleSelector` no tiene
  // nada entre qué alternar (exige socio Y equipo en la misma institución).
  if (viewer.kind === "STUDENT") {
    const [branding, vocabulary] = await Promise.all([
      prisma.fotofficeWorkspaceBranding.findUnique({
        where: { workspaceId: viewer.workspace.id },
        // `panelColor`: los colores propios del negocio. El portal se ve igual que el panel.
        select: { commercialName: true, logoUrl: true, panelColor: true },
      }),
      loadPersonVocabulary(viewer.workspace.id),
    ]);
    return (
      <>
        <EstiloDelPanel panelColor={branding?.panelColor} />
        <PortalShell
          items={resolveStudentPortalMenu({ asociarseHref: await rutaAsociarse(viewer.workspace.id, viewer.userId) })}
          vocabulary={vocabulary}
          institution={{
            name: branding?.commercialName?.trim() || viewer.workspace.name,
            logoUrl: branding?.logoUrl ?? null,
          }}
          member={{ fullName: viewer.fullName, memberNumber: null, category: null, photoUrl: null }}
        >
          {children}
        </PortalShell>
      </>
    );
  }

  const context = viewer.context;

  const [branding, foto, enabledModuleKeys, duesSettings, vocabulary, perfiles, pieDeSponsors, bienvenida] = await Promise.all([
    prisma.fotofficeWorkspaceBranding.findUnique({
      where: { workspaceId: context.workspace.id },
      // `panelColor`: los colores propios del negocio. El portal se ve igual que el panel.
      select: { commercialName: true, logoUrl: true, panelColor: true },
    }),
    prisma.member.findUnique({
      where: { id: context.member.id },
      select: { avatarUrl: true, profilePhotoUrl: true },
    }),
    getEnabledModuleKeysForWorkspace(context.workspace.id),
    getDuesSettings(context.workspace.id),
    loadPersonVocabulary(context.workspace.id),
    listUserProfiles(user.id),
    // Los dos espacios de sponsors que van en todo el portal. Vacíos si el módulo está apagado.
    loadActivePlacement(context.workspace.id, "FOTOFFICE_PORTAL_MARQUEE"),
    loadActivePlacement(context.workspace.id, "FOTOFFICE_PORTAL_WELCOME"),
  ]);
  // Si el socio también es equipo de ESTA institución, el selector de rol lo lleva al panel.
  const selector = roleSelector(perfiles, { kind: "MEMBER", workspaceId: context.workspace.id }, vocabulary);

  return (
    <>
      <EstiloDelPanel panelColor={branding?.panelColor} />
      <PortalShell
        items={resolvePortalMenu(enabledModuleKeys, {
          recommendationsEnabled: duesSettings.recommendationEnabled,
        })}
        vocabulary={vocabulary}
        roleSelector={selector}
        account={{ userEmail: user.email, menu: accountMenu(perfiles, context.workspace.id) }}
        notifications
        guidedTour
        institution={{
          name: branding?.commercialName?.trim() || context.workspace.name,
          logoUrl: branding?.logoUrl ?? null,
        }}
        member={{
          fullName: `${context.member.firstName} ${context.member.lastName}`.trim(),
          memberNumber: context.member.memberNumber,
          category: context.member.categoryName ?? null,
          // Vacío significa "usar la del carnet": nadie tiene que elegir una foto para tener una.
          photoUrl: foto?.profilePhotoUrl ?? foto?.avatarUrl ?? null,
        }}
      >
        {children}
        <SponsorLogoMarquee sponsors={pieDeSponsors} className="mt-10 border-t border-[var(--fo-border-muted)]" />
        {bienvenida[0] ? <PortalSponsorWelcome sponsor={bienvenida[0]} /> : null}
      </PortalShell>
    </>
  );
}
