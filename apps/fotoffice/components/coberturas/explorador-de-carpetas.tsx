import Link from "next/link";
import { tramosDe } from "@/lib/coverages/carpeta-ong";
import type { CarpetaDeSmugmug } from "@/lib/integrations/smugmug/cuenta";

/**
 * El explorador de carpetas de la cuenta de SmugMug: migas de pan arriba y las carpetas que
 * cuelgan de donde uno está, como enlaces.
 *
 * **Se navega de a un nivel y no se trae el árbol entero.** La cuenta de Foto Positiva tiene años
 * de material: traerlo todo sería lento y, peor, pondría a la vista material de 2016 al alcance
 * de un clic cuando lo único que hace falta es elegir una carpeta.
 *
 * Es de servidor y navega con enlaces, sin nada de JavaScript: cada nivel es una dirección, así
 * que el botón «atrás» del navegador funciona y se puede compartir el enlace de un nivel.
 */
export function ExploradorDeCarpetas({
  carpetas,
  hayMas,
  aqui,
  href,
}: {
  carpetas: CarpetaDeSmugmug[];
  hayMas: boolean;
  /** Dónde se está parado. `null` es la raíz de la cuenta. */
  aqui: string | null;
  /** Cómo se arma el enlace de cada nivel. */
  href: (urlPath: string | null) => string;
}) {
  const migas = tramosDe(aqui);

  return (
    <div className="space-y-3">
      <nav className="flex flex-wrap items-center gap-1 text-xs text-[var(--fo-muted)]">
        <Link href={href(null)} className="underline underline-offset-4">
          Toda la cuenta
        </Link>
        {migas.map((m) => (
          <span key={m.urlPath} className="flex items-center gap-1">
            <span aria-hidden>›</span>
            <Link href={href(m.urlPath)} className="underline underline-offset-4">
              {m.nombre}
            </Link>
          </span>
        ))}
      </nav>

      {carpetas.length === 0 ? (
        <p className="text-sm text-[var(--fo-muted)]">
          Acá adentro no hay más carpetas.
        </p>
      ) : (
        <ul className="divide-y divide-[var(--fo-border)] rounded-lg border border-[var(--fo-border)]">
          {carpetas.map((c) => (
            <li key={c.urlPath} className="flex items-center justify-between gap-3 px-3 py-2">
              <Link href={href(c.urlPath)} className="min-w-0 text-sm hover:underline">
                <span className="mr-2" aria-hidden>
                  📁
                </span>
                {c.nombre}
              </Link>
              {c.privacidad ? (
                <span className="shrink-0 text-xs text-[var(--fo-muted-soft)]">
                  {privacidadEnPalabras(c.privacidad)}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {hayMas ? (
        <p className="fo-helper">
          Esta carpeta tiene más subcarpetas de las que entran en la lista. Si la que buscás no
          está, abrila en SmugMug para ver dónde quedó.
        </p>
      ) : null}
    </div>
  );
}

/** Cómo se lee en castellano la privacidad que dice SmugMug. El álbum nuevo la hereda. */
export function privacidadEnPalabras(privacidad: string | null): string {
  const v = (privacidad ?? "").toLowerCase();
  if (v === "public") return "Pública";
  if (v === "unlisted") return "Con enlace";
  if (v === "private") return "Privada";
  return privacidad ?? "";
}
