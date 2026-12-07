import "server-only";
import { Prisma, prisma } from "@repo/db";
import { normalizarTexto } from "../precios-proveedor/clave";
import type { LabDirectorio } from "../labs-compartidos/tipos";
import { validarProveedor } from "./datos";

export type FilaProveedor = {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  notes: string | null;
  active: boolean;
  /** Id del laboratorio en el directorio compartido de CLF; null si es un proveedor propio. */
  labId: number | null;
  trabajos: number;
};

export async function listarProveedores(workspaceId: string, opts: { soloActivos?: boolean } = {}): Promise<FilaProveedor[]> {
  const filas = await prisma.fotofficeProveedor.findMany({
    where: { workspaceId, ...(opts.soloActivos ? { active: true } : {}) },
    orderBy: [{ active: "desc" }, { name: "asc" }],
    select: { id: true, name: true, email: true, phone: true, notes: true, active: true, labId: true, _count: { select: { proyectos: true } } },
  });
  return filas.map(({ _count, ...f }) => ({ ...f, trabajos: _count.proyectos }));
}

export type ResultadoProveedor = { ok: true; id: string } | { ok: false; error: string };

/** Alta o edición. El nombre no se repite dentro del negocio. */
export async function guardarProveedor(workspaceId: string, id: string | null, raw: Parameters<typeof validarProveedor>[0]): Promise<ResultadoProveedor> {
  const v = validarProveedor(raw);
  if (!v.ok) return v;
  try {
    if (id) {
      const r = await prisma.fotofficeProveedor.updateMany({ where: { id, workspaceId }, data: v.valor });
      if (r.count === 0) return { ok: false, error: "Ese proveedor no existe." };
      return { ok: true, id };
    }
    const creado = await prisma.fotofficeProveedor.create({ data: { workspaceId, ...v.valor }, select: { id: true } });
    return { ok: true, id: creado.id };
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      return { ok: false, error: "Ya hay un proveedor con ese nombre." };
    }
    throw e;
  }
}

/** Se desactiva en vez de borrarse: los trabajos viejos lo siguen nombrando. */
export async function cambiarActivoProveedor(workspaceId: string, id: string, active: boolean): Promise<boolean> {
  const r = await prisma.fotofficeProveedor.updateMany({ where: { id, workspaceId }, data: { active } });
  return r.count > 0;
}

const esUnico = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";

/**
 * Suma al negocio un laboratorio del directorio de CLF. Si ya está vinculado, devuelve ese
 * proveedor; si hay uno con el mismo nombre (sin tildes ni mayúsculas) y sin vínculo, lo vincula
 * sin tocar su nombre ni sus datos de contacto; si no, lo crea con los datos del directorio.
 */
export async function agregarLabDelDirectorio(workspaceId: string, lab: LabDirectorio): Promise<ResultadoProveedor> {
  const vinculado = await prisma.fotofficeProveedor.findFirst({ where: { workspaceId, labId: lab.id }, select: { id: true } });
  if (vinculado) return { ok: true, id: vinculado.id };
  try {
    const clave = normalizarTexto(lab.nombre);
    const propios = await prisma.fotofficeProveedor.findMany({ where: { workspaceId }, select: { id: true, name: true, labId: true } });
    const igual = propios.find((p) => normalizarTexto(p.name) === clave);
    if (igual) {
      if (igual.labId !== null) return { ok: false, error: "Ya hay un proveedor con ese nombre." };
      const r = await prisma.fotofficeProveedor.updateMany({ where: { id: igual.id, workspaceId }, data: { labId: lab.id } });
      if (r.count === 0) return { ok: false, error: "Ese proveedor no existe." };
      return { ok: true, id: igual.id };
    }
    const creado = await prisma.fotofficeProveedor.create({
      data: { workspaceId, labId: lab.id, name: lab.nombre, email: lab.email || null, phone: lab.telefono },
      select: { id: true },
    });
    return { ok: true, id: creado.id };
  } catch (e) {
    if (esUnico(e)) return { ok: false, error: "Ya hay un proveedor con ese nombre." };
    throw e;
  }
}

/**
 * Vincula (o con `null` desvincula) un proveedor con un laboratorio del directorio. Devuelve false si
 * no existe, si el laboratorio ya está en otro proveedor, si el proveedor ya está vinculado a OTRO
 * laboratorio (las versiones de las listas se mezclarían) o si se lo quiere desvincular habiendo
 * recibido ya listas compartidas. Volver a poner el mismo laboratorio es válido.
 */
export async function vincularProveedorALab(workspaceId: string, proveedorId: string, labId: number | null): Promise<boolean> {
  const actual = await prisma.fotofficeProveedor.findFirst({ where: { id: proveedorId, workspaceId }, select: { labId: true } });
  if (!actual) return false;
  if (labId !== null && actual.labId !== null && actual.labId !== labId) return false;
  if (labId === null && actual.labId !== null) {
    const recibidas = await prisma.fotofficeListaProveedor.count({ where: { proveedorId, origen: "COMPARTIDA" } });
    if (recibidas > 0) return false;
  }
  try {
    const r = await prisma.fotofficeProveedor.updateMany({ where: { id: proveedorId, workspaceId }, data: { labId } });
    return r.count > 0;
  } catch (e) {
    if (esUnico(e)) return false;
    throw e;
  }
}
