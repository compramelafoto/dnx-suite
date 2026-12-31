import type { ReactNode } from "react";
import { porcentajeDeGanancia, type DineroDelEvento, type LineaDinero, type TonoDinero } from "@/lib/informes/por-evento";
import { pesosPedido } from "@/lib/pedidos/pantalla";

const TONO: Record<TonoDinero, string> = {
  ok: "text-[var(--fo-success)]",
  atrasado: "text-[var(--fo-danger)]",
  pendiente: "text-[var(--fo-muted)]",
  neutro: "text-[var(--fo-muted)]",
};

function Columna({ titulo, total, lineas, vacio, pie, clase }: { titulo: string; total: string; lineas: LineaDinero[]; vacio: string; pie?: ReactNode; clase: string }) {
  return (
    <div className="min-w-0 space-y-1">
      <p className={`flex items-baseline justify-between gap-2 text-sm font-semibold ${clase}`}>
        <span>{titulo}</span>
        <span className="tabular-nums">{total}</span>
      </p>
      {lineas.length === 0 ? (
        <p className="text-sm text-[var(--fo-muted)]">{vacio}</p>
      ) : (
        <ul className="divide-y divide-[var(--fo-border)] text-sm">
          {lineas.map((l) => (
            <li key={l.clave} className="flex flex-wrap items-baseline justify-between gap-x-3 py-1">
              <span className="min-w-0">{l.texto}</span>
              <span className="text-right tabular-nums">
                {pesosPedido(l.importe)} <span className={`text-xs ${TONO[l.tono]}`}>· {l.detalle}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      {pie ? <div className="flex flex-wrap gap-2 pt-1">{pie}</div> : null}
    </div>
  );
}

/**
 * Lo que entra (cuotas) y lo que sale (cuentas a pagar) de un evento, con la ganancia. Es el mismo
 * bloque en Finanzas › Por evento y en la ficha del pedido. Sólo lo monta quien puede ver costos.
 * `pieEntra` y `pieSale`: botones o enlaces que arma quien lo usa (según sus permisos).
 */
export function EntraYSale({ dinero, pieEntra, pieSale, angosto = false }: { dinero: DineroDelEvento; pieEntra?: ReactNode; pieSale?: ReactNode; angosto?: boolean }) {
  const pct = porcentajeDeGanancia(dinero.gananciaPrevista, dinero.vendido);
  const negativa = dinero.gananciaPrevista < 0;
  return (
    <div className="space-y-3">
      <div className={`grid gap-4 ${angosto ? "" : "md:grid-cols-2"}`}>
        <Columna
          titulo="Entra"
          total={pesosPedido(dinero.vendido)}
          lineas={dinero.entra}
          vacio="Sin cuotas cargadas."
          pie={pieEntra}
          clase="text-[var(--fo-success)]"
        />
        <Columna
          titulo="Sale"
          total={pesosPedido(dinero.costos)}
          lineas={dinero.sale}
          vacio="Sin costos cargados: la ganancia es todo lo vendido."
          pie={pieSale}
          clase="text-[var(--fo-warning)]"
        />
      </div>
      <div
        className={`flex flex-wrap items-baseline justify-between gap-2 rounded-lg px-3 py-2 text-sm ${
          negativa ? "bg-[var(--fo-danger-soft)] text-[var(--fo-danger)]" : "bg-[var(--fo-success-soft)] text-[var(--fo-success)]"
        }`}
      >
        <span className="font-semibold">
          {negativa ? "Pérdida prevista" : "Ganancia prevista"}: {pesosPedido(Math.abs(dinero.gananciaPrevista))}
          {pct !== null && !negativa ? <span className="font-normal"> ({pct}% de lo vendido)</span> : null}
        </span>
        <span className="text-xs">
          Hasta hoy: cobrado {pesosPedido(dinero.cobrado)} − pagado {pesosPedido(dinero.pagado)} = {pesosPedido(dinero.gananciaHastaHoy)}
        </span>
      </div>
    </div>
  );
}
