import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { GrillaDeGaleria } from "@/components/coberturas/galeria/grilla";
import {
  ctxPublicoDeAcceso,
  leerEntregaDeGaleria,
} from "@/lib/coverages/galeria-acceso-server";
import { rutasDeDescarga } from "@/lib/coverages/galeria-descarga";
import type { EstadoEntrega } from "@/lib/coverages/galeria-permisos";
import { sitioDelWorkspace, workspaceDelSlug } from "@/lib/presupuestos/sitio";
import { pantallaDeEntrega } from "./pantalla";
import { abreAlguienDelEquipo, visitanteDeEntrega } from "./visitante";

export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{ workspaceSlug: string; token: string }>;
  searchParams: Promise<{ p?: string }>;
};

export async function generateMetadata(): Promise<Metadata> {
  // No se indexa y no se manda el referente: la dirección lleva el token adentro.
  return {
    title: "Las fotos de tu evento",
    robots: { index: false, follow: false },
    referrer: "no-referrer",
  };
}

/**
 * La puerta de la organización: las fotos de su evento, sin usuario ni contraseña.
 *
 * El token de la dirección es la llave y vale para **un** evento: no hay listado de otros eventos
 * ni de otras organizaciones, y la dirección de otra institución no abre este enlace.
 *
 * Todo lo que decide está en `pantalla.ts`, probado aparte. Acá queda lo que sólo existe en una
 * página: el freno por IP, la marca de la institución y el dibujo.
 */
export default async function PuertaDeEntregaPage({ params, searchParams }: Props) {
  const { workspaceSlug, token } = await params;
  const { p } = await searchParams;
  const pagina = Math.max(1, Number.parseInt(p ?? "1", 10) || 1);

  const visitante = await visitanteDeEntrega();
  if (!visitante.permitido) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-12 md:px-8">
        <p className="leading-relaxed">
          Hubo demasiadas visitas desde tu conexión. Esperá unos minutos y volvé a abrir el enlace.
        </p>
      </main>
    );
  }

  const workspaceId = await workspaceDelSlug(workspaceSlug);
  if (!workspaceId) notFound();

  // Si la abre el gestor para ver cómo quedó, no cuenta como que entró la organización.
  const delEquipo = await abreAlguienDelEquipo(workspaceId);

  const [sitio, pantalla] = await Promise.all([
    sitioDelWorkspace(workspaceId),
    pantallaDeEntrega({
      workspaceSlug,
      token,
      pagina,
      ctx: ctxPublicoDeAcceso(),
      registrarVisita: !delEquipo,
      leerEntrega: async (input) => {
        const e = await leerEntregaDeGaleria(input);
        return e
          ? {
              id: e.id,
              status: e.status as EstadoEntrega,
              url: e.url,
              externalAlbumUri: e.externalAlbumUri,
              externalAlbumKey: e.externalAlbumKey,
            }
          : null;
      },
    }),
  ]);

  if (pantalla.tipo === "NO_EXISTE") notFound();

  const total = pantalla.pagina?.total ?? 0;
  const porPagina = pantalla.pagina?.porPagina ?? 50;
  const paginas = Math.max(1, Math.ceil(total / porPagina));

  return (
    <main className="mx-auto max-w-5xl space-y-6 px-4 py-10 md:px-8">
      <header className="space-y-2">
        {sitio?.logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={sitio.logoUrl} alt={sitio.nombre ?? ""} className="h-10 w-auto" />
        ) : null}
        <h1 className="text-xl font-semibold">
          {pantalla.titulo ?? "Las fotos de tu evento"}
        </h1>
        {sitio?.nombre ? (
          <p className="text-sm opacity-80">Las entrega {sitio.nombre}.</p>
        ) : null}
      </header>

      {pantalla.texto ? <p className="leading-relaxed opacity-90">{pantalla.texto}</p> : null}

      {pantalla.tipo === "GALERIA" && pantalla.pagina ? (
        <>
          <GrillaDeGaleria
            fotos={pantalla.pagina.fotos}
            puedeDescargar={pantalla.permisos.descargarFoto}
            urlDeDescarga={rutasDeDescarga({
              deliverableId: pantalla.deliverableId ?? "",
              fotos: pantalla.pagina.fotos,
              acceso: { workspaceSlug, token },
            })}
          />

          <div className="flex flex-wrap items-center gap-4 text-sm opacity-80">
            <span>
              {total === 1 ? "1 foto" : `${total.toLocaleString("es-AR")} fotos`}
              {paginas > 1 ? ` · página ${pantalla.pagina.pagina} de ${paginas}` : ""}
            </span>
            {pantalla.pagina.pagina > 1 ? (
              <a href={`?p=${pantalla.pagina.pagina - 1}`} className="underline">
                Anteriores
              </a>
            ) : null}
            {pantalla.pagina.pagina < paginas ? (
              <a href={`?p=${pantalla.pagina.pagina + 1}`} className="underline">
                Siguientes
              </a>
            ) : null}
          </div>

          {pantalla.urlDescargarTodas ? (
            <section className="space-y-2 border-t pt-4">
              <a
                href={pantalla.urlDescargarTodas}
                target="_blank"
                rel="noreferrer"
                className="fo-btn fo-btn-primary min-h-11 text-sm"
              >
                Descargar todas las fotos
              </a>
              <p className="text-sm opacity-70">
                La descarga completa la prepara SmugMug, que es donde están guardadas las fotos: te
                va a pedir tu correo y te manda el archivo cuando está listo. Una foto suelta la
                bajás acá mismo, desde la foto grande.
              </p>
            </section>
          ) : null}
        </>
      ) : null}
    </main>
  );
}
