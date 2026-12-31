import { redirect } from "next/navigation";
import { prisma } from "@repo/db";
import { requireAuth } from "@/lib/auth";
import { loadPortalContext } from "@/lib/portal/access";
import { tieneCursos } from "@/lib/course-classroom/alumno";
import { destinoDelEstudianteDocente } from "@/lib/portal/destination";
import { resolveFotofficeUserKind } from "@/lib/portal/user-kind";
import { hasOwnBusiness, listUserProfiles } from "@/lib/portal/profiles";
import { loadMemberBalance } from "@/lib/membership/balance";
import { getDuesSettings } from "@/lib/membership/settings";
import { describeSeniority } from "@/lib/portal/identity";
import { pendingPrintedCard } from "@/lib/carnet/pending-print";
import { loadPersonVocabulary } from "@/lib/vocabulario/load";
import { getEnabledModuleKeysForWorkspace } from "@/lib/modules/gating";
import { resolvePortalMenu } from "@/lib/portal/menu";
import { listOpenTasksForVolunteers } from "@/lib/governance/repository";
import { loadShowcase } from "@/lib/contests/load";
import { bannerItems, type ShowcaseItem } from "@/lib/contests/showcase";
import { PortalHome } from "@/components/portal/portal-home";
import { loadPortalRaffles } from "@/lib/raffles/portal";
import {
  ensureCurrentSpotlightSafe,
  isSpotlightEnabled,
  loadCurrentSpotlight,
} from "@/lib/spotlight/repository";
import { buildSpotlightCard } from "@/lib/spotlight/view";
import { spotlightWeekLabel } from "@/lib/spotlight/week";
import { loadBirthdaysOfWeek } from "@/lib/birthdays/repository";
import type { BirthdayView } from "@/lib/birthdays/week";
import { loadActivePlacement } from "@/lib/sponsors/placements";
import { PortalSponsorsSection } from "@/components/sponsors/portal-sponsors-section";
import { loadMemberClubBalance } from "@/lib/membership/booking-credits";
import { loadRenewalOffer } from "@/lib/membership/enrollment-store";
import { renewMembershipAction } from "@/app/actions/renew-membership";
import { formatMinorArs } from "@/lib/membership/money";

export const dynamic = "force-dynamic";

/**
 * Portal del socio.
 *
 * Destino real de quien activa su acceso, y frontera con el panel administrativo: acá se
 * entra por tener ficha de socio propia, no por un rol de equipo.
 *
 * Es un tablero: indicadores arriba (cuenta, carnet, categoría, antigüedad), las cuotas y los
 * atajos a la izquierda, el carnet y los avisos a la derecha. La navegación vive en el marco
 * (panel lateral o barra inferior), no en la portada.
 */
