import "server-only";
import { randomInt } from "node:crypto";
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
  normalizarCodigo,
  generarCodigoCurso,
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
    include: {
      invitaciones: { orderBy: { createdAt: "desc" }, take: 1 },
      // Quien entró con el código no tiene correo cargado: se muestra el de su cuenta.
      cuenta: { select: { email: true } },
    },
  });
  const ahora = new Date();
  return filas.map((e) => ({
    estudianteId: e.id,
    apellido: e.apellido,
    nombre: e.nombre,
    orden: e.orden,
    email: e.email ?? e.cuenta?.email ?? null,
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
    // Ajeno, de otro curso o ya vinculado: no se toca.
    if (!antes) continue;
    // Se copia el valor ya: el mock de las pruebas devuelve la misma fila que luego se modifica.
    const anterior = antes.email ? normalizarCorreo(antes.email) : null;
    // Sin cambios no se escribe ni se cuenta: el aviso dice cuántos correos cambiaron de verdad.
    if (anterior === nuevo) continue;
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
      // Si esta cuenta también había pedido el alta con el código del mismo curso, ese pedido
      // queda resuelto con este vínculo: si no, quedaría PENDIENTE para siempre en la bandeja.
      await tx.docenteSolicitudAlta.updateMany({
        where: { workspaceId: inv.workspaceId, cursoId: estudiante.cursoId, userId: user.id, estado: "PENDIENTE" },
        data: { estado: "CONFIRMADA", estudianteId: estudiante.id, resueltaAt: ahora },
      });
      return "OK";
    });
  } catch (e) {
    if (e instanceof AceptacionAdelantada) return "INVALIDA";
    // Choque con `@@unique([cursoId, userId])` entre dos aceptaciones simultáneas.
    if ((e as { code?: string })?.code === "P2002") return "CUENTA_EN_USO_EN_EL_CURSO";
    throw e;
  }
}

/** Cuántas veces se prueba un código nuevo si el índice único dice que ya existe. */
const INTENTOS_CODIGO = 5;

const esChoqueUnico = (e: unknown) => (e as { code?: string })?.code === "P2002";

/**
 * Enciende el código del curso. Si el curso nunca tuvo uno, genera uno al azar (con `randomInt`,
 * criptográfico) y reintenta ante un choque del índice único. El código solo NO da acceso a nada:
 * sólo permite pedir el alta, que la docente confirma.
 */
export async function activarCodigo(workspaceId: string, cursoId: string): Promise<string> {
  const curso = await prisma.docenteCurso.findFirst({ where: { id: cursoId, workspaceId } });
  if (!curso) throw new Error("No se encontró el curso.");
  if (curso.codigoAlta) {
    await prisma.docenteCurso.updateMany({ where: { id: cursoId, workspaceId }, data: { codigoAltaActivo: true } });
    return curso.codigoAlta;
  }
  for (let i = 0; i < INTENTOS_CODIGO; i++) {
    const codigo = generarCodigoCurso((n) => randomInt(n));
    try {
      // La guarda `codigoAlta: null` evita pisar un código que otro pedido acaba de poner.
      const r = await prisma.docenteCurso.updateMany({
        where: { id: cursoId, workspaceId, codigoAlta: null },
        data: { codigoAlta: codigo, codigoAltaActivo: true },
      });
      if (r.count > 0) return codigo;
      const ahora = await prisma.docenteCurso.findFirst({ where: { id: cursoId, workspaceId } });
      if (ahora?.codigoAlta) {
        await prisma.docenteCurso.updateMany({ where: { id: cursoId, workspaceId }, data: { codigoAltaActivo: true } });
        return ahora.codigoAlta;
      }
      throw new Error("No se encontró el curso.");
    } catch (e) {
      if (!esChoqueUnico(e)) throw e;
    }
  }
  throw new Error("No se pudo generar un código de curso. Intentá de nuevo.");
}

/** Apaga el código: nadie nuevo puede pedir el alta. Las solicitudes ya hechas siguen. */
export async function desactivarCodigo(workspaceId: string, cursoId: string): Promise<void> {
  await prisma.docenteCurso.updateMany({ where: { id: cursoId, workspaceId }, data: { codigoAltaActivo: false } });
}

type CursoPorCodigo = { cursoId: string; workspaceId: string; curso: string; escuela: string; docente: string };

/** Busca el curso vigente de un código activo. NUNCA devuelve estudiantes: el código solo no revela la lista. */
async function cursoActivoPorCodigo(codigo: string) {
  const limpio = normalizarCodigo(codigo);
  if (!limpio) return null;
  const curso = await prisma.docenteCurso.findUnique({ where: { codigoAlta: limpio } });
  if (!curso || !curso.codigoAltaActivo || curso.archivadoAt) return null;
  return curso;
}

