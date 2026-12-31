import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getAuthUser } from "@/lib/auth";
import { fotosParaEtiquetar } from "@/lib/fiesta-gratis/mis-fotos";
import CopiarUsuarios from "@/components/fiesta-gratis/CopiarUsuarios";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "A quién etiquetar" };

export default async function EtiquetasPage({ params }: { params: Promise<{ id: string }> }) {
  const albumId = Number((await params).id);
  const user = await getAuthUser();
  const datos = user && Number.isInteger(albumId) ? await fotosParaEtiquetar(albumId, user.id) : null;
  if (!datos) notFound();

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-8">
      <Link href={`/dashboard/albums/${albumId}`} className="text-sm font-semibold text-[#c27b3d] underline">
        Volver al álbum
      </Link>
      <h1 className="mb-1 mt-3 text-2xl font-bold text-stone-900">A quién etiquetar en {datos.titulo}</h1>
      <p className="mb-6 mt-0 text-sm text-stone-600">
        Fotos donde aparece alguien que dejó su Instagram. En una foto puede haber más personas que no se registraron.
      </p>
      {datos.fotos.length === 0 ? (
        <p className="text-stone-700">
          Todavía no hay fotos con personas para etiquetar. Aparecen acá cuando les mandamos el correo a los invitados.
        </p>
      ) : (
        <ul className="m-0 grid list-none grid-cols-1 gap-6 p-0 sm:grid-cols-2 lg:grid-cols-3">
          {datos.fotos.map((f) => (
            <li key={f.id} className="flex flex-col gap-3 rounded-2xl border border-stone-200 bg-white p-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/api/dashboard/albums/${albumId}/etiquetas/${f.id}?ver=1`} alt={`Foto ${f.id}`} loading="lazy" className="block min-h-40 w-full rounded-xl bg-stone-100" />
              <p className="m-0 break-words text-base font-semibold text-stone-900">{f.usuarios.map((u) => `@${u}`).join(" ")}</p>
              {f.sinInstagram.length > 0 && (
                <p className="m-0 text-sm text-stone-600">No dejaron su Instagram: {f.sinInstagram.join(", ")}</p>
              )}
              <div className="mt-auto flex gap-2">
                <CopiarUsuarios texto={f.usuarios.map((u) => `@${u}`).join(" ")} />
                <a href={`/api/dashboard/albums/${albumId}/etiquetas/${f.id}`} className="flex-1 rounded-xl bg-stone-900 px-3 py-2 text-center text-sm font-semibold text-white">
                  Descargar
                </a>
              </div>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
