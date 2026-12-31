import "server-only";
import { ArmazonProyectos } from "@/components/proyectos/armazon";
import { TableroGrupo } from "@/components/proyectos/tablero-grupo";
import { puedeEnContexto } from "@/lib/access/policy";
import { PROJECTS_MODULE_KEY } from "./acceso";
import { cargarTableroDeGrupo } from "./grupo-tablero";
import type { Grupo } from "./grupos-puro";
import { prepararProyectos, requireProyectos } from "./pagina";

/** Página de un tablero de grupo (Eventos o Diseño y redes). */
export async function PaginaDeGrupo({ grupo }: { grupo: Exclude<Grupo, "MOSTRADOR"> }) {
  const { workspace, ctx } = await requireProyectos("ver");
  await prepararProyectos(workspace.id);
  const ahora = new Date();
  const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).format(ahora);
  const tarjetas = await cargarTableroDeGrupo(ctx, grupo, ahora, hoy);
  return (
    <ArmazonProyectos activa={grupo === "EVENTOS" ? "eventos" : "diseno"}>
      <TableroGrupo grupo={grupo} tarjetas={tarjetas} puedeOperar={puedeEnContexto(ctx, "operar", PROJECTS_MODULE_KEY)} />
    </ArmazonProyectos>
  );
}
