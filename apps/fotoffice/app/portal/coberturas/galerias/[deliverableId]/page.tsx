import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireAuth } from "@/lib/auth";
import { loadPortalContext } from "@/lib/portal/access";
import { isModuleEnabledForWorkspace } from "@/lib/modules/gating";
import { COVERAGES_MODULE_KEY } from "@/lib/coverages/constants";
import {
  loadCollaboratorProfile,
  loadGalleryDeliverableForPortal,
} from "@/lib/coverages/repository";
import { perfilHabilitado } from "@/lib/coverages/colaboradores";
import { etiquetaDeEstadoDeEntrega, vistaDeGaleria } from "@/lib/coverages/galeria-vista";
import { publicoDelVoluntario } from "@/lib/coverages/galeria-portal-vista";
import { rutasDeDescarga } from "@/lib/coverages/galeria-descarga";
import type { EstadoEntrega } from "@/lib/coverages/galeria-permisos";
import { GrillaDeGaleria } from "@/components/coberturas/galeria/grilla";
import { fechaArgentina } from "@/lib/coverages/format";

export const dynamic = "force-dynamic";

/**
 * El visor de una galería, para el voluntario.
 *
 * Mira, baja una foto, y nada más: ni administrar, ni elegir el tamaño, ni el acceso de la ONG.
 * Eso no se esconde con CSS — lo decide `vistaDeGaleria` con la misma tabla de permisos que usan
 * el panel del gestor y la puerta de la ONG, así que las tres pantallas no pueden discrepar.
 *
 * **El `deliverableId` viene de la dirección.** La consulta filtra por la institución de la ficha
 * de socio, así que pegar el id de una entrega de otra institución no muestra nada: `notFound()`.
 */
export default async function PortalGaleriaPage({
  params,
  searchParams,
}: {
  params: Promise<{ deliverableId: string }>;
  searchParams: Promise<{ p?: string }>;
}) {
  const { deliverableId } = await params;
  const user = await requireAuth();
  const context = await loadPortalContext(user.id);
  // callejón: se llega desde el listado de galerías del portal, o sea estando adentro.
  if (!context) redirect("/portal");
  if (!(await isModuleEnabledForWorkspace(context.workspace.id, COVERAGES_MODULE_KEY))) {
    // callejón: ídem el de arriba.
    redirect("/portal");
  }

  const perfil = await loadCollaboratorProfile({
    workspaceId: context.workspace.id,
    memberId: context.member.id,
  });
  // Sin perfil de colaborador activo no mira galerías de nadie. El listado lo explica con
  // amabilidad; acá, que se llega con una dirección directa, alcanza con no mostrar nada.
  if (!perfilHabilitado(perfil)) notFound();

  const entrega = await loadGalleryDeliverableForPortal({
    workspaceId: context.workspace.id,
    memberId: context.member.id,
    deliverableId,
  });
  if (!entrega) notFound();

  const { p } = await searchParams;
  const pedida = Number.parseInt(p ?? "1", 10);
  const pagina = Number.isFinite(pedida) && pedida > 0 ? pedida : 1;

  // Su propia cobertura o la de otro: lo dice la asignación, que vino acotada a esta persona.
  const asignado = entrega.coverage.roles.some((r) => r.assignments.length > 0);
  const estado = entrega.status as EstadoEntrega;

  const vista = await vistaDeGaleria({
    deliverable: {
      id: entrega.id,
      status: estado,
      url: entrega.url,
      externalAlbumUri: entrega.externalAlbumUri,
      externalAlbumKey: entrega.externalAlbumKey,
    },
    publico: publicoDelVoluntario({ asignado }),
    pagina,
  });

  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <Link href="/portal/coberturas/galerias" className="fo-helper hover:underline">
          ← Todas las galerías
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">{entrega.coverage.title}</h1>
        <p className="text-sm text-[var(--fo-muted)]">
          {fechaArgentina(entrega.coverage.startsAt)}
          {entrega.coverage.city ? ` · ${entrega.coverage.city}` : ""}
          {` · ${etiquetaDeEstadoDeEntrega(estado)}`}
          {asignado ? " · La cubriste vos" : ""}
        </p>
        {vista.titulo ? <p className="fo-helper">Álbum: {vista.titulo}</p> : null}
      </header>

      {vista.tipo === "AVISO" || vista.tipo === "SOLO_ENLACE" ? (
        <section className="fo-card space-y-3 p-6">
          <p className="text-sm text-[var(--fo-muted)]">{vista.texto}</p>
          {vista.url ? (
            <a
              href={vista.url}
              target="_blank"
              rel="noreferrer"
              className="fo-btn fo-btn-secondary min-h-11 text-sm"
            >
              Abrir el enlace guardado
            </a>
          ) : null}
        </section>
      ) : null}

      {vista.tipo === "GRILLA" && vista.pagina ? (
        <section className="space-y-4">
          <GrillaDeGaleria
            fotos={vista.pagina.fotos}
            puedeDescargar={vista.permisos.descargarFoto}
            urlDeDescarga={rutasDeDescarga({
              deliverableId: entrega.id,
              fotos: vista.pagina.fotos,
            })}
          />

          <div className="flex items-center justify-between gap-3">
            {vista.pagina.pagina > 1 ? (
              <Link
                href={`/portal/coberturas/galerias/${entrega.id}?p=${vista.pagina.pagina - 1}`}
                className="fo-btn fo-btn-secondary min-h-11 text-sm"
              >
                Anteriores
              </Link>
            ) : (
              <span />
            )}
            <span className="text-sm text-[var(--fo-muted)]">
              {vista.pagina.total === 1
                ? "1 foto"
                : `${vista.pagina.total.toLocaleString("es-AR")} fotos`}
              {vista.pagina.total > vista.pagina.porPagina
                ? ` · página ${vista.pagina.pagina} de ${Math.ceil(
                    vista.pagina.total / vista.pagina.porPagina,
                  )}`
                : ""}
            </span>
            {vista.pagina.pagina * vista.pagina.porPagina < vista.pagina.total ? (
              <Link
                href={`/portal/coberturas/galerias/${entrega.id}?p=${vista.pagina.pagina + 1}`}
                className="fo-btn fo-btn-secondary min-h-11 text-sm"
              >
                Siguientes
              </Link>
            ) : (
              <span />
            )}
          </div>

          {vista.urlDescargarTodas ? (
            <section className="fo-card space-y-2 p-4">
              <p className="text-sm font-medium">Bajar el álbum completo</p>
              <p className="fo-helper">
                El álbum entero lo prepara SmugMug y lo manda por correo: el botón te lleva ahí.
                Una foto suelta la bajás desde la grilla, sin salir de FOTOFFICE.
              </p>
              <a
                href={vista.urlDescargarTodas}
                target="_blank"
                rel="noreferrer"
                className="fo-btn fo-btn-secondary min-h-11 text-sm"
              >
                Ir a SmugMug
              </a>
            </section>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
