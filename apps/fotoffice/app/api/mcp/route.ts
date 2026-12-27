import { preflight } from "@/lib/conector/config";
import { atender, metodoNoPermitido } from "@/lib/conector/server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** El conector de FOTOFFICE para Claude (diseño 2026-12-27 §7). */
export function POST(request: Request) {
  return atender(request);
}

export function OPTIONS() {
  return preflight();
}

export function GET() {
  return metodoNoPermitido();
}

export function DELETE() {
  return metodoNoPermitido();
}
