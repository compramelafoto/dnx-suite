import PantallaPedidos from "@/components/fotografo/escolar/PantallaPedidos";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

/**
 * Con `?pedido=<clave>` es la ficha de un pedido escolar: la abre «Ver pedido» desde Pedidos
 * escolares, en otra pestaña. Sin pedido queda el tablero por columnas, que ya no tiene botón
 * en Pedidos escolares. El panel la muestra sin menú lateral (ver FotografoLayoutClient).
 */
export default async function PantallaPedidosEscolaresPage({ searchParams }: Props) {
  const sp = await searchParams;
  const pedido = Array.isArray(sp.pedido) ? sp.pedido[0] : sp.pedido;
  return <PantallaPedidos pedido={pedido?.trim() || undefined} />;
}
