import { redirect } from "next/navigation";
import { responsableDe } from "@/lib/agentes/responsables";
import { mostrarFaltaAlgo } from "@/lib/agentes/stock/faltantes";
import { requireActiveWorkspace } from "@/lib/workspace";
import { resolveWorkspaceRole } from "@/lib/workspace-role";
import { esDuenoOAdministrador } from "@/lib/mi-dia/acceso";
import { agentesVigentesEn } from "@/lib/mi-dia/ajustes";
import { cargarMiDia } from "@/lib/mi-dia/datos";
import { hoyArgentina } from "@/lib/equipo/fechas";
import { pesosPedido } from "@/lib/pedidos/pantalla";
import { respuestasParaAprobar } from "@/lib/vigia/mi-dia";
import { MiDiaCliente } from "./MiDiaCliente";
import { RespuestasParaAprobar } from "./RespuestasParaAprobar";

export const dynamic = "force-dynamic";
// Corregir desde «Para aprobar» espera a que el agente reescriba con Claude (puede tardar minutos).
export const maxDuration = 300;

const nombreDelMes = new Intl.DateTimeFormat("es-AR", { timeZone: "UTC", month: "long" });

/**
 * «Mi día»: lo que cada persona del equipo tiene atrasado, para hoy y para la semana (spec
 * 2026-12-22-mi-dia-equipo-agentes-design.md, etapa 1). Con el interruptor apagado vuelve al inicio.
 */
export default async function MiDiaPage() {
  const { user, workspace } = await requireActiveWorkspace();
  if (!workspace) redirect("/dashboard");
  const role = await resolveWorkspaceRole(user.id, workspace.id);
  const ahora = new Date();
  const datos = await cargarMiDia({ workspaceId: workspace.id, userId: user.id, esAdmin: esDuenoOAdministrador(role) }, ahora);
  if (!datos.encendido) redirect("/dashboard");

  const respuestas = await respuestasParaAprobar(workspace.id, user.id, ahora);
  // «Falta algo» sólo aparece si alguien se va a ocupar de lo anotado.
  const faltaAlgo = mostrarFaltaAlgo({
    vigentes: await agentesVigentesEn(workspace.id),
    responsableUserId: (await responsableDe(workspace.id, "STOCK")).userId,
  });
  const hoy = hoyArgentina(ahora);
  const mes = nombreDelMes.format(new Date(`${hoy}T12:00:00.000Z`));
  // La comisión viene sin redondear: se muestra como en «Mis ventas».
  const ventas = datos.ventasMes
    ? `Mis ventas de ${mes}: ${datos.ventasMes.cantidad} · comisión ${pesosPedido(datos.ventasMes.comisionArs)}`
    : `Mis ventas de ${mes}: 0`;

  return <MiDiaCliente datos={datos} hoy={hoy} ventas={ventas} faltaAlgo={faltaAlgo} respuestas={<RespuestasParaAprobar respuestas={respuestas} />} />;
}
