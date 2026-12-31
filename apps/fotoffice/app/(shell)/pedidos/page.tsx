import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { Listado } from "@/components/listado/listado";
import { contextoListadoDePagina } from "@/lib/listado/acceso";
import { ORDERS_MODULE_KEY, puedeGestionarPedidos, veCostosDePedido } from "@/lib/pedidos/acceso";
import { asegurarAjustesPedidosDnx } from "@/lib/pedidos/ajustes";
import { listadoPedidos } from "@/lib/pedidos/listado";
import { requirePedidos } from "@/lib/pedidos/pagina";
import { ATAJOS_PEDIDOS, atajoActivo, hrefDeAtajo } from "@/lib/pedidos/atajos";
import { VISTA_PANEL } from "@/lib/ficha/detalle-en-ficha";
import type { DefinicionListado } from "@/lib/listado/tipos";
import type { FilaListaPedido } from "@/lib/pedidos/listado";
import PedidoPage from "./[id]/page";

const ID_VALIDO = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * La lista con el panel lateral: tocar una fila abre el pedido completo a la derecha (la misma
 * página, con sus guardas y permisos, en `?vista=panel`), sin salir de la lista.
 */
const listadoConPanel: DefinicionListado<FilaListaPedido> = {
  ...listadoPedidos,
  panelDeslizante: { entidad: "pedido" },
  panel: async (_ctx, id) =>
    ID_VALIDO.test(id) ? <PedidoPage params={Promise.resolve({ id })} searchParams={Promise.resolve({ vista: VISTA_PANEL })} /> : null,
};

/** Los filtros de la dirección, para marcar el botón rápido que corresponde. */
function aParams(sp: Record<string, string | string[] | undefined>): URLSearchParams {
  const out = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) {
    const uno = Array.isArray(v) ? v[0] : v;
    if (uno) out.set(k, uno);
  }
  return out;
}

export const dynamic = "force-dynamic";

/**
 * Lista de Pedidos (motor de listas 0.2): número, contacto, evento, estado, total, cobrado, saldo y
 * próximo vencimiento; filtros por estado, con saldo y con cuotas vencidas. Nunca muestra costos.
 * "Nuevo pedido" (con "Gestionar") lleva a elegir el contacto: el alta manual sale de su ficha.
 * "A pagar" (cuentas a pagar a proveedores) sólo para quien ve costos.
 */
export default async function PedidosPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { user, workspace, ctx } = await requirePedidos("ver");
  // DNX Estudio arranca con el recordatorio de cuotas encendido (Entrega B1): la fila nace la primera
  // vez que alguien abre Pedidos o su configuración. Nunca pisa una fila; la tarea diaria no la crea.
  await asegurarAjustesPedidosDnx(workspace.id);
  const ctxListado = await contextoListadoDePagina(user, workspace, ORDERS_MODULE_KEY);
  const sp = await searchParams;
  const activo = atajoActivo(aParams(sp));
  return (
    <div className="space-y-6">
      <PageHeader entidad="pedido"
        title="Pedidos"
        description="Los trabajos confirmados, con su plan de cuotas, lo cobrado y el saldo."
        actions={
          <div className="flex flex-wrap gap-2">
            {/* Informes y "A pagar" son dinero: sólo con `veCostosDePedido`. */}
            {veCostosDePedido(ctx) ? (
              <Link href="/pedidos/informes" className="fo-btn fo-btn-secondary text-sm">
                Informes
              </Link>
            ) : null}
            {/* "A pagar" es dinero de costos: sólo con `veCostosDePedido`. */}
            {veCostosDePedido(ctx) ? (
              <Link href="/pedidos/a-pagar" className="fo-btn fo-btn-secondary text-sm">
                A pagar
              </Link>
            ) : null}
            {puedeGestionarPedidos(ctx) ? (
              <Link href="/pedidos/nuevo" className="fo-btn fo-btn-primary text-sm">
                Nuevo pedido
              </Link>
            ) : null}
          </div>
        }
      />
      {/* Botones rápidos: un toque en lugar de elegir filtros y «Aplicar». */}
      <nav aria-label="Filtros rápidos de pedidos" className="flex flex-wrap gap-2">
        {ATAJOS_PEDIDOS.map((a) => (
          <Link
            key={a.clave}
            href={hrefDeAtajo(a.clave)}
            aria-current={activo === a.clave ? "page" : undefined}
            className={`rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors ${
              activo === a.clave
                ? "border-[var(--fo-accent)] bg-[var(--fo-accent-soft)] text-[var(--fo-accent-hover)]"
                : "border-[var(--fo-border)] bg-[var(--fo-surface)] text-[var(--fo-text)] hover:border-[var(--fo-border-strong)]"
            }`}
          >
            {a.etiqueta}
          </Link>
        ))}
      </nav>
      <Listado def={listadoConPanel} ctx={ctxListado} ruta="/pedidos" searchParams={Promise.resolve(sp)} />
    </div>
  );
}
