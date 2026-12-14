import { prisma } from "@repo/db";
import { tieneCursos } from "@/lib/course-classroom/alumno";

/**
 * Para qué lado de FotoOffice es esta persona.
 *
 * Existe por un defecto concreto: el camino de "usuario nuevo" le CREABA un workspace a quien
 * no tenía ninguno, con esa persona como `WORKSPACE_OWNER`. Es lo correcto para un fotógrafo
 * que recién llega, y exactamente lo contrario de lo que hay que hacerle a un socio: si los
 * 152 socios de SFPR activaran su acceso, tendríamos 152 instituciones vacías.
 *
 * Desde el 2026-09-14 ese camino ya no crea nada —pregunta en `/bienvenida`— así que esto
 * dejó de ser la única defensa. Sigue importando igual: es lo que manda al socio a su portal
 * en vez de ofrecerle un menú donde una opción es fabricarse una institución.
 */

export type FotofficeUserKind =
  /** Integra el equipo de algún workspace (OWNER/ADMIN/STAFF). Va al panel administrativo. */
  | "TEAM"
  /** Es socio de una institución, sin rol de equipo. Va al portal del socio. */
  | "MEMBER"
  /** No es equipo ni socio activo, pero tiene cursos. Va a Mis cursos en el portal. */
  | "STUDENT"
  /** Estudiante de un curso de secundaria de una docente, con su cuenta vinculada. Va a Mis cursos. */
  | "ESTUDIANTE_DOCENTE"
  /** Sólo pidió su alta con el código de un curso y la docente todavía no la confirmó. Espera. */
  | "SOLICITUD_PENDIENTE"
  /** No es ninguna de las anteriores: fotógrafo nuevo, se le prepara su workspace. */
  | "NEW";

export async function resolveFotofficeUserKind(userId: number): Promise<FotofficeUserKind> {
  const [unified, legacy] = await Promise.all([
    prisma.workspaceMembership.count({ where: { userId } }),
    prisma.membership.count({ where: { userId } }),
  ]);
  // Ser equipo gana: alguien puede ser fotógrafo con workspace propio y además socio.
  if (unified > 0 || legacy > 0) return "TEAM";

  const member = await prisma.member.findFirst({
    where: { userId, status: "ACTIVE" },
    select: { id: true },
  });
  if (member) return "MEMBER";
  if (await tieneCursos(userId)) return "STUDENT";

  // Estudiantes del registro docente. Son menores: jamás pueden caer en "NEW", que es el que
  // ofrece crear una institución. Sólo cuenta quien sigue en el padrón (sin baja).
  const estudiante = await prisma.docenteEstudiante.findFirst({
    where: { userId, bajaAt: null },
    select: { id: true },
  });
  if (estudiante) return "ESTUDIANTE_DOCENTE";
  const solicitud = await prisma.docenteSolicitudAlta.findFirst({
    where: { userId, estado: "PENDIENTE" },
    select: { id: true },
  });
  return solicitud ? "SOLICITUD_PENDIENTE" : "NEW";
}
