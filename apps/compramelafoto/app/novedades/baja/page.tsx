export const dynamic = "force-dynamic";

export const metadata = { title: "Darte de baja de novedades · CompraMeLaFoto", robots: { index: false } };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

/** Confirmar la baja (no se da de baja sólo con abrir el enlace, para que no lo haga un antivirus). */
export default async function BajaNovedadesPage({ searchParams }: Props) {
  const sp = await searchParams;
  const listo = one(sp.listo);
  const todo = one(sp.todo) === "1";
  const c = one(sp.c);
  const t = one(sp.t);

  return (
    <section className="min-h-[60vh] bg-white py-16">
      <div className="mx-auto max-w-lg space-y-4 px-4 text-[#1a1a1a]">
        <h1 className="text-2xl font-semibold">Correos de novedades</h1>
        {listo === "1" ? (
          <p>
            Listo. {todo ? "No vas a recibir más novedades de ningún fotógrafo." : "No vas a recibir más novedades de este fotógrafo."}{" "}
            Los avisos de tus compras te siguen llegando.
          </p>
        ) : listo === "0" || !c || !t ? (
          <p>El enlace no es válido o ya venció. Si seguís recibiendo correos, respondé uno y te damos de baja.</p>
        ) : (
          <form method="post" action="/api/novedades/baja" className="space-y-4">
            <input type="hidden" name="c" value={c} />
            <input type="hidden" name="t" value={t} />
            {todo ? <input type="hidden" name="todo" value="1" /> : null}
            <p>
              {todo
                ? "¿Querés dejar de recibir novedades de todos los fotógrafos de CompraMeLaFoto?"
                : "¿Querés dejar de recibir novedades de este fotógrafo?"}
            </p>
            <button type="submit" className="rounded-lg bg-[#c27b3d] px-5 py-2 text-white">
              Sí, darme de baja
            </button>
          </form>
        )}
      </div>
    </section>
  );
}
