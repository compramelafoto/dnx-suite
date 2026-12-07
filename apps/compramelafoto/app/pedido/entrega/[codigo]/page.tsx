import { permanentRedirect } from "next/navigation";

/** Dirección vieja del QR del sobre de un pedido común: los sobres ya impresos siguen andando en `/q/<codigo>`. */
export default async function PedidoEntregaPage({ params }: { params: Promise<{ codigo: string }> }) {
  const { codigo } = await params;
  permanentRedirect(`/q/${encodeURIComponent(codigo)}`);
}
