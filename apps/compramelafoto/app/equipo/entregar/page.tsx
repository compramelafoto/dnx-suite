import type { Metadata } from "next";
import EntregaRapida from "./EntregaRapida";

export const metadata: Metadata = { title: "Entregar pedidos" };

/** Lector de QR para entregar muchos sobres seguidos con la sesión del fotógrafo. */
export default function EntregarPage() {
  return <EntregaRapida />;
}
