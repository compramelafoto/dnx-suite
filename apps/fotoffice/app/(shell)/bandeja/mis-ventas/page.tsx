import Link from "next/link";
import { requireBandeja } from "@/lib/bandeja/pagina";
import { mesVecino } from "@/lib/bandeja/ventas/mis-ventas";
import { leerMisVentas } from "@/lib/bandeja/ventas/mis-ventas-servidor";
import { pesosPedido } from "@/lib/pedidos/pantalla";

export const dynamic = "force-dynamic";

const nombreDelMes = new Intl.DateTimeFormat("es-AR", { timeZone: "UTC", month: "long", year: "numeric" });

/** «diciembre de 2026» a partir de `AAAA-MM`. */
function etiquetaDelMes(mes: string): string {
  const [anio, numero] = mes.split("-").map(Number) as [number, number];
  return nombreDelMes.format(new Date(Date.UTC(anio, numero - 1, 15)));
}

const pesos = (minor: number) => pesosPedido(minor / 100);

/**
 * Mis ventas (spec 2026-12-21-bandeja-ventas-eventos-design.md §7): por mes, las consultas de eventos
 * tomadas de Disponibles, las que volvieron solas por no escribirle al cliente en 24 h, los pedidos
 * señados, el total vendido y la comisión. Cada persona ve su fila; dueño y administradores, todo el equipo.
 */
export default async function MisVentasPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { ctx } = await requireBandeja();
  const params = await searchParams;
  const mesCrudo = Array.isArray(params.mes) ? params.mes[0] : params.mes;
  const datos = await leerMisVentas(ctx, mesCrudo);
  if (!datos) return null;
  const { mes, todos, pct, filas } = datos;
  const total = filas.reduce(
    (t, f) => ({ tomadas: t.tomadas + f.tomadas, liberadas: t.liberadas + f.liberadas, senadas: t.senadas + f.senadas, vendidoMinor: t.vendidoMinor + f.vendidoMinor, comisionMinor: t.comisionMinor + f.comisionMinor }),
    { tomadas: 0, liberadas: 0, senadas: 0, vendidoMinor: 0, comisionMinor: 0 },
  );
  const celda = "px-3 py-2 text-right tabular-nums";
  const cabecera = "px-3 py-2 text-right font-medium";

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href="/bandeja" className="text-sm text-[var(--fo-accent)] hover:underline">
            ← Bandeja
          </Link>
          <h1 className="text-xl font-semibold text-[var(--fo-text)]">{todos ? "Ventas de eventos del equipo" : "Mis ventas"}</h1>
        </div>
        <nav aria-label="Mes" className="flex items-center gap-2">
          <Link href={`/bandeja/mis-ventas?mes=${mesVecino(mes, -1)}`} className="fo-btn fo-btn-secondary px-2 text-sm" aria-label="Mes anterior">
            ←
          </Link>
          <span className="min-w-[10rem] text-center text-sm font-medium capitalize text-[var(--fo-text)]">{etiquetaDelMes(mes)}</span>
          <Link href={`/bandeja/mis-ventas?mes=${mesVecino(mes, 1)}`} className="fo-btn fo-btn-secondary px-2 text-sm" aria-label="Mes siguiente">
            →
          </Link>
        </nav>
      </div>

      <div className="overflow-x-auto rounded-[var(--fo-radius)] border border-[var(--fo-border)] bg-[var(--fo-surface)]">
        <table className="w-full text-sm">
          <caption className="sr-only">
            {todos ? "Ventas de eventos de cada persona" : "Tus ventas de eventos"} en {etiquetaDelMes(mes)}
          </caption>
          <thead className="border-b border-[var(--fo-border)] text-[var(--fo-muted)]">
            <tr>
              {todos ? (
                <th scope="col" className="px-3 py-2 text-left font-medium">
                  Persona
                </th>
              ) : null}
              <th scope="col" className={cabecera}>
                Tomadas
              </th>
              <th scope="col" className={cabecera} title="Volvieron solas a Disponibles porque no le escribió al cliente en 24 h">
                Liberadas por 24 h
              </th>
              <th scope="col" className={cabecera}>
                Señadas
              </th>
              <th scope="col" className={cabecera}>
                Total vendido
              </th>
              <th scope="col" className={cabecera}>
                Comisión ({pct} %)
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--fo-border)] text-[var(--fo-text)]">
            {filas.map((f) => (
              <tr key={f.userId}>
                {todos ? (
                  <th scope="row" className="px-3 py-2 text-left font-medium">
                    {f.nombre}
                    {f.userId === ctx.userId ? <span className="text-[var(--fo-muted)]"> (vos)</span> : null}
                  </th>
                ) : null}
                <td className={celda}>{f.tomadas}</td>
                <td className={celda}>{f.liberadas}</td>
                <td className={celda}>{f.senadas}</td>
                <td className={celda}>{pesos(f.vendidoMinor)}</td>
                <td className={`${celda} font-semibold`}>{pesos(f.comisionMinor)}</td>
              </tr>
            ))}
          </tbody>
          {todos && filas.length > 1 ? (
            <tfoot className="border-t border-[var(--fo-border)] font-semibold text-[var(--fo-text)]">
              <tr>
                <th scope="row" className="px-3 py-2 text-left">
                  Total
                </th>
                <td className={celda}>{total.tomadas}</td>
                <td className={celda}>{total.liberadas}</td>
                <td className={celda}>{total.senadas}</td>
                <td className={celda}>{pesos(total.vendidoMinor)}</td>
                <td className={celda}>{pesos(total.comisionMinor)}</td>
              </tr>
            </tfoot>
          ) : null}
        </table>
      </div>

      <p className="text-sm text-[var(--fo-muted)]">
        Una consulta cuenta como señada el mes en que entró el primer pago del pedido. La comisión es el {pct} % del total del contrato y se
        anota en la cuenta corriente de quien vendió, si tiene una; si el pedido se cancela, deja de contar.
      </p>
    </div>
  );
}
