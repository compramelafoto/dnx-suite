import { prisma } from "@repo/db";
import { notFound, redirect } from "next/navigation";
import { responsableVigente } from "@/lib/agentes/canal";
import { resumenContado, tipoDeRenglon, unidadDeStock } from "@/lib/agentes/stock/conteo-formulario";
import { pendientesDeRecibir } from "@/lib/agentes/stock/conteo-servidor";
import { contextoDeMiDia, miDiaEncendido } from "@/lib/mi-dia/acceso";
import { textoDelTope } from "@/lib/turnos/trabajo-puro";
import { ConteoCliente } from "./ConteoCliente";

export const dynamic = "force-dynamic";

/** El conteo semanal de stock: lo carga la responsable de Stock; el resto del equipo lo mira. */
export default async function ConteoPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await contextoDeMiDia();
  if (!ctx || !(await miDiaEncendido(ctx.workspaceId))) redirect("/dashboard");
  const { workspaceId } = ctx;
  const conteo = await prisma.fotofficeConteoStock.findFirst({
    where: { id, workspaceId },
    select: { id: true, semana: true, estado: true },
  });
  if (!conteo) notFound();

  const renglones = await prisma.fotofficeConteoStockRenglon.findMany({
    where: { conteoId: conteo.id },
    select: { id: true, productId: true, contado: true, detalle: true },
    orderBy: { orden: "asc" },
  });
  const productIds = renglones.map((r) => r.productId);
  const hecho = conteo.estado === "HECHO";
  const [pendientes, responsable] = await Promise.all([hecho ? [] : pendientesDeRecibir(workspaceId), responsableVigente(workspaceId, "STOCK")]);
  // Las compras pedidas pueden ser de productos que no se cuentan esta semana.
  const idsInsumos = [...new Set([...productIds, ...pendientes.map((p) => p.productId)])];
  const [productos, insumos] = await Promise.all([
    prisma.product.findMany({ where: { workspaceId, id: { in: productIds } }, select: { id: true, name: true } }),
    prisma.fotofficeInsumo.findMany({ where: { workspaceId, productId: { in: idsInsumos } }, select: { productId: true, unidad: true, unidadesPorCompra: true } }),
  ]);
  const nombre = new Map(productos.map((p) => [p.id, p.name]));
  const insumoDe = new Map(insumos.map((i) => [i.productId, i]));
  // `semana` es una fecha sin hora (medianoche UTC): se escribe tal cual, sin pasarla de zona.
  const dia = textoDelTope(conteo.semana.toISOString().slice(0, 10)).replace(",", "");

  return (
    <ConteoCliente
      conteoId={conteo.id}
      titulo={`Contar stock · ${dia}`}
      puedeCargar={ctx.esAdmin || (responsable !== null && responsable === ctx.userId)}
      renglones={renglones.map((r) => {
        const n = nombre.get(r.productId) ?? "";
        return { id: r.id, nombre: n, ...tipoDeRenglon(n, insumoDe.get(r.productId)?.unidadesPorCompra ?? null) };
      })}
      pendientes={pendientes.map((p) => ({
        id: p.id,
        nombre: p.nombre,
        cantidad: p.cantidad,
        proveedorNombre: p.proveedorNombre,
        unidad: unidadDeStock(p.nombre, insumoDe.get(p.productId)?.unidad ?? null),
        porPaquete: insumoDe.get(p.productId)?.unidadesPorCompra ?? null,
      }))}
      contado={
        hecho
          ? renglones.map((r) => ({ id: r.id, nombre: nombre.get(r.productId) ?? "", resumen: resumenContado(r.contado, r.detalle) }))
          : null
      }
    />
  );
}
