import { hasLevel, type ModuleLevels } from "@/lib/permissions/levels";
import type { Instructivo } from "./tipos";

export const ORDEN_SECCIONES: readonly Instructivo["seccion"][] = [
  "Primeros pasos",
  "Caja",
  "Mostrador",
  "Trabajos y entregas",
  "Digitalización",
  "Stock",
  "Clientes y pedidos",
  "Ventas",
  "Galerías",
  "Socios",
  "Cuotas",
  "Comunicación",
  "Comisión",
  "Actividades",
];

/** Las guías comunes son de todos; las propias de un estudio, sólo de ese estudio (ni un administrador de otro). */
export function esDelWorkspace(guia: Instructivo, workspaceId: string | null): boolean {
  return !guia.soloWorkspaceId || guia.soloWorkspaceId === workspaceId;
}

/** Las guías que tiene sentido mostrarle a alguien: las de los módulos que puede ver. */
export function instructivosVisibles(
  todos: readonly Instructivo[],
  levels: ModuleLevels,
  administra = false,
  acciones: readonly string[] = [],
  workspaceId: string | null = null,
): Instructivo[] {
  return todos.filter(
    (g) =>
      esDelWorkspace(g, workspaceId) &&
      (!g.soloAdministracion || administra) &&
      (!g.accion || administra || acciones.includes(g.accion)) &&
      (!g.moduleKey || hasLevel(levels[g.moduleKey] ?? "NONE", "VIEW")),
  );
}

/** Agrupa por sección, en el orden fijo del índice; las secciones vacías no aparecen. */
export function agruparPorSeccion(
  guias: readonly Instructivo[],
): { seccion: Instructivo["seccion"]; guias: Instructivo[] }[] {
  return ORDEN_SECCIONES.map((seccion) => ({
    seccion,
    guias: guias.filter((g) => g.seccion === seccion),
  })).filter((g) => g.guias.length > 0);
}
