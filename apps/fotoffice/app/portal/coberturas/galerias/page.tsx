import Link from "next/link";
import { redirect } from "next/navigation";
import { requireAuth } from "@/lib/auth";
import { loadPortalContext } from "@/lib/portal/access";
import { isModuleEnabledForWorkspace } from "@/lib/modules/gating";
import { COVERAGES_MODULE_KEY } from "@/lib/coverages/constants";
import {
  listGalleryDeliverablesForPortal,
  listMyCoveredCoverageIds,
  listMyGalleryDeliverablesForPortal,
  loadCollaboratorProfile,
} from "@/lib/coverages/repository";
import { perfilHabilitado } from "@/lib/coverages/colaboradores";
import { claveDeAlbum } from "@/lib/coverages/galeria-vista";
import {
  GALERIAS_POR_PAGINA,
  MIS_GALERIAS_TOPE,
  vistaDelListadoDelPortal,
  type EntregaDelPortal,
  type RenglonDeGaleria,
} from "@/lib/coverages/galeria-portal-vista";
import type { EstadoEntrega } from "@/lib/coverages/galeria-permisos";
import { fechaArgentina } from "@/lib/coverages/format";

export const dynamic = "force-dynamic";

/**
 * Las galerías de la institución, para el voluntario.
 *
 * Es la pantalla que le faltaba al tercer público del diseño. El panel de la galería vive dentro
 * de la ficha de la cobertura, que pide nivel del módulo de coberturas; el voluntario no lo
 * tiene, porque es socio de la institución y no parte del equipo que la administra. Su casa es el
 * portal, y la puerta de acá es la del portal: ficha de socio activa, módulo encendido y perfil
 * de colaborador habilitado.
 *
 * Dos grupos: primero las coberturas que cubrió —son su trabajo— y después las del resto del
 * equipo, que puede mirar en cualquier estado por decisión de Daniel del 09/12.
 *
 * Sin miniaturas a propósito: dibujar una por renglón sería pedirle a SmugMug un álbum por
 * renglón. Una página de este listado es una sola consulta a la base y ni un pedido a la red.
 */
