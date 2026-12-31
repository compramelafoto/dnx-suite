import { conectorEncendido, json, metadatosDeAutorizacion, noExiste, preflight } from "@/lib/conector/config";

export const dynamic = "force-dynamic";

export function GET() {
  return conectorEncendido() ? json(metadatosDeAutorizacion()) : noExiste();
}

export function OPTIONS() {
  return preflight();
}
