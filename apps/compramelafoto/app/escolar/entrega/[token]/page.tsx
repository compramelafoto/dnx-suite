import { permanentRedirect } from "next/navigation";

/** Dirección vieja del QR del sobre escolar: las etiquetas ya impresas siguen andando en `/e/<código>`. */
export default async function EscolarEntregaFichaPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  permanentRedirect(`/e/${encodeURIComponent(token)}`);
}
