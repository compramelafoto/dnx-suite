import { abrirArchivoDeVersion } from "../../../../_componentes/abrir-archivo";

export async function GET(_req: Request, { params }: { params: Promise<{ token: string; n: string }> }) {
  const { token, n } = await params;
  return abrirArchivoDeVersion({ token }, n);
}
