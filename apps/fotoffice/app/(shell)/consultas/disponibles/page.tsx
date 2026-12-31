import Link from "next/link";
import { redirect } from "next/navigation";
import { ArmazonCaptacion } from "@/components/captacion/armazon";
import { BotonDuena } from "@/components/consultas/boton-duena";
import { puedeEnContexto } from "@/lib/access/policy";
import { consultasDisponibles } from "@/lib/consultas/disponibles";
import { puedeSerDuena } from "@/lib/consultas/duena";
import { fechaDeEvento, fechaHoraBA } from "@/lib/ficha/formato";
import { contextoListadoDePagina } from "@/lib/listado/acceso";
import { ETIQUETA_ESTADO, type EstadoPresupuesto } from "@/lib/presupuestos/constantes";
import { SERVICE_LEADS_MODULE_KEY } from "@/lib/service-leads/constants";
import { requireServiceLeadsStaff } from "@/lib/service-leads/access";
import { prepararCaptacion } from "@/lib/service-leads/preparar";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Consultas abiertas sin dueña (agente de Seguimiento): quien la toma la vende y cobra la comisión. */
export default async function ConsultasDisponiblesPage() {
  const { user, workspace } = await requireServiceLeadsStaff();
  if (!workspace) redirect("/workspace");
  const ctx = await contextoListadoDePagina(user, workspace, SERVICE_LEADS_MODULE_KEY);
  const { quedan } = await prepararCaptacion(workspace.id);
  const puedeCrear = puedeEnContexto(ctx, "operar", SERVICE_LEADS_MODULE_KEY);
  const [consultas, puedeTomar] = await Promise.all([
    consultasDisponibles(workspace.id, new Date()),
    puedeCrear ? puedeSerDuena(workspace.id, user.id) : Promise.resolve(false),
  ]);

  return (
    <ArmazonCaptacion activa="disponibles" quedan={quedan} puedeCrear={puedeCrear}>
      <p className="text-sm text-[var(--fo-muted)]">
        Consultas abiertas de los últimos 90 días que todavía no tienen dueña. Quien se la queda hace el seguimiento y cobra la comisión.
      </p>
      {consultas.length === 0 ? (
        <p className="fo-card text-sm text-[var(--fo-muted)]">No hay consultas disponibles.</p>
      ) : (
        <ul className="space-y-3">
          {consultas.map((c) => (
            <li key={c.leadId} className="fo-card flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 space-y-1 text-sm">
                <p className="break-words font-medium text-[var(--fo-text)]">
                  <Link href={`/consultas/${c.leadId}`} className="hover:underline">
                    {c.cliente}
                  </Link>
                  {c.numero ? <span className="ml-2 text-xs tabular-nums text-[var(--fo-muted)]">N° {c.numero}</span> : null}
                  {c.respondio ? (
                    <span
                      className="ml-2 rounded-full bg-[var(--fo-success-soft)] px-2 py-0.5 text-xs font-medium text-[var(--fo-success)]"
                      title="El cliente contestó el seguimiento: tomala y escribile"
                    >
                      Respondió
                    </span>
                  ) : null}
                </p>
                <p className="text-[var(--fo-muted)]">
                  {c.categoria} · {c.fechaEvento ? fechaDeEvento(new Date(c.fechaEvento)) : "Sin fecha"}
                </p>
                <p className="text-[var(--fo-muted)]">
                  {c.presupuesto ? `Presupuesto: ${ETIQUETA_ESTADO[c.presupuesto.estado as EstadoPresupuesto] ?? c.presupuesto.estado}` : "Sin presupuesto"}
                  {c.presupuesto?.vencido ? (
                    <span className="ml-2 rounded-full bg-[var(--fo-danger-soft)] px-2 py-0.5 text-xs font-medium text-[var(--fo-danger)]">vencido</span>
                  ) : null}
                </p>
                <p className="text-xs text-[var(--fo-muted)]">
                  Entró el {fechaHoraBA(new Date(c.creadaEn))}
                  {c.tieneChat ? " · Tiene chat en la Bandeja" : ""}
                </p>
              </div>
              {puedeTomar ? <BotonDuena leadId={c.leadId} accion="tomar" /> : null}
            </li>
          ))}
        </ul>
      )}
    </ArmazonCaptacion>
  );
}
