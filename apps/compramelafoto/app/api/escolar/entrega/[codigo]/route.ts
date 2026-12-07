/** Dirección vieja del QR de entrega: delega en la API única `/api/e/[codigo]` (los sobres ya impresos siguen andando). */
export { POST } from "@/app/api/e/[codigo]/route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
