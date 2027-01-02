import type { OtroPackPorElegir } from "@/lib/preventa-canjeable/otros-packs-por-elegir-reglas";

/** Las otras compras de la familia que todavía esperan sus fotos, con un botón para seguir. */
export default function OtrosPacksPorElegir({
  token,
  packs,
  className = "",
}: {
  token: string;
  packs: OtroPackPorElegir[];
  className?: string;
}) {
  if (packs.length === 0) return null;
  return (
    <section
      aria-label="Otras compras sin elegir"
      className={`rounded-2xl border-2 border-[#2f7d5b] bg-[#eef6f1] p-5 text-left ${className}`}
    >
      <h2 className="m-0 text-lg font-semibold text-[#1f5b3f]">
        {packs.length === 1 ? "Te falta elegir las fotos de otra compra" : `Te falta elegir las fotos de otras ${packs.length} compras`}
      </h2>
      <p className="m-0 mt-1 text-sm text-[#3d4148]">
        {packs.length === 1 ? "Ya está paga. Seguí desde acá:" : "Ya están pagas. Seguí desde acá, de a una:"}
      </p>
      <ul className="m-0 mt-4 flex list-none flex-col gap-3 p-0">
        {packs.map((p) => (
          <li
            key={p.orderId}
            className="flex flex-col gap-3 rounded-xl bg-white p-4 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="min-w-0">
              <p className="m-0 font-semibold text-[#1f2328]">{p.packName}</p>
              <p className="m-0 mt-0.5 text-sm text-[#6b6f76]">
                {p.alumno ? `${p.alumno} · ` : ""}Compra #{p.orderId}
              </p>
            </div>
            {/* <a> y no <Link>: el enlace crea un acceso nuevo y no se tiene que precargar. */}
            <a
              href={`/canje/preventa/${encodeURIComponent(token)}/otro/${p.orderId}`}
              rel="nofollow"
              className="inline-flex min-h-12 shrink-0 items-center justify-center rounded-xl bg-[#2f7d5b] px-5 text-base font-semibold text-white no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2f7d5b]"
            >
              Elegir estas fotos
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
