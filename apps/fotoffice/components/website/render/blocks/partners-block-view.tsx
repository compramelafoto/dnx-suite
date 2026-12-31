import type { PartnersBlockConfig } from "@/lib/website/blocks";
import { externalHttpUrl, isShowableImageUrl } from "@/lib/website/blocks-extra";
import { levelStyle } from "@/lib/website/typography";

/** Logos de colaboradores (sponsors, marcas, instituciones). Cada uno puede llevar a su sitio en
 * otra pestaña; el enlace se vuelve a validar acá aunque el schema ya lo filtre. En escala de
 * grises opcional (vuelven a color al pasar el mouse). Con `marquee` los logos pasan solos en una
 * tira sin fin (ver `.wsite-marquee` en globals.css). Sin logos, en el sitio no se dibuja. */
export function PartnersBlockView({ config, data }: { config: PartnersBlockConfig; blockId?: string; data?: unknown }) {
  const items = config.items.filter((i) => isShowableImageUrl(i.imageUrl));
  if (items.length === 0) {
    if (data !== undefined) return null;
    return (
      <section className="px-6 py-12">
        <p className="mx-auto max-w-3xl rounded-2xl border border-dashed p-8 text-center opacity-60" style={levelStyle("body", { color: true })}>
          Agregá los logos de tus colaboradores.
        </p>
      </section>
    );
  }
  const gray = config.grayscale ? "grayscale opacity-80 transition hover:grayscale-0 hover:opacity-100" : "";
  const size = config.logoSize === "lg" ? "h-24 w-auto max-w-[14rem] sm:h-28 sm:max-w-[16rem]" : "h-16 w-auto max-w-[10rem]";

  const renderItems = (copy: boolean) =>
    items.map((item, i) => {
      const name = item.name.trim();
      const logo = (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={item.imageUrl} alt={copy ? "" : name || "Logo de colaborador"} loading="lazy" className={`${size} object-contain ${gray}`} />
      );
      const href = externalHttpUrl(item.url);
      return (
        <li key={`${copy ? "c" : "o"}-${item.id || i}`} className={config.marquee ? "shrink-0" : undefined}>
          {href ? (
            <a href={href} target="_blank" rel="noopener noreferrer" title={name || undefined} tabIndex={copy ? -1 : undefined}>
              {logo}
            </a>
          ) : (
            logo
          )}
        </li>
      );
    });

  const title = config.title.trim() ? (
    <h2 className="text-center" style={{ ...levelStyle("heading", { color: true }), letterSpacing: "var(--wsite-letter-spacing)" }}>
      {config.title}
    </h2>
  ) : null;

  if (config.marquee) {
    // Unos 5 s por logo: lento, para que se lean.
    const duration = `${Math.max(20, items.length * 5)}s`;
    return (
      <section className="py-12">
        <div className="space-y-8">
          {title ? <div className="px-6">{title}</div> : null}
          <div
            className="wsite-marquee overflow-hidden"
            style={{
              maskImage: "linear-gradient(to right, transparent, black 8%, black 92%, transparent)",
              WebkitMaskImage: "linear-gradient(to right, transparent, black 8%, black 92%, transparent)",
            }}
          >
            <div className="wsite-marquee-track flex w-max" style={{ ["--wsite-marquee-duration" as string]: duration }}>
              <ul className="flex shrink-0 items-center gap-x-16 pr-16">{renderItems(false)}</ul>
              <ul className="flex shrink-0 items-center gap-x-16 pr-16" aria-hidden="true">
                {renderItems(true)}
              </ul>
            </div>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="px-6 py-12">
      <div className="mx-auto max-w-6xl space-y-8">
        {title}
        <ul className="flex flex-wrap items-center justify-center gap-x-10 gap-y-8">{renderItems(false)}</ul>
      </div>
    </section>
  );
}