export default async function PortalGaleriasPage({
  searchParams,
}: {
  searchParams: Promise<{ p?: string }>;
}) {
  const user = await requireAuth();
  const context = await loadPortalContext(user.id);
  // callejón: se llega por el bloque del listado del portal, o sea estando adentro. Los dos
  // redirects son el cinturón por si alguien escribe la dirección a mano.
  if (!context) redirect("/portal");
  if (!(await isModuleEnabledForWorkspace(context.workspace.id, COVERAGES_MODULE_KEY))) {
    // callejón: ídem el de arriba.
    redirect("/portal");
  }

  const perfil = await loadCollaboratorProfile({
    workspaceId: context.workspace.id,
    memberId: context.member.id,
  });
  if (!perfilHabilitado(perfil)) {
    return (
      <div className="space-y-6">
        <Header />
        <section className="fo-card p-6 text-sm text-[var(--fo-muted)]">
          Todavía no estás habilitado como voluntario, así que no hay galerías para mostrarte.
          Hablá con quien gestiona si querés sumarte.
        </section>
      </div>
    );
  }

  const { p } = await searchParams;
  const pedida = Number.parseInt(p ?? "1", 10);

  // Las que cubrió primero, y después el resto SIN ellas: de otro modo una cobertura suya
  // aparecía dos veces. La página la acota el repositorio, que es el único que sabe el total.
  const misCoberturas = await listMyCoveredCoverageIds({
    workspaceId: context.workspace.id,
    memberId: context.member.id,
  });
  const [mias, resto] = await Promise.all([
    listMyGalleryDeliverablesForPortal({
      workspaceId: context.workspace.id,
      coverageIds: misCoberturas,
      tope: MIS_GALERIAS_TOPE,
    }),
    listGalleryDeliverablesForPortal({
      workspaceId: context.workspace.id,
      excluirCoberturas: misCoberturas,
      pagina: Number.isFinite(pedida) && pedida > 0 ? pedida : 1,
      porPagina: GALERIAS_POR_PAGINA,
    }),
  ]);

  const vista = vistaDelListadoDelPortal({
    mias: mias.map(paraLaVista),
    delResto: resto.filas.map(paraLaVista),
  });

  return (
    <div className="space-y-8">
      <Header />

      {vista.vacio ? (
        <section className="fo-card p-6 text-sm text-[var(--fo-muted)]">{vista.vacio}</section>
      ) : null}

      {vista.mias.length > 0 ? (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Las que cubriste</h2>
          <ul className="space-y-3">
            {vista.mias.map((r) => (
              <Renglon key={r.deliverableId} renglon={r} />
            ))}
          </ul>
        </section>
      ) : null}

      {vista.sinPropias ? (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Las que cubriste</h2>
          <p className="fo-card p-6 text-sm text-[var(--fo-muted)]">{vista.sinPropias}</p>
        </section>
      ) : null}

      {vista.delResto.length > 0 ? (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Las del resto del equipo</h2>
          <p className="fo-helper">
            Podés mirarlas todas, en cualquier estado. Editar sólo se puede en las que cubriste.
          </p>
          <ul className="space-y-3">
            {vista.delResto.map((r) => (
              <Renglon key={r.deliverableId} renglon={r} />
            ))}
          </ul>
        </section>
      ) : null}

      {resto.paginas > 1 ? (
        <nav className="flex items-center justify-between gap-3" aria-label="Páginas">
          {resto.pagina > 1 ? (
            <Link
              href={`/portal/coberturas/galerias?p=${resto.pagina - 1}`}
              className="fo-btn fo-btn-secondary min-h-11 text-sm"
            >
              Anteriores
            </Link>
          ) : (
            <span />
          )}
          <span className="text-sm text-[var(--fo-muted)]">
            Página {resto.pagina} de {resto.paginas}
          </span>
          {resto.pagina < resto.paginas ? (
            <Link
              href={`/portal/coberturas/galerias?p=${resto.pagina + 1}`}
              className="fo-btn fo-btn-secondary min-h-11 text-sm"
            >
              Siguientes
            </Link>
          ) : (
            <span />
          )}
        </nav>
      ) : null}
    </div>
  );
}

/** De fila de la base a lo que el módulo puro necesita. */
function paraLaVista(f: {
  id: string;
  status: string;
  externalAlbumUri: string | null;
  externalAlbumKey: string | null;
  coverage: { id: string; title: string; startsAt: Date; city: string | null };
}): EntregaDelPortal {
  const estado = f.status as EstadoEntrega;
  return {
    deliverableId: f.id,
    coverageId: f.coverage.id,
    titulo: f.coverage.title,
    estado,
    cuando: f.coverage.startsAt,
    ciudad: f.coverage.city,
    emparejada:
      claveDeAlbum({
        id: f.id,
        status: estado,
        url: null,
        externalAlbumUri: f.externalAlbumUri,
        externalAlbumKey: f.externalAlbumKey,
      }) !== null,
  };
}

function Renglon({ renglon }: { renglon: RenglonDeGaleria }) {
  return (
    <li className="fo-card space-y-2 p-4">
      <p className="font-medium">{renglon.titulo}</p>
      <p className="text-sm text-[var(--fo-muted)]">
        {renglon.cuando ? fechaArgentina(renglon.cuando) : "Sin fecha"}
        {renglon.ciudad ? ` · ${renglon.ciudad}` : ""}
        {` · ${renglon.etiquetaDeEstado}`}
      </p>
      {!renglon.emparejada ? (
        <p className="fo-helper">
          Esta entrega todavía no está emparejada con su álbum, así que adentro vas a ver el
          enlace tal cual se guardó.
        </p>
      ) : null}
      <Link href={renglon.href} className="fo-btn fo-btn-primary min-h-11 text-sm">
        Ver las fotos
      </Link>
    </li>
  );
}

function Header() {
  return (
    <header className="space-y-2">
      <h1 className="text-2xl font-semibold tracking-tight">Galerías</h1>
      <p className="text-sm leading-relaxed text-[var(--fo-muted)]">
        Las fotos de las coberturas de tu institución. Las que cubriste van primero.
      </p>
    </header>
  );
}
