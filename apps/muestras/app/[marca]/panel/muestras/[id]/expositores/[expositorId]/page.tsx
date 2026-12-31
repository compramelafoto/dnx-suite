import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { avisoAmable, enlace, nota } from "@/components/expositores/estilos";
import { FotosPortfolio } from "@/components/ficha/fotos-portfolio";
import { perfilDeExpositor } from "@/lib/expositores/consultas";
import { esUrlWeb } from "@/lib/url";
import { requireUsuario } from "@/lib/usuario";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Perfil del expositor" };

type Props = { params: Promise<{ id: string; expositorId: string }> };

/**
 * Vista previa del perfil de un expositor para la organización. El perfil público sólo existe
 * cuando el artista tiene una obra en una muestra aprobada: antes de publicar, esto es lo que hay.
 */
export default async function PerfilDeExpositor({ params }: Props) {
  const { id, expositorId } = await params;
  const usuario = await requireUsuario(`/panel/muestras/${id}/expositores/${expositorId}`);
  const r = await perfilDeExpositor(id, expositorId, usuario);
  if (!r) notFound();
  const { muestra, expositor, esPublico } = r;
  const perfil = expositor.profile;
  const lugar = perfil ? [perfil.city, perfil.province].filter(Boolean).join(", ") : "";
  const portfolio = perfil ? perfil.portfolio.filter((f) => esUrlWeb(f.imageUrl)) : [];

  return (
    <main className="max-w-3xl space-y-8">
      <Link href={`/panel/muestras/${muestra.id}/expositores`} className={`text-sm ${enlace}`}>Volver a los expositores</Link>
      <header className="space-y-2">
        <p className={nota}>{muestra.title} · Expositores</p>
        <div className="flex items-center gap-5">
          {perfil && esUrlWeb(perfil.avatarUrl) ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={perfil.avatarUrl} alt="" className="size-20 shrink-0 rounded-full object-cover sm:size-24" />
          ) : null}
          <div>
            <h1 className="mf-titulo text-[clamp(2rem,4vw,2.8rem)]">{perfil?.displayName || expositor.displayName}</h1>
            {lugar ? <p className="mt-1 text-[var(--mf-muted)]">{lugar}</p> : null}
          </div>
        </div>
      </header>

      {esPublico && perfil ? (
        <p className="text-[15px]">
          Su perfil ya es público: <Link href={`/fotografos/${perfil.slug}`} className={enlace}>ver la página pública</Link>.
        </p>
      ) : (
        <p className={avisoAmable}>
          Esta es una vista previa: sólo la ve la organización. El perfil se publica cuando la muestra esté aprobada y tenga al menos una
          obra de esta persona aprobada.
        </p>
      )}

      {!perfil ? (
        <p className="text-[15px]">Todavía no completó su perfil.</p>
      ) : (
        <>
          <section className="space-y-3">
            <h2 className="text-sm text-[var(--mf-muted)]">Biografía</h2>
            {perfil.bio ? <p className="whitespace-pre-line leading-relaxed">{perfil.bio}</p> : <p className={nota}>Sin biografía.</p>}
            <p className="flex flex-wrap gap-x-5 text-[15px]">
              {esUrlWeb(perfil.website) ? <a href={perfil.website} target="_blank" rel="noreferrer nofollow" className={enlace}>Sitio web</a> : null}
              {perfil.instagram ? (
                <a href={`https://www.instagram.com/${encodeURIComponent(perfil.instagram)}/`} target="_blank" rel="noreferrer nofollow" className={enlace}>
                  Instagram
                </a>
              ) : null}
            </p>
          </section>
          <section className="space-y-3">
            <h2 className="text-sm text-[var(--mf-muted)]">Portfolio ({portfolio.length === 1 ? "1 foto" : `${portfolio.length} fotos`})</h2>
            {portfolio.length ? (
              <FotosPortfolio fotos={portfolio} autor={perfil.displayName} columnas="grid-cols-2 sm:grid-cols-3 lg:grid-cols-4" />
            ) : (
              <p className={nota}>Todavía no subió fotos a su portfolio.</p>
            )}
          </section>
        </>
      )}
    </main>
  );
}