export default async function PortalPage() {
  const user = await requireAuth();
  const context = await loadPortalContext(user.id);

  if (!context) {
    // Un alumno que entra a una pantalla de socios (todas redirigen a `/portal`) termina en
    // Mis cursos, que es lo suyo.
    if (await tieneCursos(user.id)) redirect("/portal/cursos");
    // Quien no es socio no tiene nada que hacer acá. Si administra una institución se lo
    // devuelve a su panel; si no, al inicio de sesión.
    const kind = await resolveFotofficeUserKind(user.id);
    // El estudiante del registro docente va a Mis cursos (o a la espera): nunca a `/login`.
    const destinoEstudiante = destinoDelEstudianteDocente(kind);
    if (destinoEstudiante) redirect(destinoEstudiante);
    redirect(kind === "TEAM" ? "/workspace" : "/login");
  }

  // La sección de sponsors arranca ya, en paralelo con todo lo demás. Nunca falla y tiene tope de
  // espera: si no hay o DNX Partners no responde, la portada sale sin la sección.
  const sponsorsPromesa = loadActivePlacement(context.workspace.id, "FOTOFFICE_PORTAL_SPONSORS");

  const profiles = await listUserProfiles(user.id);
  const branding = await prisma.fotofficeWorkspaceBranding.findUnique({
    where: { workspaceId: context.workspace.id },
    select: { commercialName: true },
  });
  const institution = branding?.commercialName?.trim() || context.workspace.name;
  const cuenta = await loadMemberBalance(context.member.id);
  const antiguedad = describeSeniority(context.member.joinedAt, new Date());
  const v = await loadPersonVocabulary(context.workspace.id);

  // Un pendiente que el socio no ve es un pendiente que no existe: la subida de la foto vive
  // en la pantalla del carnet y nadie llegaba sola hasta ahí.
  const impresa = await pendingPrintedCard(context.member.id);

  // Los 152 socios del padrón migrado llegan sin ninguno de estos datos: nunca hubo un
  // formulario donde cargarlos. El aviso está para eso, y desaparece solo cuando ya cargó algo.
  const perfil = await prisma.member.findUnique({
    where: { id: context.member.id },
    select: {
      businessName: true, businessLogoUrl: true, bio: true, specialties: true, instagram: true, website: true,
      avatarUrl: true, profilePhotoUrl: true,
    },
  });
  const perfilVacio =
    !perfil?.businessName &&
    !perfil?.bio &&
    !perfil?.instagram &&
    !perfil?.website &&
    (perfil?.specialties.length ?? 0) === 0;

  // Dos interruptores, no uno: el módulo de socios puede estar habilitado y la comisión
  // directiva no haber resuelto todavía dar el beneficio por recomendar.
  const duesSettings = await getDuesSettings(context.workspace.id);
  const secciones = resolvePortalMenu(
    await getEnabledModuleKeysForWorkspace(context.workspace.id),
    { recommendationsEnabled: duesSettings.recommendationEnabled },
  );
  // El mismo item del menú, para no repetir en la portada la regla de cuándo se puede recomendar.
  const recomendar = secciones.some(
    (s) => s.href === "/portal/recomendados" && s.state === "DISPONIBLE",
  );

  // El sorteo del mes, si el módulo está prendido: estar al día tiene premio, y el inicio es
  // donde el socio se entera.
  const sorteosDisponibles = secciones.some(
    (s) => s.href === "/portal/sorteos" && s.state === "DISPONIBLE",
  );
  const sorteo = sorteosDisponibles
    ? (await loadPortalRaffles({ workspaceId: context.workspace.id, memberId: context.member.id }))
        .current
    : null;

  // El Socio de la semana. Si la tarea de los viernes no corrió, esta visita lo elige: nunca queda
  // una semana vacía. Cualquier falla deja el panel sin la tarjeta, nunca sin panel.
  let socioDeLaSemana: { card: NonNullable<ReturnType<typeof buildSpotlightCard>>; weekLabel: string } | null =
    null;
  try {
    if (await isSpotlightEnabled(context.workspace.id)) {
      await ensureCurrentSpotlightSafe(context.workspace.id);
      const destacado = await loadCurrentSpotlight(context.workspace.id);
      const card = destacado
        ? buildSpotlightCard({
            member: destacado.member,
            about: destacado.about,
            portfolioPath: destacado.portfolioPath,
            institution,
            audience: "portal",
            viewerMemberId: context.member.id,
          })
        : null;
      if (destacado && card) {
        socioDeLaSemana = { card, weekLabel: spotlightWeekLabel(destacado.weekStart) };
      }
    }
  } catch (error) {
    console.error("[fotoffice][socio-de-la-semana] no se pudo mostrar la tarjeta", {
      detalle: error instanceof Error ? error.message : "error desconocido",
    });
  }

  // Proyectos de la comisión: proponer y ayudar. Si el módulo está prendido, la portada invita a
  // las dos cosas, con las tareas sin responsable a la vista. Si falla, el panel sigue.
  const gobiernoDisponible = secciones.some((s) => s.href === "/portal/proyectos" && s.state === "DISPONIBLE");
  let gobierno: { tareasLibres: { id: string; title: string; projectTitle: string; dueAt: Date | null }[]; totalLibres: number } | null =
    null;
  if (gobiernoDisponible) {
    try {
      const libres = await listOpenTasksForVolunteers(context.workspace.id, 3);
      gobierno = {
        tareasLibres: libres.tasks.map((t) => ({ id: t.id, title: t.title, projectTitle: t.project.title, dueAt: t.dueAt })),
        totalLibres: libres.total,
      };
    } catch (error) {
      console.error("[fotoffice][gobierno] no se pudieron cargar las tareas libres", {
        detalle: error instanceof Error ? error.message : "error desconocido",
      });
      gobierno = { tareasLibres: [], totalLibres: 0 };
    }
  }

  // La vitrina de concursos (FotoRank y Clickatón). Si falla, el panel sigue sin la franja.
  let concursos: ShowcaseItem[] = [];
  try {
    concursos = bannerItems(await loadShowcase(context.workspace.id));
  } catch (error) {
    console.error("[fotoffice][vitrina] no se pudo cargar la vitrina", {
      detalle: error instanceof Error ? error.message : "error desconocido",
    });
  }

  // Los cumpleaños de la semana. Igual que la tarjeta de arriba: si falla, el panel sigue.
  let cumpleanos: BirthdayView[] = [];
  try {
    cumpleanos = await loadBirthdaysOfWeek({
      workspaceId: context.workspace.id,
      viewerMemberId: context.member.id,
    });
  } catch (error) {
    console.error("[fotoffice][cumpleanos] no se pudieron cargar los cumpleaños", {
      detalle: error instanceof Error ? error.message : "error desconocido",
    });
  }

  const sponsors = await sponsorsPromesa;

  // Club con turnos incluidos (Club VIP): cuántos le quedan y hasta cuándo.
  const clubSaldo = await loadMemberClubBalance({
    workspaceId: context.workspace.id,
    memberId: context.member.id,
  });
  const renovacionOferta = await loadRenewalOffer({
    workspaceId: context.workspace.id,
    memberId: context.member.id,
  });
  const reservasDisponibles = secciones.some(
    (s) => s.href === "/portal/reservas" && s.state === "DISPONIBLE",
  );
  const club = clubSaldo
    ? {
        available: clubSaldo.available,
        credits: clubSaldo.credits,
        plural: clubSaldo.plural,
        validUntilLabel: clubSaldo.validUntil.toLocaleDateString("es-AR", {
          timeZone: "America/Argentina/Buenos_Aires",
          day: "numeric",
          month: "numeric",
        }),
        reservarHref: reservasDisponibles ? "/portal/reservas" : null,
      }
    : null;

  return (
    <>
    <PortalHome
      institution={institution}
      member={{
        firstName: context.member.firstName,
        fullName: `${context.member.firstName} ${context.member.lastName}`.trim(),
        memberNumber: context.member.memberNumber,
        categoryName: context.member.categoryName ?? null,
        photoUrl: perfil?.profilePhotoUrl ?? perfil?.avatarUrl ?? null,
        businessName: perfil?.businessName?.trim() || null,
        businessLogoUrl: perfil?.businessLogoUrl ?? null,
      }}
      antiguedad={antiguedad}
      cuenta={cuenta}
      faltaFoto={impresa.pedida && impresa.faltaFoto}
      secciones={secciones}
      vocabulary={v}
      recommendationBenefitPercent={
        recomendar ? duesSettings.recommendationBenefitPercent : null
      }
      perfilVacio={perfilVacio}
      tieneNegocio={hasOwnBusiness(profiles)}
      sorteo={sorteo}
      whatsappGroupUrl={duesSettings.communityWhatsappUrl}
      socioDeLaSemana={socioDeLaSemana}
      cumpleanos={cumpleanos}
      gobierno={gobierno}
      concursos={concursos}
      club={club}
      renovacion={
        renovacionOferta.available
          ? {
              categoryName: renovacionOferta.categoryName,
              amountLabel: formatMinorArs(renovacionOferta.amountMinor).replace(/,00$/, ""),
              action: renewMembershipAction,
            }
          : null
      }
    />
    <div className="mt-8">
      <PortalSponsorsSection sponsors={sponsors} />
    </div>
    </>
  );
}
