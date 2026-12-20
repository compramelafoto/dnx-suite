import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@repo/db";
import { PageHeader } from "@/components/page-header";
import {
  ExploradorDeCarpetas,
  privacidadEnPalabras,
} from "@/components/coberturas/explorador-de-carpetas";
import { requireCoveragesCoordinator } from "@/lib/coverages/access";
import { avisoDeLectura } from "@/lib/coverages/carpeta-ong";
import { albumesParaEmparejar, carpetasParaElegir, leerCarpetaDeOng } from "@/lib/coverages/carpeta-ong-server";
import { estadoDelEnlaceGuardado } from "@/lib/coverages/galeria-enlace-guardado";
import { fechaHoraArgentina } from "@/lib/coverages/format";
import { crearAlbumAhoraAction, emparejarAction, soltarAlbumAction } from "./actions";

export const dynamic = "force-dynamic";

/**
 * Emparejar la galería de una cobertura con su álbum de SmugMug.
 *
 * **Es la pantalla que destraba las 339 entregas** que hoy sólo tienen un enlace suelto: 289 a
 * Google Fotos, que Google dio de baja, y 30 a una cuenta de SmugMug que ya no existe. Mientras no
 * estén emparejadas, la galería no se ve adentro de FotOffice y hay que abrir otra pestaña —y en
 * esas 319, la otra pestaña no lleva a ninguna parte.
 *
 * Arranca parada en la carpeta de la ONG, si ya tiene una elegida: en la cuenta de Foto Positiva
 * hay 455 álbumes, y el de esta cobertura está casi siempre ahí adentro.
 *
 * Pide `coverages.coordinate`. La entrega se lee filtrando por `coverage: { workspaceId }`, así
 * que una de otra institución vuelve `null` y cae en `notFound()` aunque se entre por la dirección.
 */