export async function cursoPorCodigo(codigo: string): Promise<CursoPorCodigo | null> {
  const curso = await cursoActivoPorCodigo(codigo);
  if (!curso) return null;
  const datos = await datosDeLaDocente(curso.workspaceId, curso.id);
  if (!datos) return null;
  return { cursoId: curso.id, workspaceId: curso.workspaceId, ...datos };
}

/**
 * Pide el alta de una cuenta en el curso del código. Sólo se guarda la solicitud: no se vincula
 * a nadie hasta que la docente la confirme y la empareje con un estudiante del padrón.
 */
export async function crearSolicitud(
  codigo: string,
  userId: number,
  nombreDeclarado: string,
): Promise<"CREADA" | "YA_EXISTE" | "YA_VINCULADO" | "CODIGO_INVALIDO"> {
  const curso = await cursoActivoPorCodigo(codigo);
  if (!curso) return "CODIGO_INVALIDO";
  const vinculado = await prisma.docenteEstudiante.findFirst({
    where: { workspaceId: curso.workspaceId, cursoId: curso.id, userId },
  });
  if (vinculado) return "YA_VINCULADO";
  const previa = await prisma.docenteSolicitudAlta.findFirst({ where: { cursoId: curso.id, userId } });
  if (previa) {
    if (previa.estado !== "RECHAZADA") return "YA_EXISTE";
    // Una solicitud rechazada no deja afuera al estudiante: se reabre con el nombre nuevo.
    const r = await prisma.docenteSolicitudAlta.updateMany({
      where: { id: previa.id, estado: "RECHAZADA" },
      data: { estado: "PENDIENTE", nombreDeclarado, estudianteId: null, resueltaAt: null, resueltaPorUserId: null },
    });
    return r.count > 0 ? "CREADA" : "YA_EXISTE";
  }
  try {
    await prisma.docenteSolicitudAlta.create({
      data: { workspaceId: curso.workspaceId, cursoId: curso.id, userId, nombreDeclarado, estado: "PENDIENTE" },
    });
  } catch (e) {
    if (esChoqueUnico(e)) return "YA_EXISTE";
    throw e;
  }
  return "CREADA";
}

/** Las solicitudes que la docente todavía tiene que resolver, con el correo de cada cuenta. */
export async function solicitudesPendientes(
  workspaceId: string,
  cursoId: string,
): Promise<Array<{ id: string; nombreDeclarado: string; email: string; createdAt: Date }>> {
  const filas = await prisma.docenteSolicitudAlta.findMany({
    where: { workspaceId, cursoId, estado: "PENDIENTE" },
    orderBy: { createdAt: "asc" },
  });
  if (filas.length === 0) return [];
  const usuarios = await prisma.user.findMany({
    where: { id: { in: filas.map((f) => f.userId) } },
    select: { id: true, email: true },
  });
  const correo = new Map(usuarios.map((u) => [u.id, u.email]));
  return filas.map((f) => ({
    id: f.id,
    nombreDeclarado: f.nombreDeclarado,
    email: correo.get(f.userId) ?? "",
    createdAt: f.createdAt,
  }));
}

export type ResultadoConfirmar = "OK" | "NO_ENCONTRADA" | "ESTUDIANTE_YA_VINCULADO" | "CUENTA_EN_USO_EN_EL_CURSO";

/** Se lanza dentro de la transacción para deshacerla cuando otra confirmación se adelantó. */
class ConfirmacionAdelantada extends Error {}

/**
 * Empareja la solicitud con un estudiante del padrón y vincula la cuenta. El estudiante tiene
 * que ser del mismo espacio Y del mismo curso que la solicitud. Todo en una transacción, con
 * guardas (`userId: null`, `estado: PENDIENTE`) para que dos confirmaciones simultáneas no choquen.
 */
export async function confirmarSolicitud(
  workspaceId: string,
  solicitudId: string,
  estudianteId: string,
  porUserId: number,
): Promise<ResultadoConfirmar> {
  try {
    return await prisma.$transaction(async (tx): Promise<ResultadoConfirmar> => {
      const sol = await tx.docenteSolicitudAlta.findFirst({ where: { id: solicitudId, workspaceId, estado: "PENDIENTE" } });
      if (!sol) return "NO_ENCONTRADA";
      const estudiante = await tx.docenteEstudiante.findFirst({
        where: { id: estudianteId, workspaceId, cursoId: sol.cursoId, bajaAt: null },
      });
      if (!estudiante) return "NO_ENCONTRADA";
      if (estudiante.userId !== null) return "ESTUDIANTE_YA_VINCULADO";
      const enUso = await tx.docenteEstudiante.findFirst({
        where: { workspaceId, cursoId: sol.cursoId, userId: sol.userId },
      });
      if (enUso) return "CUENTA_EN_USO_EN_EL_CURSO";

      const ahora = new Date();
      const vinculo = await tx.docenteEstudiante.updateMany({
        where: { id: estudiante.id, workspaceId, cursoId: sol.cursoId, userId: null, bajaAt: null },
        data: { userId: sol.userId, vinculadoAt: ahora },
      });
      if (vinculo.count === 0) return "ESTUDIANTE_YA_VINCULADO";
      const resuelta = await tx.docenteSolicitudAlta.updateMany({
        where: { id: sol.id, workspaceId, estado: "PENDIENTE" },
        data: { estado: "CONFIRMADA", estudianteId: estudiante.id, resueltaAt: ahora, resueltaPorUserId: porUserId },
      });
      if (resuelta.count === 0) throw new ConfirmacionAdelantada();
      return "OK";
    });
  } catch (e) {
    if (e instanceof ConfirmacionAdelantada) return "NO_ENCONTRADA";
    if (esChoqueUnico(e)) return "CUENTA_EN_USO_EN_EL_CURSO";
    throw e;
  }
}

