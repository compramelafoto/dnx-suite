type Tono = "verde" | "ambar" | "coral";

const COLORES: Record<Tono, string> = {
  verde: "text-[var(--doc-primario)]",
  ambar: "text-[var(--doc-aviso)]",
  coral: "text-[var(--doc-tp)]",
};

/** Fila de números grandes de color con su leyenda (3 por fila en pantallas anchas). */
export function Resumen({ items }: { items: { valor: string; leyenda: string; tono: Tono }[] }) {
  return (
    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
      {items.map((item) => (
        <div
          key={item.leyenda}
          className="rounded-2xl border border-[var(--doc-borde)] bg-[var(--doc-superficie)] px-3.5 py-3"
        >
          <b className={`block text-[22px] leading-tight ${COLORES[item.tono]}`}>{item.valor}</b>
          <span className="text-xs text-[var(--doc-texto-2)]">{item.leyenda}</span>
        </div>
      ))}
    </div>
  );
}
