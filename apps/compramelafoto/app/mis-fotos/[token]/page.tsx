import type { Metadata } from "next";
import DejarInstagram from "@/components/fiesta-gratis/DejarInstagram";
import { fotosDelInvitado } from "@/lib/fiesta-gratis/mis-fotos";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Tus fotos",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function MisFotosPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const datos = await fotosDelInvitado(token);

  if (!datos?.fotos.length) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-stone-950 px-6 text-center">
        <div className="max-w-md space-y-3">
          <h1 className="m-0 text-2xl font-bold text-white">Este enlace ya no funciona</h1>
          <p className="m-0 text-base text-stone-300">
            Puede haber vencido o estar incompleto. Abrilo de nuevo desde el correo que te mandamos.
          </p>
        </div>
      </main>
    );
  }

  const base = `/api/mis-fotos/${encodeURIComponent(token)}`;
  const n = datos.fotos.length;
  return (
    <main className="min-h-screen bg-stone-950 px-4 py-10">
      <div className="mx-auto max-w-5xl">
        <header className="mb-8 space-y-4 text-center">
          <h1 className="m-0 text-3xl font-bold text-white sm:text-4xl">{datos.titulo}</h1>
          <p className="m-0 text-base text-stone-300">
            {n === 1 ? "Encontramos 1 foto tuya." : `Encontramos ${n} fotos tuyas.`} Descargalas gratis.
          </p>
          {n > 1 && (
            <a href={`${base}/todas`} className="inline-block rounded-xl bg-white px-6 py-3 text-base font-bold text-stone-900">
              Descargar todas juntas
            </a>
          )}
        </header>
        <ul className="m-0 grid list-none grid-cols-1 gap-6 p-0 sm:grid-cols-2 lg:grid-cols-3">
          {datos.fotos.map((f, i) => (
            <li key={f.id} className="flex flex-col gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`${base}/foto/${f.id}?ver=1`} alt={`Foto ${i + 1}`} loading="lazy" className="block min-h-40 w-full rounded-xl bg-stone-800" />
              <a href={`${base}/foto/${f.id}`} className="rounded-xl border border-stone-500 px-4 py-3 text-center text-base font-semibold text-white">
                Descargar
              </a>
            </li>
          ))}
        </ul>
        {!datos.instagram && (
          <div className="mt-10 text-center">
            <DejarInstagram token={token} />
          </div>
        )}
      </div>
    </main>
  );
}
