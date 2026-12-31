/**
 * Enlace de entrega desconocido, de otra institución o anulado: siempre el mismo mensaje, sin
 * decir cuál de esos casos es. Así nadie averigua probando qué enlaces existieron.
 */
export default function EntregaNoDisponible() {
  return (
    <main className="mx-auto max-w-2xl px-4 py-16 text-center md:px-8">
      <h1 className="text-xl font-semibold">Este enlace no está disponible</h1>
      <p className="mt-3 opacity-80">
        Si necesitás ver las fotos de tu evento, pedile un enlace nuevo a la institución que te lo
        mandó.
      </p>
    </main>
  );
}
