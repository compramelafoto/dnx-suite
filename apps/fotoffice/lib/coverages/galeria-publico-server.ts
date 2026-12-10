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
import { leerEntregaDeGaleria } from "./galeria-acceso-server";
import { puertaDeLaDescarga, type PuertaDeDescarga } from "./galeria-portal-vista";

/**
 * Resuelve, para una sesión, quién pide una foto de una galería y **de qué institución**.
 *
 * **Nada acá redirige.** Las puertas de las pantallas (`requireCoveragesViewer`,
 * `requireActiveWorkspace`) mandan a otra página cuando no alcanza, y eso en una ruta de API
 * sale como un 307: el navegador que esperaba una foto recibe una redirección al tablero. Acá se
 * contesta `null` y la ruta devuelve 404, igual que todos los demás «no se puede bajar».
 *
 * La decisión está en `puertaDeLaDescarga`, que es pura y se prueba sola. Esto es el plomero que
 * va a buscar los tres datos que esa decisión necesita: el nivel en el módulo de la institución
 * activa del panel, **si la entrega pedida es de esa institución**, y la ficha de socio.
 *
 * Esa comprobación del medio no es de adorno: las dos puertas resuelven la institución con
 * cookies distintas —el panel con el selector de institución, que sin cookie prefiere DNX
 * Estudio, y el portal con la ficha de socio—, así que sin ella alguien que es equipo de una
 * institución y socio de otra veía la grilla en el portal y recibía 404 en cada descarga.
 */
export async function publicoDeLaDescarga(
  deliverableId: string,
): Promise<PuertaDeDescarga | null> {
  const user = await getAuthUser();
  if (!user) return null;

  const [equipo, voluntario] = await Promise.all([
    equipoDelPanel(user.id, deliverableId),
    voluntarioDelPortal(user.id, deliverableId),
  ]);

  return puertaDeLaDescarga({ equipo, voluntario });
}

/**
 * La puerta del panel: la institución activa, el nivel en el módulo, y si la entrega es de ahí.
 *
 * `getModuleLevel` ya incluye si el módulo está habilitado para esa institución, así que una con
 * el módulo apagado da `NONE` y la decisión cae sola a la otra puerta.
 */
async function equipoDelPanel(userId: number, deliverableId: string) {
  const activo = await resolveActiveWorkspace(userId);
  if (!activo) return null;

  const [nivel, coordina, entrega] = await Promise.all([
    getModuleLevel(userId, activo.id, COVERAGES_MODULE_KEY),
    hasModuleAction(userId, activo.id, COVERAGES_MODULE_KEY, COVERAGES_COORDINATE_ACTION),
    leerEntregaDeGaleria({ deliverableId, workspaceId: activo.id }),
  ]);

  return {
    workspaceId: activo.id,
    puedeVer: hasLevel(nivel, "VIEW"),
    // La acción sólo vale con MANAGE, igual que en `lib/coverages/access.ts`.
    puedeCoordinar: hasLevel(nivel, "MANAGE") && coordina,
    entregaEsDeSuInstitucion: entrega !== null,
  };
}

/** La puerta del portal: ficha de socio activa, módulo encendido, perfil habilitado. */
async function voluntarioDelPortal(userId: number, deliverableId: string) {
  const context = await loadPortalContext(userId);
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

  return {
    workspaceId: context.workspace.id,
    habilitado: perfilHabilitado(perfil),
    // Si la entrega no es de su institución, `entrega` es null: no cubrió nada, y de todos modos
    // `descargarFoto` va a volver a leerla filtrando por institución y va a devolver 404.
    asignado: entrega?.coverage.roles.some((r) => r.assignments.length > 0) ?? false,
  };
}
