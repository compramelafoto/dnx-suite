import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@repo/db";
import { PageHeader } from "@/components/page-header";
import { requireSalesAdmin } from "@/lib/sales/access";
import { leerLista, vistaPreviaLista } from "@/lib/precios-proveedor/repositorio";
import { listarDirectorio } from "@/lib/labs-compartidos/clf";
import { EmparejarLista } from "./emparejar-lista";
import { PublicarParaTodos } from "./publicar-para-todos";

export const dynamic = "force-dynamic";

export default async function ListaProveedorPage({ params }: { params: Promise<{ listaId: string }> }) {
  const { workspace, user } = await requireSalesAdmin();
  const { listaId } = await params;
  const [lista, vista, productos] = await Promise.all([
    leerLista(workspace.id, listaId),
    vistaPreviaLista(workspace.id, listaId),
    prisma.product.findMany({
      where: { workspaceId: workspace.id, isActive: true },
      orderBy: [{ category: { name: "asc" } }, { name: "asc" }],
      select: { id: true, name: true, preferredProveedorId: true, category: { select: { name: true } } },
    }),
  ]);
  if (!lista) notFound();

  // El botón sólo existe para un super admin, con una lista privada de un proveedor vinculado a un
  // laboratorio cuyo dueño es la plataforma. Si CLF no responde, no se ofrece.
  let puedePublicar = false;
  if (user.globalRole === "SUPER_ADMIN" && lista.origen === "PRIVADA" && lista.estado !== "DESCARTADA") {
    const proveedor = await prisma.fotofficeProveedor.findFirst({ where: { id: lista.proveedorId, workspaceId: workspace.id }, select: { labId: true } });
    if (proveedor?.labId != null) {
      const directorio = await listarDirectorio();
      puedePublicar = !("error" in directorio) && directorio.some((d) => d.id === proveedor.labId && d.duenio === "PLATAFORMA");
    }
  }

  return (
    <div className="space-y-8">
      <PageHeader
        title={`${lista.proveedor} · ${lista.vigencia}`}
        description={
          lista.estado === "BORRADOR"
            ? "Revisá con qué producto va cada renglón, mirá la vista previa y aplicá."
            : lista.estado === "APLICADA"
              ? "Esta lista ya se aplicó. Queda como historial de costos del proveedor."
              : "Esta lista se descartó."
        }
        actions={
          <Link href="/ventas/costos/listas" className="fo-btn fo-btn-ghost text-sm">
            Volver a las listas
          </Link>
        }
      />
      {puedePublicar ? <PublicarParaTodos listaId={lista.id} proveedor={lista.proveedor} /> : null}
      <EmparejarLista
        lista={lista}
        vistaInicial={vista}
        productos={productos.map((p) => ({
          id: p.id,
          name: p.name,
          categoryName: p.category?.name ?? null,
          deEsteProveedor: p.preferredProveedorId === lista.proveedorId,
        }))}
      />
    </div>
  );
}
