import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { RecordarPorWhatsapp } from "@/components/finanzas/recordar-whatsapp";
import { puedeEnContexto } from "@/lib/access/policy";
import { requireInformes } from "@/lib/informes/acceso";
import { armarCronograma, lunesDe, SEMANAS_CRONOGRAMA, type GrupoCronograma } from "@/lib/informes/cronograma";
import { cargarCronograma } from "@/lib/informes/cronograma-datos";
import { sumarDias } from "@/lib/informes/fechas";
import { DIAS_PENDIENTES_RECIENTES, diaYMes } from "@/lib/informes/por-evento";
import { primero } from "@/lib/informes/url";
import { hoyEnBuenosAires } from "@/lib/listado/periodos";
import { ORDERS_MODULE_KEY } from "@/lib/pedidos/acceso";
import { pesosPedido } from "@/lib/pedidos/pantalla";

export const dynamic = "force-dynamic";

function Barra({ valor, maximo, clase }: { valor: number; maximo: number; clase: string }) {
  const ancho = maximo > 0 ? Math.max(valor > 0 ? 3 : 0, Math.round((valor / maximo) * 100)) : 0;
  return (
    <span className="block h-2 w-full rounded bg-[var(--fo-surface-hover)]" aria-hidden>
      <span className={`block h-2 rounded ${clase}`} style={{ width: `${ancho}%` }} />
    </span>
  );
}

