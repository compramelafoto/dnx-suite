import { abrirArchivoDeVersion } from "../../../_componentes/abrir-archivo";

export async function GET(_req: Request, { params }: { params: Promise<{ vid: string; n: string }> }) {
  const { vid, n } = await params;
  return abrirArchivoDeVersion({ id: vid }, n);
}
