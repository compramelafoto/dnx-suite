import { checkWompiReturn, type WompiReturnState } from "@/lib/international/intl-wompi-confirm";
import WompiReturnClient from "./WompiReturnClient";

export const dynamic = "force-dynamic";

function first(v: string | string[] | undefined): string {
  return (Array.isArray(v) ? v[0] : v) ?? "";
}

/**
 * Vuelta del comprador desde el Web Checkout de Wompi: `?orderId=<pedido>&id=<transacción>`
 * (el `id` lo agrega Wompi). Se confirma acá mismo y, si el banco todavía no confirmó, la
 * página consulta sola cada 5 s.
 */
export default async function WompiRetornoPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const query = await searchParams;
  const orderId = Number(first(query.orderId));
  const transactionId = first(query.id);
  let state: WompiReturnState = "FAILED";
  if (transactionId) {
    try {
      ({ state } = await checkWompiReturn(orderId, transactionId));
    } catch (err) {
      console.error("[intl-wompi] no se pudo confirmar la vuelta", {
        orderId,
        err: err instanceof Error ? err.message : String(err),
      });
      state = "PENDING";
    }
  }
  return (
    <WompiReturnClient
      initialState={state}
      orderId={Number.isInteger(orderId) && orderId > 0 ? orderId : null}
      transactionId={transactionId}
    />
  );
}
