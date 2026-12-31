import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { ExploradorDeCarpetas, privacidadEnPalabras } from "@/components/coberturas/explorador-de-carpetas";
import { requireCoveragesCoordinator } from "@/lib/coverages/access";
import { avisoDeLectura } from "@/lib/coverages/carpeta-ong";
import { carpetasParaElegir, leerCarpetaDeOng } from "@/lib/coverages/carpeta-ong-server";
import { getClient } from "@/lib/clients/repository";
import { clientDisplayName } from "@/lib/clients/display";
import { elegirCarpetaAction, soltarCarpetaAction } from "./actions";

export const dynamic = "force-dynamic";

/**
 * Elegir en qué carpeta de SmugMug van los álbumes de las coberturas de una ONG.
 *
 * **Se elige, no se crea.** La cuenta de Foto Positiva ya tiene una carpeta por cada ONG con la
 * que trabajó, hecha a mano a lo largo de los años: pedirle al gestor que las vuelva a crear sería
 * duplicarlas. La carpeta de una ONG nueva sí la crea FotOffice, y lo hace sola, cuando el primer
 * voluntario acepta (ver `lib/coverages/album-del-evento.ts`).
 *
 * Se entra desde la ficha del cliente. Pide `coverages.coordinate`: decidir dónde se guardan las
 * fotos de una organización es coordinar, no mirar.
 */
export default async function CarpetaDeOngPage({
  params,
  searchParams,
}: {
  params: Promise<{ clientId: string }>;
  searchParams: Promise<{ carpeta?: string; error?: string; ok?: string }>;
}) {
  const { workspace } = await requireCoveragesCoordinator();
  const { clientId } = await params;
  const query = await searchParams;

  const cliente = await getClient(workspace.id, clientId);
  if (!cliente) notFound();

  const aqui = query.carpeta?.trim() || null;
  const [guardada, lista] = await Promise.all([
    leerCarpetaDeOng(workspace.id, clientId),
    carpetasParaElegir(workspace.id, aqui),
  ]);

  const nombre = clientDisplayName(cliente);
  const href = (urlPath: string | null) =>
    urlPath
      ? `/coberturas/carpetas/${encodeURIComponent(clientId)}?carpeta=${encodeURIComponent(urlPath)}`
      : `/coberturas/carpetas/${encodeURIComponent(clientId)}`;

  return (
    <div className="space-y-6">
      <PageHeader
        title="La carpeta de SmugMug"
        description={`Dónde van, dentro de la cuenta de SmugMug de la institución, los álbumes de las coberturas de ${nombre}.`}
      />

      {query.ok === "guardada" ? (
        <p className="fo-card p-4 text-sm text-[var(--fo-success)]">
          Listo. Los álbumes de las coberturas de {nombre} se van a crear en esa carpeta.
        </p>
      ) : null}
      {query.ok === "soltada" ? (
        <p className="fo-card p-4 text-sm text-[var(--fo-success)]">
          {nombre} ya no tiene carpeta elegida. Lo que está en SmugMug quedó como estaba.
        </p>
      ) : null}
      {query.error ? (
        <p className="fo-card p-4 text-sm text-[var(--fo-danger)]" role="alert">
          {query.error}
        </p>
      ) : null}

      <section className="fo-card space-y-3 p-5">
        <h2 className="text-base font-semibold">Hoy</h2>
        {guardada ? (
          <>
            <p className="text-sm">
              <span className="font-medium">{guardada.folderName}</span>{" "}
              <span className="text-[var(--fo-muted)]">({guardada.folderUrlPath})</span>
            </p>
            {guardada.folderPrivacy ? (
              <p className="fo-helper">
                Privacidad: {privacidadEnPalabras(guardada.folderPrivacy)}. Cada álbum nuevo la
                hereda; FotOffice no inventa una propia.
              </p>
            ) : null}
            <form action={soltarCarpetaAction}>
              <input type="hidden" name="clientId" value={clientId} />
              <button
                type="submit"
                className="text-xs font-medium text-[var(--fo-danger)] underline underline-offset-4"
              >
                Dejar de usar esta carpeta
              </button>
            </form>
          </>
        ) : (
          <p className="text-sm text-[var(--fo-muted)]">
            {nombre} todavía no tiene carpeta elegida. Si no se elige ninguna, FotOffice le crea
            una la primera vez que un voluntario acepte una cobertura suya.
          </p>
        )}
      </section>

      <section className="fo-card space-y-4 p-5">
        <div className="space-y-1">
          <h2 className="text-base font-semibold">Las carpetas de la cuenta</h2>
          <p className="text-sm leading-relaxed text-[var(--fo-muted)]">
            Entrá hasta la carpeta de {nombre} y confirmala abajo.
          </p>
        </div>

        {lista.ok ? (
          <>
            <ExploradorDeCarpetas
              carpetas={lista.carpetas}
              hayMas={lista.hayMas}
              aqui={aqui}
              href={href}
            />

            {aqui ? (
              <form action={elegirCarpetaAction} className="space-y-2 border-t border-[var(--fo-border)] pt-4">
                <input type="hidden" name="clientId" value={clientId} />
                <input type="hidden" name="folderUrlPath" value={aqui} />
                <button type="submit" className="fo-btn fo-btn-primary inline-flex text-sm">
                  Usar «{aqui.split("/").filter(Boolean).pop()}» para {nombre}
                </button>
                <p className="fo-helper">
                  Se guarda la carpeta, no sus álbumes: los de cada cobertura se crean adentro, uno
                  por evento.
                </p>
              </form>
            ) : (
              <p className="fo-helper border-t border-[var(--fo-border)] pt-4">
                Entrá a una carpeta para poder elegirla. La raíz de la cuenta no se puede elegir:
                los álbumes de las coberturas no van sueltos arriba de todo.
              </p>
            )}
          </>
        ) : lista.motivo === "SIN_CUENTA" ? (
          <p className="text-sm leading-relaxed text-[var(--fo-muted)]">
            La institución todavía no conectó su cuenta de SmugMug.{" "}
            <Link
              href="/workspace/configuracion/integraciones"
              className="underline underline-offset-4"
            >
              Se conecta una sola vez desde Integraciones
            </Link>
            .
          </p>
        ) : (
          <p className="text-sm text-[var(--fo-danger)]" role="alert">
            {avisoDeLectura(lista.motivo)}
          </p>
        )}
      </section>
    </div>
  );
}
