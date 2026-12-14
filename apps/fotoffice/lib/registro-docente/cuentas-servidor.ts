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
  estadoInvitacion,
  venceInvitacion,
  type EstadoCuentaEstudiante,
  type EstadoInvitacion,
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
    const nuevo = crudo ? normalizarCorreo(crudo) : null;
    const antes = await prisma.docenteEstudiante.findFirst({
      where: { id: f.estudianteId, workspaceId, cursoId, userId: null },
    });
    // Se copia el valor ya: el mock de las pruebas devuelve la misma fila que luego se modifica.
    const anterior = antes?.email ? normalizarCorreo(antes.email) : null;
    const r = await prisma.docenteEstudiante.updateMany({
      where: { id: f.estudianteId, workspaceId, cursoId, userId: null },
      data: { email: nuevo },
    });
    guardados += r.count;
    // Una invitación pendiente apunta al correo viejo: si el correo cambia o se borra, deja de servir.
    if (r.count > 0 && anterior !== nuevo) await revocarInvitaciones(workspaceId, f.estudianteId);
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

/** Lo que la pantalla pública necesita saber de una invitación a partir del token del enlace. */
export type InvitacionVisible = {
  id: string;
  email: string;
  estado: EstadoInvitacion;
  estudiante: { nombre: string; vinculado: boolean };
  curso: string;
  escuela: string;
  docente: string;
};

/**
 * Busca la invitación por el SHA-256 del token crudo. `null` si no existe, si el estudiante ya
 * no está en el padrón o si el curso desapareció: la pantalla da el mismo texto que para un
 * token inválido, así no se confirma que un enlace haya existido. NO vincula nada.
 */
export async function buscarInvitacion(tokenCrudo: string): Promise<InvitacionVisible | null> {
  const crudo = tokenCrudo.trim();
  if (!crudo) return null;
  const inv = await prisma.docenteInvitacion.findUnique({ where: { tokenHash: hashInvitationToken(crudo) } });
  if (!inv) return null;
  const estudiante = await prisma.docenteEstudiante.findFirst({
    where: { id: inv.estudianteId, workspaceId: inv.workspaceId, bajaAt: null },
  });
  if (!estudiante) return null;
  // La invitación sólo vale para el correo que el estudiante tiene hoy: si la docente lo corrigió
  // o lo borró, el enlace viejo (a un correo equivocado) no sirve.
  if (!estudiante.email || normalizarCorreo(estudiante.email) !== normalizarCorreo(inv.email)) return null;
  const datos = await datosDeLaDocente(inv.workspaceId, estudiante.cursoId);
  if (!datos) return null;
  return {
    id: inv.id,
    email: inv.email,
    estado: estadoInvitacion(inv),
    estudiante: { nombre: estudiante.nombre, vinculado: estudiante.userId !== null },
    ...datos,
  };
}

export type ResultadoAceptar = "OK" | "INVALIDA" | "OTRO_CORREO" | "YA_VINCULADO" | "CUENTA_EN_USO_EN_EL_CURSO";

/** Se lanza dentro de la transacción para deshacerla cuando otra aceptación se adelantó. */
class AceptacionAdelantada extends Error {}

/**
 * Vincula la cuenta con el estudiante invitado. Todo se revalida acá, con datos de la base y no
 * de la pantalla: el correo de la sesión tiene que ser el de la invitación (comparado
 * normalizado), la invitación tiene que estar vigente y el estudiante, libre. Si algo falla no
 * se escribe nada. Las escrituras llevan guarda (`acceptedAt: null`, `userId: null`) para que
 * dos confirmaciones simultáneas no vinculen dos veces.
 */
export async function aceptarInvitacion(
  invitacionId: string,
  user: { id: number; email: string },
): Promise<ResultadoAceptar> {
  try {
    return await prisma.$transaction(async (tx): Promise<ResultadoAceptar> => {
      const inv = await tx.docenteInvitacion.findUnique({ where: { id: invitacionId } });
      if (!inv) return "INVALIDA";
      // Primero el correo: con sesión de otra persona no se revela ni se toca nada más.
      if (normalizarCorreo(user.email) !== normalizarCorreo(inv.email)) return "OTRO_CORREO";
      const estado = estadoInvitacion(inv);
      if (estado === "REVOCADA" || estado === "VENCIDA") return "INVALIDA";

      const estudiante = await tx.docenteEstudiante.findFirst({
        where: { id: inv.estudianteId, workspaceId: inv.workspaceId, bajaAt: null },
      });
      if (!estudiante) return "INVALIDA";
      if (!estudiante.email || normalizarCorreo(estudiante.email) !== normalizarCorreo(inv.email)) return "INVALIDA";
      if (estado === "ACEPTADA" || estudiante.userId !== null) return "YA_VINCULADO";

      // Una misma cuenta no puede ser dos estudiantes del mismo curso.
      const enUso = await tx.docenteEstudiante.findFirst({
        where: { workspaceId: inv.workspaceId, cursoId: estudiante.cursoId, userId: user.id },
      });
      if (enUso && enUso.id !== estudiante.id) return "CUENTA_EN_USO_EN_EL_CURSO";

      const ahora = new Date();
      const vinculo = await tx.docenteEstudiante.updateMany({
        where: { id: estudiante.id, workspaceId: inv.workspaceId, userId: null, bajaAt: null },
        data: { userId: user.id, vinculadoAt: ahora },
      });
      if (vinculo.count === 0) return "YA_VINCULADO";
      const aceptada = await tx.docenteInvitacion.updateMany({
        where: { id: inv.id, acceptedAt: null, revokedAt: null },
        data: { acceptedAt: ahora, acceptedByUserId: user.id },
      });
      if (aceptada.count === 0) throw new AceptacionAdelantada();
      return "OK";
    });
  } catch (e) {
    if (e instanceof AceptacionAdelantada) return "INVALIDA";
    // Choque con `@@unique([cursoId, userId])` entre dos aceptaciones simultáneas.
    if ((e as { code?: string })?.code === "P2002") return "CUENTA_EN_USO_EN_EL_CURSO";
    throw e;
  }
}