export default async function EmparejarPage({
  params,
  searchParams,
}: {
  params: Promise<{ coverageId: string; deliverableId: string }>;
  searchParams: Promise<{ carpeta?: string; error?: string; ok?: string }>;
}) {
  const { workspace } = await requireCoveragesCoordinator();
  const { coverageId, deliverableId } = await params;
  const query = await searchParams;

  const entrega = await prisma.coverageDeliverable.findFirst({
    where: { id: deliverableId, coverage: { id: coverageId, workspaceId: workspace.id } },
    select: {
      id: true,
      url: true,
      externalAlbumKey: true,
      coverage: {
        select: {
          id: true,
          title: true,
          startsAt: true,
          request: {
            select: {
              client: { select: { id: true, businessName: true, firstName: true, lastName: true } },
            },
          },
        },
      },
    },
  });
  if (!entrega) notFound();

  const cliente = entrega.coverage.request.client;
  const ong = cliente.businessName?.trim() || `${cliente.lastName ?? ""} ${cliente.firstName ?? ""}`.trim() || "la organización";

  const carpetaDeLaOng = await leerCarpetaDeOng(workspace.id, cliente.id);
  // Se arranca parado en la carpeta de la ONG: el álbum de esta cobertura está casi siempre ahí.
  const aqui = query.carpeta?.trim() || carpetaDeLaOng?.folderUrlPath || null;

  const [carpetas, albumes] = await Promise.all([
    carpetasParaElegir(workspace.id, aqui),
    albumesParaEmparejar(workspace.id, aqui),
  ]);

  const enlace = estadoDelEnlaceGuardado(entrega.url);
  const href = (urlPath: string | null) =>
    `/coberturas/c/${encodeURIComponent(coverageId)}/emparejar/${encodeURIComponent(deliverableId)}${
      urlPath ? `?carpeta=${encodeURIComponent(urlPath)}` : ""
    }`;

  const sinCuenta = !carpetas.ok && carpetas.motivo === "SIN_CUENTA";

  return (
    <div className="space-y-6">
      <PageHeader
        title="Emparejar la galería"
        description={
          <>
            {entrega.coverage.title} · {fechaHoraArgentina(entrega.coverage.startsAt)} ·{" "}
            <Link
              href={`/coberturas/c/${encodeURIComponent(coverageId)}`}
              className="underline underline-offset-4"
            >
              volver a la cobertura
            </Link>
          </>
        }
      />

      {query.ok === "soltada" ? (
        <p className="fo-card p-4 text-sm text-[var(--fo-success)]">
          Listo. La entrega volvió a mostrar su enlace guardado. En SmugMug no se borró nada.
        </p>
      ) : null}
      {query.error === "sin_cuenta" ? (
        <p className="fo-card p-4 text-sm text-[var(--fo-danger)]" role="alert">
          La institución todavía no conectó su cuenta de SmugMug.
        </p>
      ) : query.error ? (
        <p className="fo-card p-4 text-sm text-[var(--fo-danger)]" role="alert">
          {query.error}
        </p>
      ) : null}

      <section className="fo-card space-y-3 p-5">
        <h2 className="text-base font-semibold">Lo que hay guardado</h2>
        {entrega.externalAlbumKey ? (
          <>
            <p className="text-sm">
              Ya está emparejada con el álbum{" "}
              <span className="font-medium">{entrega.externalAlbumKey}</span>.
            </p>
            <form action={soltarAlbumAction}>
              <input type="hidden" name="coverageId" value={coverageId} />
              <input type="hidden" name="deliverableId" value={deliverableId} />
              <button
                type="submit"
                className="text-xs font-medium text-[var(--fo-danger)] underline underline-offset-4"
              >
                Soltar el álbum
              </button>
            </form>
          </>
        ) : enlace.estado === "SIRVE" ? (
          <p className="text-sm leading-relaxed">
            Un enlace que todavía abre:{" "}
            <a href={enlace.url} target="_blank" rel="noreferrer" className="underline underline-offset-4">
              {enlace.url}
            </a>
            . Emparejarla hace que las fotos se vean acá adentro, sin salir a otra pestaña.
          </p>
        ) : enlace.estado === "CUENTA_BORRADA" ? (
          <p className="text-sm leading-relaxed text-[var(--fo-muted)]">
            El enlace guardado apunta a <span className="font-medium">andrespreumayr.smugmug.com</span>,
            una cuenta que ya no existe: no abre nada. Hay que encontrar el álbum en la cuenta nueva.
          </p>
        ) : enlace.estado === "NO_ES_ENLACE" ? (
          <p className="text-sm leading-relaxed text-[var(--fo-muted)]">
            En el campo del enlace quedó escrito «{entrega.url}», que no es una dirección.
          </p>
        ) : (
          <p className="text-sm leading-relaxed text-[var(--fo-muted)]">
            De esta entrega no quedó guardado ningún enlace.
          </p>
        )}
      </section>

      {sinCuenta ? (
        <section className="fo-card space-y-2 p-5">
          <h2 className="text-base font-semibold">Falta conectar SmugMug</h2>
          <p className="text-sm leading-relaxed text-[var(--fo-muted)]">
            Para buscar el álbum hace falta la cuenta de SmugMug de la institución.{" "}
            <Link
              href="/workspace/configuracion/integraciones"
              className="underline underline-offset-4"
            >
              Se conecta una sola vez desde Integraciones
            </Link>
            .
          </p>
        </section>
      ) : (
        <>
          <section className="fo-card space-y-4 p-5">
            <div className="space-y-1">
              <h2 className="text-base font-semibold">Buscar el álbum</h2>
              <p className="text-sm leading-relaxed text-[var(--fo-muted)]">
                {carpetaDeLaOng
                  ? `Arranca en la carpeta de ${ong} (${carpetaDeLaOng.folderName}).`
                  : `${ong} todavía no tiene carpeta elegida, así que arranca en la raíz de la cuenta.`}
              </p>
            </div>

            {carpetas.ok ? (
              <ExploradorDeCarpetas
                carpetas={carpetas.carpetas}
                hayMas={carpetas.hayMas}
                aqui={aqui}
                href={href}
              />
            ) : (
              <p className="text-sm text-[var(--fo-danger)]" role="alert">
                {avisoDeLectura(carpetas.motivo)}
              </p>
            )}

            {albumes.ok ? (
              albumes.albumes.length === 0 ? (
                <p className="text-sm text-[var(--fo-muted)]">
                  En esta carpeta no hay álbumes. Entrá a una subcarpeta.
                </p>
              ) : (
                <ul className="divide-y divide-[var(--fo-border)] rounded-lg border border-[var(--fo-border)]">
                  {albumes.albumes.map((a) => (
                    <li key={a.albumKey} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">{a.nombre}</p>
                        <p className="text-xs text-[var(--fo-muted-soft)]">
                          {a.cantidadDeFotos === 1
                            ? "1 foto"
                            : `${a.cantidadDeFotos.toLocaleString("es-AR")} fotos`}
                          {a.privacidad ? ` · ${privacidadEnPalabras(a.privacidad)}` : ""}
                          {` · ${a.albumKey}`}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-3">
                        {a.webUri ? (
                          <a
                            href={a.webUri}
                            target="_blank"
                            rel="noreferrer"
                            className="text-xs underline underline-offset-4"
                          >
                            Mirarlo
                          </a>
                        ) : null}
                        <form action={emparejarAction}>
                          <input type="hidden" name="coverageId" value={coverageId} />
                          <input type="hidden" name="deliverableId" value={deliverableId} />
                          <input type="hidden" name="album" value={a.albumKey} />
                          <button type="submit" className="fo-btn fo-btn-primary inline-flex text-xs">
                            Es ésta
                          </button>
                        </form>
                      </div>
                    </li>
                  ))}
                </ul>
              )
            ) : albumes.motivo !== "SIN_CUENTA" ? (
              <p className="text-sm text-[var(--fo-danger)]" role="alert">
                {avisoDeLectura(albumes.motivo)}
              </p>
            ) : null}
          </section>

          {entrega.externalAlbumKey ? null : (
            <section className="fo-card space-y-3 p-5">
              <div className="space-y-1">
                <h2 className="text-base font-semibold">O crearlo ahora</h2>
                <p className="text-sm leading-relaxed text-[var(--fo-muted)]">
                  Si el álbum todavía no existe, se crea en la carpeta de {ong} con el nombre del
                  evento y la fecha, heredando su privacidad. En las coberturas nuevas se crea solo
                  cuando el primer voluntario acepta; este botón es para las de antes.
                </p>
              </div>
              <form action={crearAlbumAhoraAction}>
                <input type="hidden" name="coverageId" value={coverageId} />
                <input type="hidden" name="deliverableId" value={deliverableId} />
                <button type="submit" className="fo-btn fo-btn-secondary inline-flex text-sm">
                  Crear el álbum en SmugMug
                </button>
              </form>
            </section>
          )}

          <section className="fo-card space-y-3 p-5">
            <div className="space-y-1">
              <h2 className="text-base font-semibold">O pegar la dirección</h2>
              <p className="text-sm leading-relaxed text-[var(--fo-muted)]">
                Si ya tenés la galería abierta, copiá la dirección de la barra del navegador y
                pegala acá. También sirve la clave del álbum («AbCdEf»).
              </p>
            </div>
            <form action={emparejarAction} className="flex flex-wrap items-end gap-3">
              <input type="hidden" name="coverageId" value={coverageId} />
              <input type="hidden" name="deliverableId" value={deliverableId} />
              <div className="fo-field-stack min-w-56 flex-1">
                <label className="fo-label" htmlFor="album">
                  Dirección o clave del álbum
                </label>
                <input
                  id="album"
                  name="album"
                  className="fo-input"
                  placeholder="https://… o AbCdEf"
                />
              </div>
              <button type="submit" className="fo-btn fo-btn-secondary inline-flex text-sm">
                Emparejar
              </button>
            </form>
          </section>
        </>
      )}
    </div>
  );
}