export async function rechazarSolicitud(workspaceId: string, solicitudId: string, porUserId: number): Promise<void> {
  await prisma.docenteSolicitudAlta.updateMany({
    where: { id: solicitudId, workspaceId, estado: "PENDIENTE" },
    data: { estado: "RECHAZADA", resueltaAt: new Date(), resueltaPorUserId: porUserId },
  });
}

/** Para la pantalla de espera: la solicitud pendiente más antigua de la cuenta, o `null`. */
export async function solicitudPendienteDe(userId: number): Promise<{ curso: string; docente: string } | null> {
  const sol = await prisma.docenteSolicitudAlta.findFirst({ where: { userId, estado: "PENDIENTE" }, orderBy: { createdAt: "asc" } });
  if (!sol) return null;
  const datos = await datosDeLaDocente(sol.workspaceId, sol.cursoId);
  return datos ? { curso: datos.curso, docente: datos.docente } : null;
}

/** Dónde está una cuenta respecto de ESTE curso: vinculada, con una solicitud pendiente, o sin nada. */
export async function estadoEnCurso(
  workspaceId: string,
  cursoId: string,
  userId: number,
): Promise<"VINCULADO" | "PENDIENTE" | "NINGUNA"> {
  const vinculado = await prisma.docenteEstudiante.findFirst({ where: { workspaceId, cursoId, userId } });
  if (vinculado) return "VINCULADO";
  const pendiente = await prisma.docenteSolicitudAlta.findFirst({ where: { workspaceId, cursoId, userId, estado: "PENDIENTE" } });
  return pendiente ? "PENDIENTE" : "NINGUNA";
}

export type EstudianteDeLaCuenta = {
  estudianteId: string;
  /** Nombre del propio estudiante, para saludarlo. */
  nombre: string;
  curso: string;
  escuela: string;
  docente: string;
  cicloLectivo: number;
  workspace: { id: string; name: string };
};

/**
 * Los cursos en los que ESTA cuenta es estudiante (vinculada y sin baja), del ciclo más reciente
 * al más viejo. Es lo único que ve un estudiante menor de edad: filtra por `userId` y el `select`
 * es explícito, así que nunca sale `notaPrivada`, `dni` ni `reglas`.
 */
export async function estudiantesDeLaCuenta(userId: number): Promise<EstudianteDeLaCuenta[]> {
  const filas = await prisma.docenteEstudiante.findMany({
    where: { userId, bajaAt: null },
    select: { id: true, workspaceId: true, cursoId: true, nombre: true, apellido: true },
  });
  if (filas.length === 0) return [];
  const [cursos, workspaces] = await Promise.all([
    prisma.docenteCurso.findMany({
      where: { id: { in: filas.map((f) => f.cursoId) } },
      select: { id: true, workspaceId: true, cicloLectivo: true },
    }),
    prisma.workspace.findMany({
      where: { id: { in: [...new Set(filas.map((f) => f.workspaceId))] } },
      select: { id: true, name: true },
    }),
  ]);
  const cicloDe = new Map(cursos.map((c) => [c.id, c.cicloLectivo]));
  const nombreDe = new Map(workspaces.map((w) => [w.id, w.name]));

  const resultado: EstudianteDeLaCuenta[] = [];
  for (const f of filas) {
    const datos = await datosDeLaDocente(f.workspaceId, f.cursoId);
    const ciclo = cicloDe.get(f.cursoId);
    // Un curso que ya no existe (o sin escuela) no se muestra: no hay nada que mostrar.
    if (!datos || ciclo === undefined) continue;
    resultado.push({
      estudianteId: f.id,
      nombre: `${f.nombre} ${f.apellido}`.trim(),
      curso: datos.curso,
      escuela: datos.escuela,
      docente: datos.docente,
      cicloLectivo: ciclo,
      workspace: { id: f.workspaceId, name: nombreDe.get(f.workspaceId) ?? datos.docente },
    });
  }
  return resultado.sort((a, b) => b.cicloLectivo - a.cicloLectivo);
}
