import "server-only";
import { prisma } from "@repo/db";
import { puede } from "@/lib/access/policy";
import { etiquetaDeUsuario } from "@/lib/listado/acceso";
import { esDuenoOAdministrador } from "@/lib/mi-dia/acceso";

/** Configuración → Claude: el interruptor del estudio, el de cada persona, las conexiones y el registro. */

type Quien = { workspaceId: string; role: string | null };
export type Resultado = { ok: true } | { ok: false; error: string };
const SIN_PERMISO: Resultado = { ok: false, error: "Sólo el dueño o un administrador pueden cambiar esto." };
const no = (error: string): Resultado => ({ ok: false, error });

export async function cambiarEstudio(q: Quien, encendido: boolean): Promise<Resultado> {
  if (!puede(q.role, "configurar")) return SIN_PERMISO;
  const { workspaceId } = q;
  await prisma.fotofficeConectorAjustes.upsert({ where: { workspaceId }, create: { workspaceId, encendido }, update: { encendido } });
  return { ok: true };
}

export async function cambiarPersona(q: Quien, userId: number, habilitada: boolean): Promise<Resultado> {
  if (!puede(q.role, "configurar")) return SIN_PERMISO;
  const { workspaceId } = q;
  const m = await prisma.workspaceMembership.findFirst({ where: { workspaceId, userId }, select: { role: true } });
  if (!m) return no("Esa persona no es del equipo.");
  await prisma.fotofficeConectorPersona.upsert({
    where: { workspaceId_userId: { workspaceId, userId } }, create: { workspaceId, userId, habilitada }, update: { habilitada },
  });
  return { ok: true };
}

const anularTokens = (clientId: string, userId: number, ahora: Date) =>
  prisma.mcpOAuthToken.updateMany({ where: { clientId, userId, revokedAt: null }, data: { revokedAt: ahora } });

export async function desconectar(q: Quien, conexionId: string, ahora: Date): Promise<Resultado> {
  if (!puede(q.role, "configurar")) return SIN_PERMISO;
  const c = await prisma.fotofficeConectorConexion.findFirst({ where: { id: conexionId, workspaceId: q.workspaceId } });
  if (!c) return no("Esa conexión ya no existe.");
  await prisma.fotofficeConectorConexion.deleteMany({ where: { id: c.id } });
  await anularTokens(c.clientId, c.userId, ahora);
  return { ok: true };
}

/**
 * Deja una conexión de Claude trabajando con un estudio. Quien llama ya comprobó que la persona puede
 * (`espaciosHabilitados`). Si cambia de estudio, lo que estaba abierto con el anterior deja de servir.
 */
export async function atarConexion(c: { clientId: string; userId: number; workspaceId: string }, ahora: Date): Promise<void> {
  const donde = { clientId_userId: { clientId: c.clientId, userId: c.userId } };
  const antes = await prisma.fotofficeConectorConexion.findUnique({ where: donde, select: { workspaceId: true } });
  if (antes && antes.workspaceId !== c.workspaceId) await anularTokens(c.clientId, c.userId, ahora);
  await prisma.fotofficeConectorConexion.upsert({ where: donde, create: c, update: { workspaceId: c.workspaceId } });
}

/** Nunca frena ni deshace el cambio que registra. */
export async function registrarCambio(r: { workspaceId: string; userId: number; herramienta: string; detalle: string }): Promise<void> {
  try {
    await prisma.fotofficeConectorRegistro.create({ data: { ...r, detalle: r.detalle.slice(0, 300) } });
  } catch {
    console.error("[conector] no se pudo registrar un cambio de", r.herramienta);
  }
}

export async function leerAjustes(workspaceId: string) {
  const [ajustes, miembros, permisos, conexiones, registro] = await Promise.all([
    prisma.fotofficeConectorAjustes.findUnique({ where: { workspaceId }, select: { encendido: true } }),
    prisma.workspaceMembership.findMany({ where: { workspaceId }, select: { userId: true, role: true } }),
    prisma.fotofficeConectorPersona.findMany({ where: { workspaceId }, select: { userId: true, habilitada: true } }),
    prisma.fotofficeConectorConexion.findMany({ where: { workspaceId }, orderBy: { createdAt: "desc" }, take: 100 }),
    prisma.fotofficeConectorRegistro.findMany({ where: { workspaceId }, orderBy: { createdAt: "desc" }, take: 50 }),
  ]);
  const ids = [...new Set([...miembros, ...conexiones, ...registro].map((x) => x.userId))];
  const [usuarios, tokens] = await Promise.all([
    prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, email: true } }),
    // Sin una renovación vigente la conexión ya no sirve: no se muestra.
    prisma.mcpOAuthToken.findMany({
      where: { clientId: { in: conexiones.map((c) => c.clientId) }, revokedAt: null, refreshExpiresAt: { gt: new Date() } },
      select: { clientId: true, userId: true, lastUsedAt: true },
    }),
  ]);
  const nombre = new Map(usuarios.map((u) => [u.id, etiquetaDeUsuario(u)]));
  const de = (userId: number) => nombre.get(userId) ?? `Usuario ${userId}`;
  const permiso = new Map(permisos.map((p) => [p.userId, p.habilitada]));
  return {
    encendido: ajustes?.encendido === true,
    personas: miembros
      .filter((m) => m.role !== "COLLABORATOR")
      .map((m) => ({ userId: m.userId, nombre: de(m.userId), administra: esDuenoOAdministrador(m.role), habilitada: esDuenoOAdministrador(m.role) || permiso.get(m.userId) === true }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, "es")),
    conexiones: conexiones.flatMap((c) => {
      const t = tokens.find((x) => x.clientId === c.clientId && x.userId === c.userId);
      return t ? [{ id: c.id, nombre: de(c.userId), desde: c.createdAt, ultimoUso: t.lastUsedAt }] : [];
    }),
    registro: registro.map((r) => ({ id: r.id, nombre: de(r.userId), detalle: r.detalle, cuando: r.createdAt })),
  };
}
