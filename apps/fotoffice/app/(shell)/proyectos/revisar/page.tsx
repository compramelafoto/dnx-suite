import { ArmazonProyectos } from "@/components/proyectos/armazon";
import { BandejaRevisar } from "@/components/proyectos/bandeja-revisar";
import { puedeEnContexto } from "@/lib/access/policy";
import { PROJECTS_MODULE_KEY } from "@/lib/proyectos/acceso";
import { prepararProyectos, requireProyectos } from "@/lib/proyectos/pagina";
import { cargarBandejaRevisar } from "@/lib/proyectos/revisar";

export const dynamic = "force-dynamic";

/** Para revisar: proyectos viejos que quedaron abiertos. Se decide uno por uno o varios juntos. */
export default async function RevisarPage() {
  const { workspace, ctx } = await requireProyectos("ver");
  await prepararProyectos(workspace.id);
  const filas = await cargarBandejaRevisar(workspace.id);
  return (
    <ArmazonProyectos activa="revisar">
      <BandejaRevisar filas={filas} puedeOperar={puedeEnContexto(ctx, "operar", PROJECTS_MODULE_KEY)} />
    </ArmazonProyectos>
  );
}
