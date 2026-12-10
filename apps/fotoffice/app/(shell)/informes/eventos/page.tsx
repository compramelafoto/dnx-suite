import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { EntraYSale } from "@/components/finanzas/entra-y-sale";
import { RecordarPorWhatsapp } from "@/components/finanzas/recordar-whatsapp";
import { puedeEnContexto } from "@/lib/access/policy";
import { requireInformes } from "@/lib/informes/acceso";
import { MAX_EVENTOS, cargarPorEvento } from "@/lib/informes/por-evento-datos";
import { diaYMes, porcentajeDeGanancia, totalesPorEvento, vistaPorEvento, type VistaPorEvento } from "@/lib/informes/por-evento";
import { mesDeDia, sumarMeses } from "@/lib/informes/periodos";
import { nombreDeMes, primero } from "@/lib/informes/url";
import { hoyEnBuenosAires } from "@/lib/listado/periodos";
import { ORDERS_MODULE_KEY } from "@/lib/pedidos/acceso";
import { pesosPedido } from "@/lib/pedidos/pantalla";

export const dynamic = "force-dynamic";

const MES_VALIDO = /^\d{4}-(0[1-9]|1[0-2])$/;

function direccion(vista: VistaPorEvento, mes: string, todo = false): string {
  return `/informes/eventos?${new URLSearchParams(vista === "mes" ? { mes } : todo ? { vista, todo: "1" } : { vista }).toString()}`;
}

function Tarjeta({ titulo, valor, ayuda, tono }: { titulo: string; valor: string; ayuda?: string; tono?: "peligro" | "bien" }) {
  const color =
    tono === "peligro"
      ? "bg-[var(--fo-danger-soft)] text-[var(--fo-danger)]"
      : tono === "bien"
        ? "bg-[var(--fo-success-soft)] text-[var(--fo-success)]"
        : "bg-[var(--fo-surface-hover)]";
  return (
    <div className={`min-w-0 rounded-lg px-3 py-2 ${color}`}>
      <p className="text-xs opacity-80">{titulo}</p>
      <p className="truncate text-lg font-semibold tabular-nums">{valor}</p>
      {ayuda ? <p className="text-xs opacity-80">{ayuda}</p> : null}
    </div>
  );
}

/**
 * Finanzas › Por evento: cada evento con lo vendido, los costos, la ganancia y lo que falta cobrar
 * y pagar. Cada fila se abre ahí mismo con lo que entra y lo que sale. Página de servidor: los
 * importes no viajan al navegador más allá de lo que se dibuja.
 */
