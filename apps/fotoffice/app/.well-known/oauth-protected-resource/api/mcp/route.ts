import { conectorEncendido, json, metadatosDelRecurso, noExiste, preflight } from "@/lib/conector/config";

export const dynamic = "force-dynamic";

export function GET() {
  return conectorEncendido() ? json(metadatosDelRecurso()) : noExiste();
}

export function OPTIONS() {
  return preflight();
}
