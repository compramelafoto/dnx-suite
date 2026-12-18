type Tono = "verde" | "ambar" | "coral";

const COLORES: Record<Tono, string> = {
  verde: "text-[var(--doc-primario)]",
  ambar: "text-[var(--doc-aviso)]",
  coral: "text-[var(--doc-tp)]",
};

// Columnas según la cantidad: en el celular 2 por fila (1 si hay uno solo), desde sm hasta 3.
function columnas(n: number): string {
  if (n <= 1) return "grid-cols-1";
  if (n === 2) return "grid-cols-2";
  return "grid-cols-2 sm:grid-cols-3";
}

/** Fila de números grandes de color con su leyenda (2 por fila en el celular, hasta 3 desde sm). */
export function Resumen({ items }: { items: { valor: string; leyenda: string; tono: Tono }[] }) {
  return (
    <div className={`grid gap-2.5 ${columnas(items.length)}`}>
      {items.map((item, i) => (
        <div
          key={i}
          className="rounded-2xl border border-[var(--doc-borde)] bg-[var(--doc-superficie)] px-3.5 py-3"
        >
          <b className={`block text-[22px] leading-tight ${COLORES[item.tono]}`}>{item.valor}</b>
          <span className="text-xs text-[var(--doc-texto-2)]">{item.leyenda}</span>
        </div>
      ))}
    </div>
  );
}
