/**
 * «Publicar para todos los estudios» (spec 2026-12-07 §5.4): un super admin de DNX manda a CLF una
 * de las listas privadas de costos de un proveedor vinculado a un laboratorio, y CLF la publica como
 * la lista madre del laboratorio.
 *
 * Si CLF acepta, la lista pasa a PUBLICADA: deja de contar como «privada más nueva» y la copia
 * compartida que llega después le aplica los costos a DNX como a cualquier otro estudio.
 */
import "server-only";
import { prisma } from "@repo/db";
import type { AuthUser } from "../auth";
import { decimalArsToMinor } from "@/lib/membership/money";
import type { RenglonLista } from "../precios-proveedor/csv";
import { publicarListaLab } from "./clf";
import type { DepsClfLabs, ResultadoPublicar } from "./tipos";

export type ResultadoPublicarParaTodos = ResultadoPublicar | { ok: false; motivo: "NO_PERMITIDO" };

export type OpcionesPublicar = { uniones?: Record<string, string>; confirmarCaida?: boolean };

export type DepsPublicar = { publicar?: typeof publicarListaLab; clf?: DepsClfLabs };

const NO_PERMITIDO = { ok: false, motivo: "NO_PERMITIDO" } as const;

/** La misma regla que aplica CLF (`AAAA-MM`, mes 01 a 12): mejor avisarlo acá con un texto claro. */
const VIGENCIA_VALIDA = /^\d{4}-(0[1-9]|1[0-2])$/;

export async function publicarParaTodos(
  workspaceId: string,
  listaId: string,
  user: Pick<AuthUser, "id" | "globalRole">,
  opciones: OpcionesPublicar = {},
  deps: DepsPublicar = {},
): Promise<ResultadoPublicarParaTodos> {
  if (user.globalRole !== "SUPER_ADMIN") return NO_PERMITIDO;

  const lista = await prisma.fotofficeListaProveedor.findFirst({
    where: { id: listaId, workspaceId, origen: "PRIVADA", estado: { in: ["BORRADOR", "APLICADA"] } },
    select: {
      vigencia: true,
      nombreArchivo: true,
      proveedor: { select: { labId: true } },
      items: {
        orderBy: { fila: "asc" },
        select: {
          fila: true, tipo: true, categoria: true, producto: true, modelo: true, medida: true, variante: true,
          cantidadMinima: true, unidad: true, costoArs: true, codigoProveedor: true, notas: true, clave: true,
        },
      },
    },
  });
  const labId = lista?.proveedor.labId;
  if (!lista || labId == null) return NO_PERMITIDO;
  if (!VIGENCIA_VALIDA.test(lista.vigencia)) {
    return {
      ok: false,
      motivo: "ERROR",
      error: `La vigencia de la lista («${lista.vigencia}») no es un mes válido: tiene que ser año y mes, del 01 al 12 (por ejemplo 2026-12).`,
    };
  }

  const renglones: Omit<RenglonLista, "proveedor" | "vigencia">[] = lista.items.map((i) => ({
    fila: i.fila,
    tipo: i.tipo as RenglonLista["tipo"],
    categoria: i.categoria,
    producto: i.producto,
    modelo: i.modelo,
    medida: i.medida,
    variante: i.variante,
    cantidadMinima: i.cantidadMinima,
    unidad: i.unidad,
    costoMinor: decimalArsToMinor(i.costoArs),
    codigoProveedor: i.codigoProveedor,
    notas: i.notas,
    clave: i.clave,
  }));

  const r = await (deps.publicar ?? publicarListaLab)(
    labId,
    {
      vigencia: lista.vigencia,
      nombreArchivo: lista.nombreArchivo,
      renglones,
      ...(opciones.uniones ? { uniones: opciones.uniones } : {}),
      ...(opciones.confirmarCaida ? { confirmarCaida: true } : {}),
      cargadaPorUserId: user.id,
    },
    deps.clf,
  );
  if (r.ok) {
    // Con condición: si en el medio dejó de ser privada, no se pisa.
    await prisma.fotofficeListaProveedor.updateMany({
      where: { id: listaId, workspaceId, origen: "PRIVADA" },
      data: { origen: "PUBLICADA" },
    });
  }
  return r;
}
