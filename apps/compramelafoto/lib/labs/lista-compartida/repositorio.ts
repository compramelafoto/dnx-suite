/**
 * Acceso a datos de la lista compartida de laboratorios. Acá sí se usa Prisma; las reglas puras
 * viven en `reglas.ts` y `codigos.ts`.
 */
import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { asignarCodigos, type RenglonEntrante } from "./codigos";
import { duenioDeLista } from "./reglas";

type Par = ReturnType<typeof asignarCodigos>["paresPosibles"];

/** centavos enteros → string decimal en pesos, sin pasar por float ("12345" → "123.45"). */
export function minorAPesos(minor: number): string {
  const m = Math.abs(minor);
  return `${Math.trunc(m / 100)}.${String(m % 100).padStart(2, "0")}`;
}

/** Decimal en pesos → centavos enteros, sin float. */
export function pesosAMinor(d: Prisma.Decimal): number {
  return Number(d.toFixed(2).replace(".", ""));
}

export async function listarLabsParaSync() {
  const labs = await prisma.lab.findMany({
    where: { isActive: true, isSuspended: false, email: { not: null } },
    select: {
      id: true, name: true, city: true, province: true, email: true, phone: true, logoUrl: true,
      userId: true, approvalStatus: true,
      listasPrecios: { where: { estado: "PUBLICADA" }, select: { version: true }, take: 1 },
    },
    orderBy: { id: "asc" },
  });
  return labs.map((l) => ({
    id: l.id,
    nombre: l.name,
    ciudad: l.city,
    provincia: l.province,
    email: l.email,
    telefono: l.phone,
    logoUrl: l.logoUrl,
    duenio: duenioDeLista(l),
    version: l.listasPrecios[0]?.version ?? null,
  }));
}

export async function obtenerListaPublicada(labId: number) {
  const lista = await prisma.labListaPrecios.findFirst({
    where: { labId, estado: "PUBLICADA" },
    orderBy: { version: "desc" },
    include: { renglones: { orderBy: { fila: "asc" } } },
  });
  if (!lista) return null;
  return {
    labId,
    version: lista.version,
    vigencia: lista.vigencia,
    renglones: lista.renglones.map((r) => ({
      codigo: r.codigo,
      fila: r.fila,
      tipo: r.tipo,
      categoria: r.categoria,
      producto: r.producto,
      modelo: r.modelo,
      medida: r.medida,
      variante: r.variante,
      cantidadMinima: r.cantidadMinima,
      unidad: r.unidad,
      costoMinor: pesosAMinor(r.costoArs),
      codigoProveedor: r.codigoProveedor,
      notas: r.notas,
      clave: r.clave,
    })),
  };
}

export type ResultadoPublicar =
  | { ok: true; version: number }
  | { ok: false; status: 404 }
  | { ok: false; status: 403; error: "LAB_DUENIO" }
  | { ok: false; status: 409; error: "UNIR"; paresPosibles: Par }
  | { ok: false; status: 409; error: "CAIDA"; anteriores: number; nuevos: number }
  | { ok: false; status: 409; error: "VERSION" };

export async function publicarLista(
  labId: number,
  entrada: {
    vigencia: string;
    nombreArchivo: string | null;
    renglones: RenglonEntrante[];
    uniones: Record<string, string>;
    confirmarCaida: boolean;
    cargadaPorUserId: number | null;
  },
): Promise<ResultadoPublicar> {
  try {
    return await prisma.$transaction(
      async (tx): Promise<ResultadoPublicar> => {
        // La propiedad se vuelve a leer acá adentro: el laboratorio pudo aprobarse entre lecturas.
        const lab = await tx.lab.findUnique({
          where: { id: labId },
          select: { userId: true, approvalStatus: true },
        });
        if (!lab) return { ok: false, status: 404 };
        if (duenioDeLista(lab) === "LAB") return { ok: false, status: 403, error: "LAB_DUENIO" };

        const ultima = await tx.labListaPrecios.findFirst({
          where: { labId },
          orderBy: { version: "desc" },
          select: { version: true },
        });
        const publicada = await tx.labListaPrecios.findFirst({
          where: { labId, estado: "PUBLICADA" },
          orderBy: { version: "desc" },
          select: {
            id: true,
            renglones: { select: { codigo: true, clave: true, producto: true, medida: true } },
          },
        });
        const anteriores = publicada?.renglones ?? [];

        const { renglones, paresPosibles, cayo } = asignarCodigos(
          anteriores,
          entrada.renglones,
          entrada.uniones,
          () => randomUUID().replace(/-/g, "").slice(0, 10),
        );
        if (paresPosibles.length > 0) return { ok: false, status: 409, error: "UNIR", paresPosibles };
        if (cayo && !entrada.confirmarCaida)
          return { ok: false, status: 409, error: "CAIDA", anteriores: anteriores.length, nuevos: renglones.length };

        const version = (ultima?.version ?? 0) + 1;
        if (publicada) {
          await tx.labListaPrecios.update({ where: { id: publicada.id }, data: { estado: "REEMPLAZADA" } });
        }
        const nueva = await tx.labListaPrecios.create({
          data: {
            labId,
            vigencia: entrada.vigencia,
            version,
            estado: "PUBLICADA",
            cargadaPor: "PLATAFORMA",
            cargadaPorUserId: entrada.cargadaPorUserId,
            nombreArchivo: entrada.nombreArchivo,
          },
          select: { id: true },
        });
        await tx.labListaPreciosRenglon.createMany({
          data: renglones.map((r) => ({
            listaId: nueva.id,
            codigo: r.codigo,
            fila: r.fila,
            tipo: r.tipo,
            categoria: r.categoria,
            producto: r.producto,
            modelo: r.modelo,
            medida: r.medida,
            variante: r.variante,
            cantidadMinima: r.cantidadMinima,
            unidad: r.unidad,
            costoArs: minorAPesos(r.costoMinor),
            codigoProveedor: r.codigoProveedor,
            notas: r.notas,
            clave: r.clave,
          })),
        });
        return { ok: true, version };
      },
      { timeout: 30_000, maxWait: 10_000 },
    );
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      return { ok: false, status: 409, error: "VERSION" };
    }
    throw e;
  }
}
