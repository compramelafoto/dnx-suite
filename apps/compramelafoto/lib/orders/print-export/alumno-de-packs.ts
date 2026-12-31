import "server-only";
import { prisma } from "@/lib/prisma";
import { alumnoDesdePreCompra, alumnoDesdeRefs, idDePreCompra, type AlumnoDelPedido } from "./alumno-del-pedido";

export type PackConAlumno = { redemptionPaymentRefsJson: unknown; preCompraPaymentRef: string | null };

/**
 * El alumno de cada pack escolar, en el mismo orden en que llegan. Los cobrados por fuera lo traen
 * en el Excel (`redemptionPaymentRefsJson`); los comprados en la tienda, en su pre-compra. Antes
 * sólo se miraba el primer caso: la carpeta de impresión salía con el nombre de la madre o el padre
 * y las copias compradas aparte quedaban fuera de «Pedidos escolares» (30/12/2026).
 */
export async function alumnosDePacks(packs: readonly PackConAlumno[]): Promise<Array<AlumnoDelPedido | null>> {
  const porRefs = packs.map((p) => alumnoDesdeRefs(p.redemptionPaymentRefsJson));
  const ids = [
    ...new Set(packs.map((p, i) => (porRefs[i] ? null : idDePreCompra(p.preCompraPaymentRef))).filter((x): x is number => x != null)),
  ];
  if (ids.length === 0) return porRefs;
  const preCompras = await prisma.preCompraOrder.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      studentFirstName: true,
      studentLastName: true,
      schoolCourse: { select: { name: true, division: true } },
      studentCourseSnapshot: true,
      studentDivisionSnapshot: true,
    },
  });
  const de = new Map(preCompras.map((pc) => [pc.id, alumnoDesdePreCompra(pc)]));
  return packs.map((p, i) => porRefs[i] ?? de.get(idDePreCompra(p.preCompraPaymentRef) ?? 0) ?? null);
}
