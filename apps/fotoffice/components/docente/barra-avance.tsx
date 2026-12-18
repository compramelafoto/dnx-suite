/** Barra de avance (por ejemplo, «clase 4 de 12») con su leyenda debajo. */
export function BarraAvance({ actual, total, leyenda }: { actual: number; total: number; leyenda: string }) {
  const porcentaje = total > 0 ? Math.min(100, Math.max(0, (actual / total) * 100)) : 0;
  return (
    <div>
      <div
        role="progressbar"
        aria-valuenow={Math.min(Math.max(actual, 0), total)}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-label={leyenda}
        className="h-2 overflow-hidden rounded-full bg-[var(--doc-barra)]"
      >
        <div
          className="h-2 rounded-full bg-[var(--doc-primario-claro)] transition-[width] duration-200 motion-reduce:transition-none"
          style={{ width: `${porcentaje}%` }}
        />
      </div>
      <p className="mt-1.5 text-[12.5px] text-[var(--doc-texto-2)]">{leyenda}</p>
    </div>
  );
}
