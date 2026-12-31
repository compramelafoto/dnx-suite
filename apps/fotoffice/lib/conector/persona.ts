import "server-only";
import { prisma } from "@repo/db";
import { resolverAcceso } from "@/lib/access/acceso";
import type { AccesoEfectivo } from "@/lib/access/policy";
import { etiquetaDeUsuario } from "@/lib/listado/acceso";
import { REPORTS_MODULE_KEY } from "@/lib/informes/constantes";
import { esDuenoOAdministrador } from "@/lib/mi-dia/acceso";
import { isModuleEnabledForWorkspace } from "@/lib/modules/gating";
import { SALES_CATALOG_ACTION } from "@/lib/permissions/actions";
import { hasModuleAction } from "@/lib/permissions/module-access";
import { SALES_MODULE_KEY } from "@/lib/sales/constants";

/**
 * Quién usa el conector y con qué permisos: los mismos que tiene en FOTOFFICE. Sirve tal cual como
 * contexto de los servicios de cada módulo (`workspaceId`, `userId`, `userLabel`, `role`, `acceso`).
 */
export type PersonaConector = {
  userId: number;
  workspaceId: string;
  userLabel: string;
  role: string;
  acceso: AccesoEfectivo;
  /** Las cuentas que cuentan como esta persona: las del vigía si administra y está en esa lista; si no, sólo la suya. */
  cuentasPropias: number[];
  /** Recibe los avisos del vigía: puede dejar respuestas para aprobar en Telegram. */
  vigia: boolean;
  /** Puede dar de alta productos y tocar precios (la acción `sales.catalog`). */
  catalogo: boolean;
  /** El estudio tiene Informes encendido; quién los ve lo decide `puedeVerInformes`. */
  informes: boolean;
};

/** El interruptor del estudio y, para quien no lo administra, el de la persona. */
async function habilitada(userId: number, workspaceId: string): Promise<boolean> {
  const [ajustes, m, p] = await Promise.all([
    prisma.fotofficeConectorAjustes.findUnique({ where: { workspaceId }, select: { encendido: true } }),
    prisma.workspaceMembership.findFirst({ where: { workspaceId, userId }, select: { role: true } }),
    prisma.fotofficeConectorPersona.findFirst({ where: { workspaceId, userId }, select: { habilitada: true } }),
  ]);
  // Un colaborador externo sólo ve lo que tiene asignado, y las herramientas muestran el estudio entero.
  if (!ajustes?.encendido || !m || m.role === "COLLABORATOR") return false;
  return esDuenoOAdministrador(m.role) || p?.habilitada === true;
}

async function usuarioActivo(userId: number) {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, name: true, email: true, isBlocked: true } });
  return u && !u.isBlocked ? u : null;
}

/** Se relee en cada pedido: apagar un interruptor, sacar a alguien del equipo o cambiarle un permiso vale al instante. */
export async function cargarPersona(userId: number, clientId: string): Promise<PersonaConector | null> {
  const [user, conexion] = await Promise.all([usuarioActivo(userId), prisma.fotofficeConectorConexion.findFirst({ where: { clientId, userId }, select: { workspaceId: true } })]);
  if (!user || !conexion) return null;
  const { workspaceId } = conexion;
  if (!(await habilitada(userId, workspaceId))) return null;
  const [acceso, vigia, catalogo, informes] = await Promise.all([
    resolverAcceso(userId, workspaceId),
    prisma.fotofficeVigiaAjustes.findUnique({ where: { workspaceId }, select: { cuentasPropias: true } }),
    hasModuleAction(userId, workspaceId, SALES_MODULE_KEY, SALES_CATALOG_ACTION),
    isModuleEnabledForWorkspace(workspaceId, REPORTS_MODULE_KEY),
  ]);
  if (!acceso.role) return null;
  const propias = esDuenoOAdministrador(acceso.role) && vigia?.cuentasPropias.includes(userId) ? vigia.cuentasPropias : null;
  return { userId, workspaceId, userLabel: etiquetaDeUsuario(user), role: acceso.role, acceso, cuentasPropias: propias ?? [userId], vigia: propias !== null, catalogo, informes };
}

/** Los estudios con los que esta persona puede conectar Claude. */
export async function espaciosHabilitados(userId: number): Promise<{ id: string; nombre: string }[]> {
  if (!(await usuarioActivo(userId))) return [];
  const suyos = await prisma.workspaceMembership.findMany({ where: { userId }, select: { workspaceId: true } });
  const marcas = await Promise.all(suyos.map((m) => habilitada(userId, m.workspaceId)));
  const ids = suyos.filter((_m, i) => marcas[i]).map((m) => m.workspaceId);
  const espacios = await prisma.workspace.findMany({ where: { id: { in: ids } }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  return espacios.map((e) => ({ id: e.id, nombre: e.name }));
}
