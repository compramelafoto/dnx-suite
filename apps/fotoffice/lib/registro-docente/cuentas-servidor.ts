import "server-only";
import { prisma } from "@repo/db";
import { appUrl } from "@/lib/app-url";
import { loadWorkspaceSender } from "@/lib/communications/load-workspace-sender";
import { sendTransactionalEmail } from "@/lib/communications/send-email";
import { generateInvitationToken, hashInvitationToken } from "@/lib/members/invitation-tokens";
import {
  TOPE_TANDA_INVITACIONES,
  esCorreoValido,
  estadoCuenta,
  normalizarCorreo,
  venceInvitacion,
  type EstadoCuentaEstudiante,
} from "./cuentas";
import { armarCorreoInvitacionEstudiante } from "./correo-invitacion";
import { nombreDeCurso } from "./servidor";

/**
 * Cuentas de los estudiantes del registro docente: correos, invitaciones y revocación.
 * Toda función filtra por `workspaceId`: un id de otro espacio nunca encuentra nada.
 */

/**
 * Lo que dicen los correos y la página de invitación sobre quién invita y a qué: la docente
 * (nombre comercial, o el del espacio), el curso y la escuela. `null` si el curso no existe.
 */
export async function datosDeLaDocente(
  workspaceId: string,
  cursoId: string,
): Promise<{ docente: string; curso: string; escuela: string } | null> {
  const curso = await prisma.docenteCurso.findFirst({ where: { id: cursoId, workspaceId } });
  if (!curso) return null;
  const [escuela, branding, workspace] = await Promise.all([
    prisma.docenteEscuela.findFirst({ where: { id: curso.escuelaId, workspaceId } }),
    prisma.fotofficeWorkspaceBranding.findUnique({ where: { workspaceId } }),
    prisma.workspace.findUnique({ where: { id: workspaceId } }),
  ]);
  if (!escuela) return null;
  return {
    docente: branding?.commercialName?.trim() || workspace?.name || "Tu docente",
    curso: nombreDeCurso(curso),
    escuela: escuela.numero ? `${escuela.nombre} N.° ${escuela.numero}` : escuela.nombre,
  };
}

export async function cuentasDelCurso(
  workspaceId: string,
  cursoId: string,
): Promise<
  Array<{
    estudianteId: string;
    apellido: string;
    nombre: string;
    orden: number;
    email: string | null;
    vinculado: boolean;
    estado: EstadoCuentaEstudiante;
  }>
> {
  const filas = await prisma.docenteEstudiante.findMany({
    where: { cursoId, workspaceId, bajaAt: null },
    orderBy: [{ orden: "asc" }, { apellido: "asc" }],
    include: { invitaciones: { orderBy: { createdAt: "desc" }, take: 1 } },
  });
  const ahora = new Date();
  return filas.map((e) => ({
    estudianteId: e.id,
    apellido: e.apellido,
    nombre: e.nombre,
    orden: e.orden,
    email: e.email,
    vinculado: e.userId !== null,
    estado: estadoCuenta({ email: e.email, userId: e.userId, ultimaInvitacion: e.invitaciones[0] ?? null }, ahora),
  }));
}

/**
 * Guarda los correos. `email: null` (o en blanco) lo borra. `invalidos` son los `estudianteId`
 * cuyo correo no se pudo guardar por mal escrito. No toca a quien ya está vinculado.
 */
export async function guardarCorreos(
  workspaceId: string,
  cursoId: string,
  filas: Array<{ estudianteId: string; email: string | null }>,
): Promise<{ guardados: number; invalidos: string[] }> {
  let guardados = 0;
  const invalidos: string[] = [];
  for (const f of filas) {
    const crudo = f.email?.trim() ?? "";
    if (crudo && !esCorreoValido(crudo)) {
      invalidos.push(f.estudianteId);
      continue;
    }
    const r = await prisma.docenteEstudiante.updateMany({
      where: { id: f.estudianteId, workspaceId, cursoId, userId: null },
      data: { email: crudo ? normalizarCorreo(crudo) : null },
    });
    guardados += r.count;
  }
  return { guardados, invalidos };
}

/** Revoca las invitaciones todavía pendientes de un estudiante. */
export async function revocarInvitaciones(workspaceId: string, estudianteId: string): Promise<void> {
  await prisma.docenteInvitacion.updateMany({
    where: { workspaceId, estudianteId, acceptedAt: null, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

/**
 * Invita por correo a una tanda de estudiantes (hasta `TOPE_TANDA_INVITACIONES`). Se manda de a
 * uno: si un envío falla queda marcado como fallido y se sigue con los demás. En la base queda
 * sólo el SHA-256 del token; el crudo viaja únicamente en el correo.
 */
export async function invitarEstudiantes(
  workspaceId: string,
  cursoId: string,
  estudianteIds: string[],
  invitadoPor: number,
): Promise<{ enviadas: number; fallidas: number; omitidas: number }> {
  const ids = [...new Set(estudianteIds)];
  if (ids.length > TOPE_TANDA_INVITACIONES) {
    throw new Error(`Se pueden invitar hasta ${TOPE_TANDA_INVITACIONES} estudiantes por vez.`);
  }
  const datos = await datosDeLaDocente(workspaceId, cursoId);
  if (!datos) throw new Error("No se encontró el curso.");

  const filas = await prisma.docenteEstudiante.findMany({
    where: { id: { in: ids }, cursoId, workspaceId, bajaAt: null },
  });
  const aInvitar = filas.filter((e) => e.userId === null && e.email);
  const sender = await loadWorkspaceSender(workspaceId);

  let enviadas = 0;
  let fallidas = 0;
  for (const e of aInvitar) {
    await revocarInvitaciones(workspaceId, e.id);
    const token = generateInvitationToken();
    const inv = await prisma.docenteInvitacion.create({
      data: {
        workspaceId,
        estudianteId: e.id,
        email: e.email!,
        tokenHash: hashInvitationToken(token),
        expiresAt: venceInvitacion(),
        invitedByUserId: invitadoPor,
      },
    });
    const correo = armarCorreoInvitacionEstudiante({
      nombre: e.nombre,
      ...datos,
      url: `${appUrl()}/estudiantes/invitacion/${token}`,
    });
    let salio = false;
    try {
      salio = (await sendTransactionalEmail({ to: e.email!, ...correo, sender })).status === "SENT";
    } catch {
      salio = false;
    }
    await prisma.docenteInvitacion.update({
      where: { id: inv.id },
      data: salio ? { sentAt: new Date() } : { sendFailedAt: new Date() },
    });
    if (salio) enviadas++;
    else fallidas++;
  }
  return { enviadas, fallidas, omitidas: ids.length - aInvitar.length };
}