function Grupo({ g, maximo, hoy, vePedidos, gestionaPedidos }: { g: GrupoCronograma; maximo: number; hoy: string; vePedidos: boolean; gestionaPedidos: boolean }) {
  const atrasado = g.tipo === "atrasado";
  const vacio = g.cobros.length + g.pagos.length === 0;
  const enlace = (id: string | null, numero: string | null, ancla: string) =>
    id && vePedidos ? (
      <Link href={`/pedidos/${encodeURIComponent(id)}#${ancla}`} className="text-[var(--fo-accent)] hover:underline">
        N° {numero}
      </Link>
    ) : numero ? (
      <span>N° {numero}</span>
    ) : null;
  const pedidosConDeuda = [...new Set(g.cobros.map((c) => c.pedidoId))];
  return (
    <details className="group" open={atrasado || undefined}>
      <summary className="grid cursor-pointer list-none grid-cols-2 items-center gap-x-4 gap-y-1 px-4 py-3 hover:bg-[var(--fo-surface-hover)] md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_8rem] [&::-webkit-details-marker]:hidden">
        <span className={`col-span-2 flex items-center gap-1 font-medium md:col-span-1 ${atrasado ? "text-[var(--fo-danger)]" : ""}`}>
          <ChevronRight className="size-4 shrink-0 transition-transform group-open:rotate-90" aria-hidden />
          {g.titulo}
        </span>
        <span className="space-y-1 text-sm">
          <span className="flex justify-between gap-2">
            <span className="text-xs text-[var(--fo-muted)]">Entra</span>
            <span className="tabular-nums">{pesosPedido(g.entra)}</span>
          </span>
          <Barra valor={g.entra} maximo={maximo} clase={atrasado ? "bg-[var(--fo-danger)]" : "bg-[var(--fo-success)]"} />
        </span>
        <span className="space-y-1 text-sm">
          <span className="flex justify-between gap-2">
            <span className="text-xs text-[var(--fo-muted)]">Sale</span>
            <span className="tabular-nums">{pesosPedido(g.sale)}</span>
          </span>
          <Barra valor={g.sale} maximo={maximo} clase="bg-[var(--fo-warning)]" />
        </span>
        <span className={`col-span-2 text-right text-sm font-semibold tabular-nums md:col-span-1 ${g.neto < 0 ? "text-[var(--fo-danger)]" : ""}`}>
          {g.neto >= 0 ? "+ " : "− "}
          {pesosPedido(Math.abs(g.neto))}
        </span>
      </summary>
      <div className="grid gap-4 px-4 pb-4 md:grid-cols-2">
        {vacio ? <p className="text-sm text-[var(--fo-muted)] md:col-span-2">Nada que cobrar ni pagar en estos días.</p> : null}
        {g.cobros.length > 0 ? (
          <div className="min-w-0">
            <p className="mb-1 text-sm font-semibold text-[var(--fo-success)]">Para cobrar</p>
            <ul className="divide-y divide-[var(--fo-border)] text-sm">
              {g.cobros.map((c) => (
                <li key={c.clave} className="flex flex-wrap items-baseline justify-between gap-x-3 py-1.5">
                  <span className="min-w-0">
                    <span className="font-medium">{c.cliente}</span>
                    <span className="block text-xs text-[var(--fo-muted)]">
                      {[c.evento, c.cuota].filter(Boolean).join(" · ")} · {enlace(c.pedidoId, c.numero, "plan")}
                    </span>
                  </span>
                  <span className="text-right tabular-nums">
                    {pesosPedido(c.importe)}
                    <span className={`block text-xs ${c.fecha < hoy ? "text-[var(--fo-danger)]" : "text-[var(--fo-muted)]"}`}>
                      {c.fecha < hoy ? "venció el" : c.fecha === hoy ? "vence hoy" : "vence el"} {c.fecha === hoy ? "" : diaYMes(c.fecha, hoy)}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
            {gestionaPedidos && atrasado ? (
              <div className="mt-3 space-y-1 border-t border-[var(--fo-border)] pt-2">
                <p className="text-xs font-medium">Recordarles que paguen:</p>
                {pedidosConDeuda.slice(0, 30).map((id) => {
                  const c = g.cobros.find((x) => x.pedidoId === id)!;
                  return (
                    <div key={id} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span>{c.cliente}</span>
                      <RecordarPorWhatsapp pedidoId={id} compacto />
                    </div>
                  );
                })}
              </div>
            ) : null}
          </div>
        ) : null}
        {g.pagos.length > 0 ? (
          <div className="min-w-0">
            <p className="mb-1 text-sm font-semibold text-[var(--fo-warning)]">Para pagar</p>
            <ul className="divide-y divide-[var(--fo-border)] text-sm">
              {g.pagos.map((p) => (
                <li key={p.clave} className="flex flex-wrap items-baseline justify-between gap-x-3 py-1.5">
                  <span className="min-w-0">
                    <span className="font-medium">{p.proveedor ? `${p.concepto} (${p.proveedor})` : p.concepto}</span>
                    <span className="block text-xs text-[var(--fo-muted)]">
                      {p.evento ? `${p.evento} · ` : "Gasto general "}
                      {enlace(p.pedidoId, p.numero, "costos")}
                    </span>
                  </span>
                  <span className="text-right tabular-nums">
                    {pesosPedido(p.importe)}
                    <span className={`block text-xs ${p.fecha !== null && p.fecha < hoy ? "text-[var(--fo-danger)]" : "text-[var(--fo-muted)]"}`}>
                      {p.fecha === null ? "sin fecha" : p.fecha < hoy ? `venció el ${diaYMes(p.fecha, hoy)}` : p.fecha === hoy ? "vence hoy" : `vence el ${diaYMes(p.fecha, hoy)}`}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </details>
  );
}

/**
 * Finanzas › Cronograma: lo que hay que cobrar y pagar, semana por semana, desde lo atrasado hasta
 * dentro de 8 semanas. Cada semana se abre con el detalle. Página de servidor.
 */
export default async function CronogramaPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { ctx } = await requireInformes();
  const todo = primero((await searchParams).todo) === "1";
  const hoy = hoyEnBuenosAires();
  const hasta = sumarDias(lunesDe(hoy), SEMANAS_CRONOGRAMA * 7 - 1);
  const datos = await cargarCronograma(ctx, hoy, hasta);
  const c = armarCronograma(datos, hoy, { desde: todo ? null : sumarDias(hoy, -DIAS_PENDIENTES_RECIENTES) });
  const maximo = Math.max(0, ...c.grupos.flatMap((g) => [g.entra, g.sale]));
  const vePedidos = puedeEnContexto(ctx, "ver", ORDERS_MODULE_KEY);
  const gestionaPedidos = puedeEnContexto(ctx, "operar", ORDERS_MODULE_KEY);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Cronograma"
        description={`Lo que tenés que cobrar y pagar, semana por semana, hasta el ${diaYMes(c.hasta)}/${c.hasta.slice(0, 4)}. Tocá una semana para ver el detalle.`}
      />
      {c.anteriores > 0 ? (
        <p className="text-sm text-[var(--fo-muted)]">
          Lo atrasado muestra el último año. Hay {c.anteriores} {c.anteriores === 1 ? "cobro o pago más viejo" : "cobros y pagos más viejos"} sin
          resolver (casi todo traído de Alboom).{" "}
          <Link href="/informes/cronograma?todo=1" className="text-[var(--fo-accent)] hover:underline">
            Verlos también
          </Link>
        </p>
      ) : todo ? (
        <p className="text-sm text-[var(--fo-muted)]">
          Se ve todo lo atrasado, de cualquier fecha.{" "}
          <Link href="/informes/cronograma" className="text-[var(--fo-accent)] hover:underline">
            Ver sólo el último año
          </Link>
        </p>
      ) : null}
      {datos.demasiados ? <p className="fo-alert-warning">Hay demasiados vencimientos: el cronograma puede estar incompleto.</p> : null}

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <div className="rounded-lg bg-[var(--fo-success-soft)] px-3 py-2 text-[var(--fo-success)]">
          <p className="text-xs">Entra (cobros pendientes)</p>
          <p className="text-lg font-semibold tabular-nums">{pesosPedido(c.totalEntra)}</p>
        </div>
        <div className="rounded-lg bg-[var(--fo-warning-soft)] px-3 py-2 text-[var(--fo-warning)]">
          <p className="text-xs">Sale (pagos pendientes)</p>
          <p className="text-lg font-semibold tabular-nums">{pesosPedido(c.totalSale)}</p>
        </div>
        <div className="rounded-lg bg-[var(--fo-surface-hover)] px-3 py-2">
          <p className="text-xs text-[var(--fo-muted)]">Queda si se cobra y paga todo</p>
          <p className={`text-lg font-semibold tabular-nums ${c.totalEntra - c.totalSale < 0 ? "text-[var(--fo-danger)]" : ""}`}>
            {pesosPedido(c.totalEntra - c.totalSale)}
          </p>
        </div>
      </div>

      <section aria-label="Semanas" className="fo-card divide-y divide-[var(--fo-border)] p-0">
        {c.grupos.map((g) => (
          <Grupo key={g.clave} g={g} maximo={maximo} hoy={hoy} vePedidos={vePedidos} gestionaPedidos={gestionaPedidos} />
        ))}
      </section>

      <p className="text-xs text-[var(--fo-muted)]">
        Entra: las cuotas sin cobrar de los pedidos. Sale: las cuentas a pagar (costos de cada evento y gastos). Para ver cuánto va a haber en Caja día a día, mirá{" "}
        <Link href="/informes/flujo" className="text-[var(--fo-accent)] hover:underline">
          Flujo de caja
        </Link>
        .
      </p>
    </div>
  );
}
