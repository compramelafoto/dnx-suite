import Link from "next/link";

type Item = { href: string; texto: string; activa: boolean };

/** Barra de pestañas: enlaces normales (sirve en servidor), la activa va resaltada. */
export function Pestanas({ items, etiqueta }: { items: Item[]; etiqueta: string }) {
  return (
    <nav
      aria-label={etiqueta}
      className="my-3.5 flex w-fit max-w-full gap-1 overflow-x-auto rounded-xl bg-[var(--doc-barra)] p-1"
    >
      {items.map(({ href, texto, activa }) => (
        <Link
          key={href}
          href={href}
          aria-current={activa ? "page" : undefined}
          className={`flex min-h-10 items-center whitespace-nowrap rounded-[9px] px-3 py-[7px] text-[13px] transition-colors duration-200 motion-reduce:transition-none sm:min-h-0 ${
            activa
              ? "bg-[var(--doc-superficie)] font-bold text-[var(--doc-primario)] shadow-[var(--doc-sombra-pestana)]"
              : "font-medium text-[var(--doc-texto-2)] hover:text-[var(--doc-texto)]"
          }`}
        >
          {texto}
        </Link>
      ))}
    </nav>
  );
}