export default async function PorEventoPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { ctx } = await requireInformes();
  const sp = await searchParams;
  const hoy = hoyEnBuenosAires();
  const vista = vistaPorEvento(primero(sp.vista));
  const pedido = primero(sp.mes);
  const mes = pedido && MES_VALIDO.test(pedido) ? pedido : mesDeDia(hoy);
  const todo = primero(sp.todo) === "1";
  const { filas, demasiados, anteriores } = await cargarPorEvento(ctx, { vista, mes, hoy, todo });
  const t = totalesPorEvento(filas.map((f) => f.dinero));
  const pct = porcentajeDeGanancia(t.gananciaPrevista, t.vendido);
  const vePedidos = puedeEnContexto(ctx, "ver", ORDERS_MODULE_KEY);
  const gestionaPedidos = puedeEnContexto(ctx, "operar", ORDERS_MODULE_KEY);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Por evento"
        description="Lo que entra y lo que sale de cada evento: lo vendido, los costos, la ganancia y lo que falta cobrar y pagar. Tocá un evento para ver el detalle."
      />

      <div className="flex flex-wrap items-center gap-2">
        <nav aria-label="Vista" className="flex flex-wrap gap-2">
          <Link href={direccion("mes", mes)} aria-current={vista === "mes" ? "true" : undefined} className={`fo-btn min-h-9 text-sm ${vista === "mes" ? "fo-btn-primary" : "fo-btn-ghost"}`}>
            Por mes
          </Link>
          <Link
            href={direccion("pendientes", mes)}
            aria-current={vista === "pendientes" ? "true" : undefined}
            className={`fo-btn min-h-9 text-sm ${vista === "pendientes" ? "fo-btn-primary" : "fo-btn-ghost"}`}
          >
            Con algo por cobrar o pagar
          </Link>
        </nav>
        {vista === "mes" ? (
          <div className="ml-auto flex items-center gap-1">
            <Link href={direccion("mes", sumarMeses(mes, -1))} className="fo-btn fo-btn-ghost min-h-9 px-2" aria-label="Mes anterior">
              <ChevronLeft className="size-4" aria-hidden />
            </Link>
            <span className="min-w-36 text-center text-sm font-medium first-letter:uppercase">{nombreDeMes(mes)}</span>
            <Link href={direccion("mes", sumarMeses(mes, 1))} className="fo-btn fo-btn-ghost min-h-9 px-2" aria-label="Mes siguiente">
              <ChevronRight className="size-4" aria-hidden />
            </Link>
          </div>
        ) : null}
      </div>

      {vista === "pendientes" ? (
        <p className="text-sm text-[var(--fo-muted)]">
          {todo ? (
            <>
              Se ven los de cualquier fecha.{" "}
              <Link href={direccion("pendientes", mes)} className="text-[var(--fo-accent)] hover:underline">
                Ver sólo el último año
              </Link>
            </>
          ) : anteriores > 0 ? (
            <>
              Se ven los eventos del último año. Hay {anteriores} {anteriores === 1 ? "evento anterior" : "eventos anteriores"} con algo pendiente (casi todo
              traído de Alboom).{" "}
              <Link href={direccion("pendientes", mes, true)} className="text-[var(--fo-accent)] hover:underline">
                Verlos también
              </Link>
            </>
          ) : (
            "Se ven los eventos del último año."
          )}
        </p>
      ) : null}

      {demasiados ? <p className="fo-alert-warning">Hay más de {MAX_EVENTOS} eventos: se muestran los primeros. Elegí un mes para verlos todos.</p> : null}

      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <Tarjeta titulo="Vendido" valor={pesosPedido(t.vendido)} ayuda={`cobrado ${pesosPedido(t.cobrado)}`} />
        <Tarjeta titulo="Costos" valor={pesosPedido(t.costos)} ayuda={`pagado ${pesosPedido(t.pagado)}`} />
        <Tarjeta
          titulo={t.gananciaPrevista < 0 ? "Pérdida prevista" : "Ganancia prevista"}
          valor={pesosPedido(Math.abs(t.gananciaPrevista))}
          ayuda={pct !== null && t.gananciaPrevista >= 0 ? `${pct}% de lo vendido` : undefined}
          tono={t.gananciaPrevista < 0 ? "peligro" : "bien"}
        />
        {t.vencidoCobrar > 0 ? (
          <Tarjeta
            titulo="Vencido sin cobrar"
            valor={pesosPedido(t.vencidoCobrar)}
            ayuda={`${t.conVencido} ${t.conVencido === 1 ? "evento" : "eventos"} · falta cobrar ${pesosPedido(t.faltaCobrar)}`}
            tono="peligro"
          />
        ) : (
          <Tarjeta titulo="Falta cobrar" valor={t.faltaCobrar > 0 ? pesosPedido(t.faltaCobrar) : "Nada"} ayuda="nada vencido" />
        )}
      </div>

      {filas.length === 0 ? (
        <div className="fo-card p-6 text-sm text-[var(--fo-muted)]">
          {vista === "mes" ? `No hay eventos en ${nombreDeMes(mes)}.` : "No hay eventos con dinero por cobrar o por pagar."}
        </div>
      ) : (
        <section aria-label="Eventos" className="fo-card divide-y divide-[var(--fo-border)] p-0">
          <div className="hidden grid-cols-[minmax(0,2fr)_repeat(4,minmax(0,1fr))] gap-3 px-4 py-2 text-xs text-[var(--fo-muted)] md:grid">
            <span>Evento</span>
            <span className="text-right">Vendido</span>
            <span className="text-right">Costos</span>
            <span className="text-right">Ganancia</span>
            <span className="text-right">Falta</span>
          </div>
          {filas.map((f) => {
            const d = f.dinero;
            return (
              <details key={f.id} className="group">
                <summary className="grid cursor-pointer list-none grid-cols-2 gap-x-3 gap-y-1 px-4 py-3 hover:bg-[var(--fo-surface-hover)] md:grid-cols-[minmax(0,2fr)_repeat(4,minmax(0,1fr))] [&::-webkit-details-marker]:hidden">
                  <span className="col-span-2 min-w-0 md:col-span-1">
                    <span className="flex items-center gap-1 font-medium">
                      <ChevronRight className="size-4 shrink-0 transition-transform group-open:rotate-90" aria-hidden />
                      <span className="truncate">{f.evento}</span>
                    </span>
                    <span className="block pl-5 text-xs text-[var(--fo-muted)]">
                      {diaYMes(f.fecha)}/{f.fecha.slice(0, 4)} · {f.cliente} · N° {f.numero}
                    </span>
                  </span>
                  <span className="text-sm tabular-nums md:text-right">
                    <span className="text-xs text-[var(--fo-muted)] md:hidden">Vendido </span>
                    {pesosPedido(d.vendido)}
                  </span>
                  <span className="text-sm tabular-nums md:text-right">
                    <span className="text-xs text-[var(--fo-muted)] md:hidden">Costos </span>
                    {pesosPedido(d.costos)}
                  </span>
                  <span className={`text-sm font-medium tabular-nums md:text-right ${d.gananciaPrevista < 0 ? "text-[var(--fo-danger)]" : "text-[var(--fo-success)]"}`}>
                    <span className="text-xs font-normal text-[var(--fo-muted)] md:hidden">Ganancia </span>
                    {pesosPedido(d.gananciaPrevista)}
                  </span>
                  <span className="text-sm tabular-nums md:text-right">
                    {d.faltaCobrar > 0 ? (
                      <span className={`block ${d.vencidoCobrar > 0 ? "text-[var(--fo-danger)]" : ""}`}>cobrar {pesosPedido(d.faltaCobrar)}</span>
                    ) : null}
                    {d.faltaPagar > 0 ? (
                      <span className={`block text-xs ${d.vencidoPagar > 0 ? "text-[var(--fo-danger)]" : "text-[var(--fo-muted)]"}`}>pagar {pesosPedido(d.faltaPagar)}</span>
                    ) : null}
                    {d.faltaCobrar <= 0 && d.faltaPagar <= 0 ? <span className="text-[var(--fo-success)]">Nada</span> : null}
                  </span>
                </summary>
                <div className="bg-[var(--fo-surface-hover)]/40 px-4 pb-4 pt-1">
                  <EntraYSale
                    dinero={d}
                    pieEntra={
                      <>
                        {gestionaPedidos && d.faltaCobrar > 0 ? <RecordarPorWhatsapp pedidoId={f.id} compacto /> : null}
                        {vePedidos ? (
                          <Link href={`/pedidos/${encodeURIComponent(f.id)}#plan`} className="fo-btn fo-btn-secondary text-xs">
                            Abrir el pedido
                          </Link>
                        ) : null}
                      </>
                    }
                    pieSale={
                      vePedidos ? (
                        <Link href={`/pedidos/${encodeURIComponent(f.id)}#costos`} className="fo-btn fo-btn-secondary text-xs">
                          Cargar o pagar costos
                        </Link>
                      ) : null
                    }
                  />
                </div>
              </details>
            );
          })}
        </section>
      )}

      <p className="text-xs text-[var(--fo-muted)]">
        Cuenta como evento cada pedido con fecha de evento, sin cancelar. Los pedidos del mostrador (con fecha de entrega) no aparecen acá.
      </p>
    </div>
  );
}
