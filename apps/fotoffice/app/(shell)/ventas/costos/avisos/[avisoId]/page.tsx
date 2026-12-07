import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { requireSalesAdmin } from "@/lib/sales/access";
import { leerAviso } from "@/lib/labs-compartidos/avisos";
import { AvisoLab } from "./aviso-lab";

export const dynamic = "force-dynamic";

export default async function AvisoListaLabPage({ params }: { params: Promise<{ avisoId: string }> }) {
  const { workspace } = await requireSalesAdmin();
  const { avisoId } = await params;
  const aviso = await leerAviso(workspace.id, avisoId);
  if (!aviso) notFound();

  return (
    <div className="space-y-8">
      <PageHeader
        title={aviso.titulo}
        description={
          aviso.resumen.privadaManda
            ? "Tu lista propia es más nueva que la del laboratorio: no cambiamos tus costos ni tus precios de venta."
            : "Los costos ya están al día. Tus precios de venta no cambiaron: elegí cuáles actualizar para mantener tu ganancia."
        }
        actions={
          <Link href="/ventas/costos" className="fo-btn fo-btn-ghost text-sm">
            Volver a costos y márgenes
          </Link>
        }
      />
      <AvisoLab
        avisoId={aviso.id}
        listaId={aviso.listaId}
        estado={aviso.estado}
        proveedor={aviso.resumen.proveedorNombre}
        nuevos={aviso.resumen.nuevos}
        desaparecidos={aviso.resumen.desaparecidos.map((d) => d.nombre)}
        privadaManda={aviso.resumen.privadaManda}
        filas={aviso.filas}
      />
    </div>
  );
}
