import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@repo/db";
import { PageHeader } from "@/components/page-header";
import { fechaCorta, SaldosCuenta, TablaMovimientos } from "@/components/equipo/cuenta-vista";
import { formatMinorArs } from "@/lib/membership/money";
import { requireEquipo } from "@/lib/equipo/acceso";
import { hoyArgentina } from "@/lib/equipo/fechas";
import { egresosVinculables, leerCuentas, leerMovimientos, sincronizarCuenta } from "@/lib/cuentas/servidor";
import { anotarManualAction, anularManualAction, registrarPagoAction, vincularEgresoAction } from "../actions";

export const dynamic = "force-dynamic";

const MEDIOS: Record<string, string> = { EFECTIVO: "Efectivo", TRANSFERENCIA: "Transferencia", MERCADO_PAGO: "Mercado Pago", OTRO: "Otro" };

export default async function CuentaPersonaPage({ params, searchParams }: { params: Promise<{ userId: string }>; searchParams: Promise<{ error?: string; ok?: string }> }) {
  const ctx = await requireEquipo();
  const { userId: crudo } = await params;
  const sp = await searchParams;
  const userId = Number(crudo);
  if (!Number.isInteger(userId) || userId <= 0) notFound();

  await sincronizarCuenta(ctx.workspaceId, userId);
  const cuenta = (await leerCuentas(ctx.workspaceId)).find((c) => c.userId === userId);
  if (!cuenta) notFound();
  const [movimientos, egresos, cajas] = await Promise.all([
    leerMovimientos(ctx.workspaceId, userId),
    egresosVinculables(ctx.workspaceId),
    prisma.cashAccount.findMany({ where: { workspaceId: ctx.workspaceId, isActive: true }, select: { id: true, name: true, isDefault: true }, orderBy: { name: "asc" } }),
  ]);
  const mostrarDeuda = cuenta.tieneReparto;
  const hoy = hoyArgentina();

  return (
    <div className="space-y-8">
      <PageHeader title={`Cuenta de ${cuenta.nombre}`} description={`Abierta desde el ${fechaCorta(cuenta.abiertaDesde)}. Lo anterior va en el saldo inicial.`} />
      <Link href="/equipo/cuentas" className="fo-btn fo-btn-ghost text-sm">
        ← Todas las cuentas
      </Link>

      {sp.error ? (
        <p className="fo-card p-4 text-sm text-[var(--fo-danger)]" role="alert">
          {sp.error}
        </p>
      ) : null}
      {sp.ok ? (
        <p className="fo-card p-4 text-sm" role="status">
          {sp.ok}
        </p>
      ) : null}

      <SaldosCuenta aPagarMinor={cuenta.aPagarMinor} deudaMinor={cuenta.deudaMinor} mostrarDeuda={mostrarDeuda} />

      <section className="grid gap-4 lg:grid-cols-2">
        <form action={registrarPagoAction} className="fo-card space-y-3 p-4">
          <h2 className="font-semibold">Registrar pago o adelanto</h2>
          <p className="text-xs text-[var(--fo-text-muted)]">Sale de la Caja que elijas como egreso «Sueldos». Si hay que deshacerlo, se anula desde la Caja y acá aparece la corrección.{cuenta.deudaMinor > 0 ? " Si un pago supera el saldo a pagar, lo que sobra baja la deuda pactada; un adelanto no la toca." : ""}</p>
          <input type="hidden" name="userId" value={userId} />
          <div className="flex flex-wrap gap-3">
            <select name="tipo" className="fo-input" defaultValue="PAGO">
              <option value="PAGO">Pago</option>
              <option value="ADELANTO">Adelanto</option>
            </select>
            <input name="monto" inputMode="decimal" placeholder="Importe" className="fo-input w-36" defaultValue={cuenta.aPagarMinor > 0 ? String(cuenta.aPagarMinor / 100) : ""} required />
            <select name="accountId" className="fo-input" defaultValue={cajas.find((c) => c.isDefault)?.id} required>
              {cajas.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <select name="medio" className="fo-input" defaultValue="EFECTIVO">
              {Object.entries(MEDIOS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </div>
          <input name="nota" placeholder="Nota (por ejemplo: semana del 8 al 13/12)" className="fo-input w-full" />
          <button type="submit" className="fo-btn fo-btn-primary text-sm">
            Registrar
          </button>
        </form>

        <form action={anotarManualAction} className="fo-card space-y-3 p-4">
          <h2 className="font-semibold">Saldo inicial o ajuste</h2>
          <input type="hidden" name="userId" value={userId} />
          <div className="flex flex-wrap gap-3">
            <select name="tipo" className="fo-input" defaultValue="SALDO_INICIAL">
              <option value="SALDO_INICIAL">Saldo inicial</option>
              <option value="AJUSTE">Ajuste</option>
            </select>
            <select name="saldo" className="fo-input" defaultValue={mostrarDeuda ? "DEUDA" : "APAGAR"}>
              <option value="APAGAR">En el saldo a pagar</option>
              <option value="DEUDA">En la deuda pactada (se cancela con trabajos del punto)</option>
            </select>
            <select name="aFavor" className="fo-input" defaultValue="PERSONA">
              <option value="PERSONA">El estudio le debe</option>
              <option value="ESTUDIO">Le debe al estudio</option>
            </select>
            <input name="monto" inputMode="decimal" placeholder="Importe" className="fo-input w-36" required />
            <input name="fecha" type="date" defaultValue={hoy} max={hoy} className="fo-input" />
          </div>
          <input name="nota" placeholder="Nota obligatoria: de dónde sale" className="fo-input w-full" required />
          <button type="submit" className="fo-btn fo-btn-secondary text-sm">
            Anotar
          </button>
        </form>
      </section>

      {egresos.length > 0 ? (
        <details className="fo-card p-4">
          <summary className="cursor-pointer font-semibold">Vincular un egreso de «Sueldos» que ya está en la Caja ({egresos.length})</summary>
          <ul className="mt-3 space-y-2">
            {egresos.map((e) => (
              <li key={e.id}>
                <form action={vincularEgresoAction} className="flex flex-wrap items-center gap-3 text-sm">
                  <input type="hidden" name="userId" value={userId} />
                  <input type="hidden" name="cashMovementId" value={e.id} />
                  <span>
                    {fechaCorta(e.fecha)} · {e.caja} · {formatMinorArs(e.montoMinor)} · {e.descripcion}
                  </span>
                  <select name="tipo" className="fo-input" defaultValue="ADELANTO">
                    <option value="ADELANTO">Como adelanto</option>
                    <option value="PAGO">Como pago</option>
                  </select>
                  <button type="submit" className="fo-btn fo-btn-ghost text-sm">
                    Vincular
                  </button>
                </form>
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Movimientos</h2>
        <TablaMovimientos
          movimientos={movimientos}
          mostrarDeuda={mostrarDeuda}
          acciones={(m) =>
            (m.tipo === "SALDO_INICIAL" || m.tipo === "AJUSTE") && !m.anulado ? (
              <form action={anularManualAction} className="flex gap-2">
                <input type="hidden" name="userId" value={userId} />
                <input type="hidden" name="movimientoId" value={m.id} />
                <input name="motivo" placeholder="Motivo" className="fo-input w-28 text-xs" required />
                <button type="submit" className="fo-btn fo-btn-ghost text-xs">
                  Anular
                </button>
              </form>
            ) : null
          }
        />
      </section>
    </div>
  );
}
