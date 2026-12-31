import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { fechaCorta, SaldosCuenta } from "@/components/equipo/cuenta-vista";
import { formatMinorArs } from "@/lib/membership/money";
import { requireEquipo } from "@/lib/equipo/acceso";
import { hoyArgentina } from "@/lib/equipo/fechas";
import { listarMiembros } from "@/lib/equipo/repositorio";
import { leerCuentas, leerRepartos, sincronizarCuentasDelWorkspace } from "@/lib/cuentas/servidor";
import { abrirCuentaAction, guardarRepartoAction } from "./actions";

export const dynamic = "force-dynamic";

/**
 * Cuentas corrientes del equipo: lo que se le debe a cada persona (comisiones, trabajos del punto de
 * recepción, sueldo) menos lo que ya se le pagó. Al abrir, deja todas al día.
 */
export default async function CuentasPage({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string }> }) {
  const ctx = await requireEquipo();
  const params = await searchParams;
  await sincronizarCuentasDelWorkspace(ctx.workspaceId);
  const [cuentas, repartos, miembros] = await Promise.all([leerCuentas(ctx.workspaceId), leerRepartos(ctx.workspaceId), listarMiembros(ctx.workspaceId)]);
  const conCuenta = new Set(cuentas.map((c) => c.userId));
  const sinCuenta = miembros.filter((m) => !conCuenta.has(m.userId));
  const totalAPagar = cuentas.reduce((s, c) => s + Math.max(0, c.aPagarMinor), 0);

  return (
    <div className="space-y-8">
      <PageHeader
        title="Cuentas del equipo"
        description="Lo que se le debe a cada persona: comisiones, trabajos del punto de recepción, pagos y adelantos. Lo anotado no cambia solo: si algo se anula, aparece una corrección."
      />

      {params.error ? (
        <p className="fo-card p-4 text-sm text-[var(--fo-danger)]" role="alert">
          {params.error}
        </p>
      ) : null}
      {params.ok ? (
        <p className="fo-card p-4 text-sm" role="status">
          {params.ok}
        </p>
      ) : null}

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Personas</h2>
        {cuentas.length === 0 ? (
          <p className="fo-card p-4 text-sm text-[var(--fo-text-muted)]">Todavía no hay cuentas abiertas. Abrí la primera abajo.</p>
        ) : (
          <>
            <p className="text-sm text-[var(--fo-text-muted)]">Para entregar en total: {formatMinorArs(totalAPagar)}</p>
            <ul className="grid gap-3 md:grid-cols-2">
              {cuentas.map((c) => (
                <li key={c.userId}>
                  <Link href={`/equipo/cuentas/${c.userId}`} className="fo-card block space-y-3 p-4 hover:border-[var(--fo-primary)]">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-semibold">{c.nombre}</span>
                      <span className="text-xs text-[var(--fo-text-muted)]">
                        {c.ultimoPago ? `Último pago ${fechaCorta(c.ultimoPago.fecha)} · ${formatMinorArs(c.ultimoPago.montoMinor)}` : "Sin pagos todavía"}
                      </span>
                    </div>
                    <SaldosCuenta aPagarMinor={c.aPagarMinor} deudaMinor={c.deudaMinor} mostrarDeuda={c.tieneReparto} />
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      {sinCuenta.length > 0 ? (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Abrir una cuenta</h2>
          <form action={abrirCuentaAction} className="fo-card flex flex-wrap items-end gap-3 p-4">
            <div className="fo-field-stack">
              <label className="fo-label" htmlFor="userId">
                Persona
              </label>
              <select id="userId" name="userId" className="fo-input" required>
                {sinCuenta.map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {m.nombre}
                  </option>
                ))}
              </select>
            </div>
            <div className="fo-field-stack">
              <label className="fo-label" htmlFor="desde">
                Cuenta desde
              </label>
              <input id="desde" name="desde" type="date" defaultValue={hoyArgentina()} className="fo-input" required />
            </div>
            <button type="submit" className="fo-btn fo-btn-primary text-sm">
              Abrir cuenta
            </button>
            <p className="w-full text-xs text-[var(--fo-text-muted)]">
              Desde esa fecha entran solas las comisiones y los trabajos del punto. Lo de antes se carga como saldo inicial.
            </p>
          </form>
        </section>
      ) : null}

      {repartos.length > 0 ? (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Reparto de los puntos de recepción</h2>
          <p className="text-sm text-[var(--fo-text-muted)]">
            Quien atiende el punto gana este porcentaje de las grabaciones (productos de código DIG-: VHS, DVD, CD, casete). Pendrives, envíos, descargas extra y
            extensiones quedan para el estudio. Se anota cuando el pedido queda cobrado entero. Cambiar el porcentaje no toca lo ya anotado.
          </p>
          {repartos.map((r) => (
            <form key={r.puntoId} action={guardarRepartoAction} className="fo-card flex flex-wrap items-end gap-3 p-4">
              <input type="hidden" name="puntoId" value={r.puntoId} />
              <p className="w-full font-medium">
                {r.puntoNombre}
                {r.desde && r.activa ? <span className="ml-2 text-xs text-[var(--fo-text-muted)]">rige desde {fechaCorta(r.desde)}</span> : null}
              </p>
              <div className="fo-field-stack">
                <label className="fo-label" htmlFor={`u-${r.puntoId}`}>
                  Persona
                </label>
                <select id={`u-${r.puntoId}`} name="userId" defaultValue={r.userId ?? ""} className="fo-input" required>
                  <option value="" disabled>
                    Elegí
                  </option>
                  {cuentas.map((c) => (
                    <option key={c.userId} value={c.userId}>
                      {c.nombre}
                    </option>
                  ))}
                </select>
              </div>
              <div className="fo-field-stack">
                <label className="fo-label" htmlFor={`p-${r.puntoId}`}>
                  Porcentaje
                </label>
                <input id={`p-${r.puntoId}`} name="porcentaje" type="number" min={1} max={100} step="0.01" defaultValue={r.porcentaje} className="fo-input w-24" required />
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="activa" defaultChecked={r.activa} /> Encendido
              </label>
              <button type="submit" className="fo-btn fo-btn-secondary text-sm" disabled={cuentas.length === 0}>
                Guardar
              </button>
            </form>
          ))}
        </section>
      ) : null}
    </div>
  );
}
