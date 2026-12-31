import "server-only";
import { prisma } from "@/lib/prisma";
import { nombreDelFotografo } from "@/lib/print-batches/puerta-del-lab";
import { crearServicioDeEquipo, type DbDeEquipo } from "./servicio-nucleo";

/** Celular del equipo: vínculos con la base real. La lógica vive en `servicio-nucleo.ts`. */
const db: DbDeEquipo = {
  async contarVigentes(fotografoId, ahora) {
    return prisma.dispositivoDeEquipo.count({
      where: {
        fotografoId,
        bajaAt: null,
        OR: [
          { tokenHash: null, codigoVenceAt: { gt: ahora } },
          { tokenHash: { not: null }, venceAt: { gt: ahora } },
        ],
      },
    });
  },
  async crear(d) {
    const fila = await prisma.dispositivoDeEquipo.create({ data: d, select: { id: true } });
    return { id: fila.id };
  },
  async canjear({ codigoHash, ahora, tokenHash, venceAt }) {
    const r = await prisma.dispositivoDeEquipo.updateMany({
      where: { codigoHash, codigoVenceAt: { gt: ahora }, tokenHash: null, bajaAt: null },
      data: { tokenHash, vinculadoAt: ahora, venceAt, codigoHash: null },
    });
    return r.count;
  },
  porTokenHash(tokenHash) {
    return prisma.dispositivoDeEquipo.findUnique({ where: { tokenHash } });
  },
  async nombreDelFotografo(fotografoId) {
    const u = await prisma.user.findUnique({ where: { id: fotografoId }, select: { name: true, companyName: true } });
    return nombreDelFotografo(u ?? { name: null, companyName: null });
  },
  async tocarUso(id, ahora) {
    await prisma.dispositivoDeEquipo.update({ where: { id }, data: { ultimoUsoAt: ahora } });
  },
  listar(fotografoId) {
    return prisma.dispositivoDeEquipo.findMany({ where: { fotografoId }, orderBy: { createdAt: "asc" } });
  },
  porId(fotografoId, id) {
    return prisma.dispositivoDeEquipo.findFirst({ where: { id, fotografoId } });
  },
  async darDeBaja(fotografoId, id, ahora) {
    const r = await prisma.dispositivoDeEquipo.updateMany({ where: { id, fotografoId, bajaAt: null }, data: { bajaAt: ahora } });
    return r.count > 0;
  },
};

const servicio = crearServicioDeEquipo(db);

export const crearCodigo = servicio.crearCodigo;
export const canjearCodigo = servicio.canjearCodigo;
export const dispositivoDelToken = servicio.dispositivoDelToken;
export const celularesDe = servicio.celularesDe;
export const darDeBaja = servicio.darDeBaja;
export const estadoDelCodigo = servicio.estadoDelCodigo;
