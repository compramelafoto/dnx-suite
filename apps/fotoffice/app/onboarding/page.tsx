import { redirect } from "next/navigation";
import { prisma } from "@repo/db";
import { requireAuth } from "@/lib/auth";
import { findClaimableMembership } from "@/lib/portal/claim";
import { requireOwnWorkspace } from "@/lib/entrada/require-own-workspace";
import { PORTAL_HOME, destinoDelEstudianteDocente } from "@/lib/portal/destination";
import { resolveFotofficeUserKind } from "@/lib/portal/user-kind";
import { canManageWorkspaceSettings } from "@/lib/workspace-settings-access";
import { normalizeFotofficeOrganizationType } from "@/lib/onboarding-constants";
import { OnboardingWizard } from "./onboarding-wizard";

export default async function OnboardingPage() {
  const user = await requireAuth();

  // Mismo guard que /workspace: `ensure` le crearía un workspace a quien solo es socio. Para
  // crear un negocio a propósito está `createOwnBusinessAction`, que deja a la persona como
  // equipo y recién entonces la trae acá.
  const kind = await resolveFotofficeUserKind(user.id);
  if (kind === "MEMBER") redirect(PORTAL_HOME);
  // Un estudiante del registro docente (menor) no configura instituciones: su lugar es Mis cursos.
  const destinoEstudiante = destinoDelEstudianteDocente(kind);
  if (destinoEstudiante) redirect(destinoEstudiante);

  // Quien ya figura en un padrón con este mismo email no es alguien que recién llega: se le
  // ofrece reconocer su ficha antes de proponerle crear un negocio propio.
  if (await findClaimableMembership({ userId: user.id, email: user.email })) {
    redirect("/soy-socio");
  }


  const ensured = await requireOwnWorkspace(user);

  if (ensured.onboardingCompleted) {
    redirect("/workspace");
  }

  // El onboarding configura la institución activa: sólo dueño o admin. Un STAFF va al panel,
  // que no lo vuelve a mandar acá (ver `app/workspace/layout.tsx`).
  const membership = await prisma.workspaceMembership.findUnique({
    where: { userId_workspaceId: { userId: user.id, workspaceId: ensured.workspaceId } },
    select: { role: true },
  });
  if (!canManageWorkspaceSettings(membership?.role)) redirect("/workspace");

  const [profile, branding] = await Promise.all([
    prisma.fotofficePhotographerProfile.findUnique({ where: { userId: user.id } }),
    prisma.fotofficeWorkspaceBranding.findUnique({ where: { workspaceId: ensured.workspaceId } }),
  ]);

  return (
    <OnboardingWizard
      initial={{
        firstName: profile?.firstName ?? "",
        lastName: profile?.lastName ?? "",
        displayName: profile?.displayName ?? user.name ?? "",
        phone: profile?.phone ?? "",
        commercialName: branding?.commercialName ?? "",
        activityType:
          normalizeFotofficeOrganizationType(branding?.activityType) || "FREELANCE_PHOTOGRAPHER",
        city: branding?.city ?? "",
        province: branding?.province ?? "",
        country: branding?.country ?? "",
        website: branding?.website ?? "",
        instagram: branding?.instagram ?? "",
        specialties: branding?.specialties ?? [],
      }}
    />
  );
}
