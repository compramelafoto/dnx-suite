import { redirect } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { fechaCorta, SaldosCuenta, TablaMovimientos } from "@/components/equipo/cuenta-vista";
import { contextoPersonal } from "@/lib/equipo/acceso";
import { leerCuentas, leerMovimientos, sincronizarCuenta } from "@/lib/cuentas/servidor";

export const dynamic = "force-dynamic";

/** Mi cuenta: cada persona del equipo ve solo la suya, sin botones (spec 2026-12-11, «Pantallas y permisos»). */
export default async function MiCuentaPage() {
  const ctx = await contextoPersonal();
  if (!ctx) redirect("/dashboard");
  await sincronizarCuenta(ctx.workspaceId, ctx.userId);
  const cuenta = (await leerCuentas(ctx.workspaceId)).find((c) => c.userId === ctx.userId);
  if (!cuenta) {
    return (
      <div className="space-y-6">
        <PageHeader title="Mi cuenta" description="Lo que el estudio te debe y lo que ya te pagó." />
        <p className="fo-card p-4 text-sm text-[var(--fo-text-muted)]">Todavía no tenés una cuenta abierta. La abre el dueño del estudio.</p>
      </div>
    );
  }
  const movimientos = await leerMovimientos(ctx.workspaceId, ctx.userId);
  return (
    <div className="space-y-6">
      <PageHeader title="Mi cuenta" description={`Lo que el estudio te debe y lo que ya te pagó, desde el ${fechaCorta(cuenta.abiertaDesde)}.`} />
      <SaldosCuenta aPagarMinor={cuenta.aPagarMinor} deudaMinor={cuenta.deudaMinor} mostrarDeuda={cuenta.tieneReparto} />
      <TablaMovimientos movimientos={movimientos} mostrarDeuda={cuenta.tieneReparto} />
    </div>
  );
}
