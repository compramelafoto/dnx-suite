import "server-only";
import { getAuthUser } from "@/lib/auth";
import { resolveActiveWorkspace } from "@/lib/workspace";
import { getModuleLevel, hasModuleAction } from "@/lib/permissions/module-access";
import { hasLevel } from "@/lib/permissions/levels";
import { COVERAGES_COORDINATE_ACTION } from "@/lib/permissions/actions";
import { isModuleEnabledForWorkspace } from "@/lib/modules/gating";
import { loadPortalContext } from "@/lib/portal/access";
import { COVERAGES_MODULE_KEY } from "./constants";
import { perfilHabilitado } from "./colaboradores";
import { loadCollaboratorProfile, loadGalleryDeliverableForPortal } from "./repository";
import { publicoInternoDeGaleria } from "./galeria-portal-vista";
import type { PublicoDeGaleria } from "./galeria-permisos";

/**
 * Resuelve, para una sesión, quién es quien pide una foto de una galería y de qué institución.
 *
 * **Nada acá redirige.** Las puertas de las pantallas (`requireCoveragesViewer`,
 * `requireActiveWorkspace`) mandan a otra página cuando no alcanza, y eso en una ruta de API
 * sale como un 307: el navegador que esperaba una foto recibe una redirección al tablero. Acá se
 * contesta `null` y la ruta devuelve 404, igual que todos los demás «no se puede bajar».
 *
 * La tabla de quién es quién está en `publicoInternoDeGaleria`, que es pura y se prueba sola.
 * Esto es sólo el plomero que va a buscar los datos que esa tabla necesita.
 */
export async function publicoDeLaDescarga(
  deliverableId: string,
): Promise<{ workspaceId: string; publico: PublicoDeGaleria } | null> {
  const user = await getAuthUser();
  if (!user) return null;

  // Puerta 1: el equipo de la institución, por nivel del módulo.
  const activo = await resolveActiveWorkspace(user.id);
  if (activo) {
    const [nivel, coordina] = await Promise.all([
      getModuleLevel(user.id, activo.id, COVERAGES_MODULE_KEY),
      hasModuleAction(user.id, activo.id, COVERAGES_MODULE_KEY, COVERAGES_COORDINATE_ACTION),
    ]);
    const publico = publicoInternoDeGaleria({
      equipo: {
        puedeVer: hasLevel(nivel, "VIEW"),
        // La acción sólo vale con MANAGE, igual que en `lib/coverages/access.ts`.
        puedeCoordinar: hasLevel(nivel, "MANAGE") && coordina,
      },
      voluntario: null,
    });
    if (publico) return { workspaceId: activo.id, publico };
  }

  // Puerta 2: el voluntario, por su ficha de socio.
  const context = await loadPortalContext(user.id);
  if (!context) return null;
  if (!(await isModuleEnabledForWorkspace(context.workspace.id, COVERAGES_MODULE_KEY))) {
    return null;
  }

  const [perfil, entrega] = await Promise.all([
    loadCollaboratorProfile({
      workspaceId: context.workspace.id,
      memberId: context.member.id,
    }),
    loadGalleryDeliverableForPortal({
      workspaceId: context.workspace.id,
      memberId: context.member.id,
      deliverableId,
    }),
  ]);

  const publico = publicoInternoDeGaleria({
    equipo: null,
    voluntario: {
      habilitado: perfilHabilitado(perfil),
      // Si la entrega no es de su institución, `entrega` es null: no cubrió nada, y de todos
      // modos `descargarFoto` va a volver a leerla filtrando por institución.
      asignado: entrega?.coverage.roles.some((r) => r.assignments.length > 0) ?? false,
    },
  });
  if (!publico) return null;

  return { workspaceId: context.workspace.id, publico };
}
