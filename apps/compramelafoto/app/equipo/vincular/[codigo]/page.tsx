import VincularDesdeEnlace from "./VincularDesdeEnlace";

/**
 * Enlace del QR de vinculación abierto fuera del lector de la app (por ejemplo, con la cámara común).
 * El código se canjea desde el navegador, nunca al renderizar: los que abren enlaces solos no lo gastan.
 */
export default async function VincularPage({ params }: { params: Promise<{ codigo: string }> }) {
  const { codigo } = await params;
  return <VincularDesdeEnlace codigo={codigo} />;
}
