import { formatMinorArs } from "@/lib/membership/money";
import { ETIQUETA_TIPO, type MovimientoVista } from "@/lib/cuentas/servidor";

/** Piezas que comparten Equipo → Cuentas (dueño) y Mi cuenta (la persona). Sin acciones. */

const fechaAR = new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Buenos_Aires", day: "2-digit", month: "2-digit", year: "numeric" });

export function fechaCorta(d: Date): string {
  return fechaAR.format(d);
}

/** "a pagar": positivo = el estudio le tiene que entregar. */
export function textoAPagar(minor: number): string {
  if (minor > 0) return `El estudio le tiene que entregar ${formatMinorArs(minor)}`;
  if (minor < 0) return `Se le adelantaron ${formatMinorArs(-minor)} de más`;
  return "Al día: no hay nada para entregar";
}

/** "deuda": positivo = el estudio le debe; negativo = la persona le debe al estudio. */
export function textoDeuda(minor: number): string {
  if (minor > 0) return `El estudio le debe ${formatMinorArs(minor)}: cobra el 100 % de cada trabajo hasta saldarla`;
  if (minor < 0) return `Debe al estudio ${formatMinorArs(-minor)}: el estudio retiene su parte hasta saldarla`;
  return "Sin deuda pactada";
}

export function SaldosCuenta({ aPagarMinor, deudaMinor, mostrarDeuda }: { aPagarMinor: number; deudaMinor: number; mostrarDeuda: boolean }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="fo-card p-4">
        <p className="text-xs uppercase tracking-wide text-[var(--fo-text-muted)]">Saldo a pagar</p>
        <p className={`mt-1 text-2xl font-semibold ${aPagarMinor < 0 ? "text-[var(--fo-danger)]" : ""}`}>{formatMinorArs(aPagarMinor)}</p>
        <p className="mt-1 text-sm text-[var(--fo-text-muted)]">{textoAPagar(aPagarMinor)}</p>
      </div>
      {mostrarDeuda ? (
        <div className="fo-card p-4">
          <p className="text-xs uppercase tracking-wide text-[var(--fo-text-muted)]">Deuda pactada</p>
          <p className="mt-1 text-2xl font-semibold">{formatMinorArs(deudaMinor)}</p>
          <p className="mt-1 text-sm text-[var(--fo-text-muted)]">{textoDeuda(deudaMinor)}</p>
        </div>
      ) : null}
    </div>
  );
}

function Importe({ minor }: { minor: number }) {
  if (minor === 0) return <span className="text-[var(--fo-text-muted)]">—</span>;
  return <span className={minor < 0 ? "text-[var(--fo-danger)]" : ""}>{minor > 0 ? "+" : "−"}{formatMinorArs(Math.abs(minor))}</span>;
}

export function TablaMovimientos({
  movimientos,
  mostrarDeuda,
  acciones,
}: {
  movimientos: readonly MovimientoVista[];
  mostrarDeuda: boolean;
  acciones?: (m: MovimientoVista) => React.ReactNode;
}) {
  if (movimientos.length === 0) return <p className="fo-card p-4 text-sm text-[var(--fo-text-muted)]">Todavía no hay movimientos.</p>;
  return (
    <div className="fo-card overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs uppercase tracking-wide text-[var(--fo-text-muted)]">
            <th className="p-3">Fecha</th>
            <th className="p-3">Tipo</th>
            <th className="p-3">Detalle</th>
            <th className="p-3 text-right">A pagar</th>
            {mostrarDeuda ? <th className="p-3 text-right">Deuda</th> : null}
            {acciones ? <th className="p-3" /> : null}
          </tr>
        </thead>
        <tbody>
          {movimientos.map((m) => (
            <tr key={m.id} className={`border-t border-[var(--fo-border)] ${m.anulado ? "opacity-50 line-through" : ""}`}>
              <td className="whitespace-nowrap p-3">{fechaCorta(m.fecha)}</td>
              <td className={`whitespace-nowrap p-3 ${m.tipo === "CORRECCION" ? "text-[var(--fo-danger)]" : ""}`}>{ETIQUETA_TIPO[m.tipo]}</td>
              <td className="p-3">{m.descripcion}</td>
              <td className="whitespace-nowrap p-3 text-right">
                <Importe minor={m.aPagarMinor} />
              </td>
              {mostrarDeuda ? (
                <td className="whitespace-nowrap p-3 text-right">
                  <Importe minor={m.deudaMinor} />
                </td>
              ) : null}
              {acciones ? <td className="p-3">{acciones(m)}</td> : null}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
