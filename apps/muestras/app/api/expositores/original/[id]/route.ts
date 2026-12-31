import { descargarOriginalDeExpositor } from "@/lib/expositores/originales-consultas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** El original en alta de una obra de expositor, para imprimir: quien organiza (o quien lo subió). */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return descargarOriginalDeExpositor(id);
}
