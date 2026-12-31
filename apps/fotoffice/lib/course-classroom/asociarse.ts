// lib/course-classroom/asociarse.ts
import "server-only";
import { prisma } from "@repo/db";
import { appUrl } from "@/lib/app-url";
import { isModuleEnabledForWorkspace } from "@/lib/modules/gating";
import { MEMBERS_MODULE_KEY } from "@/lib/members/constants";
import { getWorkspaceCollectionStatus } from "@/lib/payments/connect/status";
import { getActiveFeeValue } from "@/lib/membership/settings";
import type { InvitacionASociarse } from "./email";

/**
 * Cuándo invitar a alguien a asociarse y a dónde.
 *
 * El criterio de "abierto" es el mismo de `/w/<institución>/asociarse`: sin módulo de socios,
 * sin cobros conectados o sin valor de cuota, ese formulario no se publica — y una invitación
 * a un formulario cerrado sería una promesa rota.
 *
 * **La excepción es la institución gratuita** (`sinCuota`), como Foto Positiva: un grupo de
 * voluntarios que no cobra nada. Exigirle Mercado Pago y un valor de cuota para poder recibir
 * gente la dejaba afuera para siempre, porque esas dos cosas nunca iban a existir. Lo único
 * que se sigue exigiendo es el módulo de socios: sin él la página directamente no existe.
 */
export function asociarseAbierto(input: {
  moduloSocios: boolean;
  puedeCobrar: boolean;
  hayValorCuota: boolean;
  /** La institución no cobra cuota. Ver `MembershipDuesSettings.freeMembership`. */
  sinCuota?: boolean;
}): boolean {
  if (!input.moduloSocios) return false;
  if (input.sinCuota) return true;
  return input.puedeCobrar && input.hayValorCuota;
}

/**
 * La invitación es opcional: si algo falla al decidirla, no se invita y se sigue. Nunca lanza,
 * para que un error acá no tire el portal ni deje sin correo a quien ya pagó.
 */
async function decidir(workspaceId: string, userId: number): Promise<{ ruta: string; institucion: string } | null> {
  try {
    return await decidirSinProteger(workspaceId, userId);
  } catch (error) {
    console.error("[fotoffice][cursos] no se pudo resolver la invitación a asociarse", {
      workspaceId,
      motivo: error instanceof Error ? error.name : "desconocido",
    });
    return null;
  }
}

async function decidirSinProteger(
  workspaceId: string,
  userId: number,
): Promise<{ ruta: string; institucion: string } | null> {
  const [socio, branding, moduloSocios, cobros, valorCuota] = await Promise.all([
    prisma.member.findFirst({ where: { userId, workspaceId, status: "ACTIVE" }, select: { id: true } }),
    prisma.fotofficeWorkspaceBranding.findUnique({
      where: { workspaceId },
      select: { publicSlug: true, commercialName: true },
    }),
    isModuleEnabledForWorkspace(workspaceId, MEMBERS_MODULE_KEY),
    getWorkspaceCollectionStatus(workspaceId),
    getActiveFeeValue(workspaceId, null, new Date()),
  ]);
  if (socio || !branding) return null;
  if (!asociarseAbierto({ moduloSocios, puedeCobrar: cobros.canCharge, hayValorCuota: Boolean(valorCuota) })) return null;
  return { ruta: `/w/${branding.publicSlug}/asociarse`, institucion: branding.commercialName };
}

/** La ruta relativa de Asociarse para el portal, o `null` si no corresponde invitar. */
export async function rutaAsociarse(workspaceId: string, userId: number): Promise<string | null> {
  return (await decidir(workspaceId, userId))?.ruta ?? null;
}

/** La invitación para el correo, con enlace absoluto, o `null` si no corresponde invitar. */
export async function invitacionASociarse(workspaceId: string, userId: number): Promise<InvitacionASociarse | null> {
  const d = await decidir(workspaceId, userId);
  const base = appUrl();
  if (!d || !base) return null;
  return { institucion: d.institucion, url: `${base}${d.ruta}` };
}

/** Los cursos gratis para socios de esa institución, para el argumento de la tarjeta. */
export async function cursosGratisDeLaInstitucion(workspaceId: string) {
  return prisma.course.findMany({
    where: { workspaceId, freeForMembers: true, status: "PUBLISHED", deliveryMode: "RECORDED" },
    orderBy: { createdAt: "desc" },
    take: 5,
    select: { id: true, title: true },
  });
}
