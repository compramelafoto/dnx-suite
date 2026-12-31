import "server-only";
import { prisma } from "@repo/db";
import { puede } from "@/lib/access/policy";
import { AGENDA_MODULE_KEY } from "@/lib/agenda/acceso";
import { responsablesDe } from "@/lib/circuitos/tablero";
import { opcionesDeConsulta } from "@/lib/consultas/ficha";
import { QUOTES_MODULE_KEY } from "@/lib/presupuestos/acceso";
import { SALES_MODULE_KEY } from "@/lib/sales/constants";
import { SERVICE_LEADS_MODULE_KEY } from "@/lib/service-leads/constants";
import { limpio, ok, type CtxConector, type Registrar } from "./comun";
import { SOLO_LEE } from "./pasos";

/** Las listas del estudio que hacen falta para cargar algo: se eligen por nombre. */
export function registrarOpciones(tool: Registrar, ctx: CtxConector): void {
  const { workspaceId, acceso } = ctx.persona;
  const consultas = puede(acceso, "ver", [SERVICE_LEADS_MODULE_KEY, QUOTES_MODULE_KEY]);
  const agenda = puede(acceso, "ver", AGENDA_MODULE_KEY);
  const ventas = puede(acceso, "operar", SALES_MODULE_KEY);

  tool("opciones_para_cargar", {
    title: "Opciones para cargar",
    description: "Las listas del estudio: personas del equipo, categorías y orígenes de consultas, motivos de pérdida, tipos de cita y categorías de productos. Miralas antes de crear algo que las pida.",
    inputSchema: {},
    annotations: SOLO_LEE,
  }, async () => {
    const activos = { where: { workspaceId, isActive: true }, orderBy: { order: "asc" as const }, take: 200, select: { name: true } };
    const [equipo, c, motivos, tipos, productos] = await Promise.all([
      responsablesDe(workspaceId),
      consultas ? opcionesDeConsulta(workspaceId) : null,
      consultas ? prisma.fotofficeLossReason.findMany(activos) : [],
      agenda ? prisma.fotofficeCitaTipo.findMany(activos) : [],
      ventas ? prisma.productCategory.findMany(activos) : [],
    ]);
    const lista = (que: string, l: string[]) => (l.length === 0 ? [] : [`${que}: ${l.map(limpio).join(", ")}`]);
    return ok([
      ...lista("Personas del equipo", equipo.map((p) => p.nombre)),
      ...lista("Categorías de consulta", c?.categorias.map((x) => x.nombre) ?? []), ...lista("Orígenes", c?.origenes.map((x) => x.nombre) ?? []),
      ...lista("Motivos de pérdida", motivos.map((x) => x.name)), ...lista("Tipos de cita", tipos.map((x) => x.name)), ...lista("Categorías de productos", productos.map((x) => x.name)),
    ].join("\n"));
  });
}
