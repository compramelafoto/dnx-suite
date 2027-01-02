import type { CSSProperties, ReactNode } from "react";
import { websiteDesignCssVars } from "@/lib/website/design-presets";
import { darkSiteThemeStyle, onAccentVars } from "@/lib/website/site-theme";
import { resolveSiteNav } from "@/lib/website/site-menu";
import { doorPathFor } from "@/lib/entrada/institution-door";
import type { PublicSite } from "@/lib/website/public-site";
import { WebsiteHeaderView } from "./website-header-view";
import { WebsiteFooterView } from "./website-footer-view";
import { SiteFrame } from "./site-frame";
import { PublicSiteExtras } from "./public-site-extras";

/**
 * El armazón que envuelve TODAS las páginas de `/w/[slug]` — la portada del sitio y las
 * páginas de los módulos por igual. Es lo que hace que dejen de ser páginas sueltas.
 *
 * Define acá las variables CSS del sitio (`--wsite-*`) para que valgan también dentro de las
 * páginas de módulos, que están escritas con los tokens del panel (`--fo-*`) y no las conocen.
 * Por eso el `<main>` no fuerza fondo ni color: cada página sigue pintándose como sabe, y lo
 * que se unifica es el marco.
 *
 * `WebsiteHeaderView` y `WebsiteFooterView` siguen siendo Server Components enteros — ninguno de
 * los dos se envuelve en un límite de cliente acá. El pie no necesita saber la ruta actual (sólo
 * pinta `label`/`href`). El header sí, pero resuelve eso por dentro con un componente de cliente
 * chiquito acotado sólo al menú (`WebsiteHeaderNavClient`), con `usePathname()` — ver el
 * comentario en `website-header-view.tsx`. `resolveSiteNav` no conoce la ruta actual: sólo arma
 * la lista de ítems, sin marcar ninguno.
 */
export function PublicSiteShell({
  site,
  children,
}: {
  site: PublicSite;
  children: ReactNode;
}) {
  const navItems = resolveSiteNav({
    workspaceSlug: site.workspaceSlug,
    homeBlocks: site.homeBlocks,
    enabledModuleKeys: site.enabledModuleKeys,
    hasPublishedSite: site.hasPublishedSite,
    menu: site.menu,
    hasPublishedBlog: site.hasPublishedBlog,
    personVocabulary: site.personVocabulary,
    sections: site.sections,
  });

  const themeVars = {
    "--wsite-primary": site.colors.primaryColor,
    "--wsite-secondary": site.colors.secondaryColor,
    "--wsite-bg": site.colors.backgroundColor,
    "--wsite-text": site.colors.textColor,
    "--wsite-accent": site.colors.accentColor,
    ...onAccentVars(site.colors.accentColor),
    ...websiteDesignCssVars(site.designPresets),
    // Con fondo oscuro, las páginas de módulos (escritas con `--fo-*`) toman la paleta del sitio.
    ...darkSiteThemeStyle(site.colors),
  } as CSSProperties;

  return (
    <SiteFrame
      designPresets={site.designPresets}
      style={themeVars}
      minHeight="100vh"
      header={
        <WebsiteHeaderView
          logoUrl={site.logoUrl}
          workspaceName={site.commercialName}
          navItems={navItems}
          designPresets={site.designPresets}
          homeHref={`/w/${site.workspaceSlug}`}
          // La puerta de la institución: muestra su nombre y logo, y al entrar manda al socio a su
          // panel (`/portal`). En el dominio propio, el proxy la lleva al de FOTOFFICE, donde vive
          // la sesión (ver `SITE_SEGMENTS_ON_FOTOFFICE` en `lib/website/domain/routing.ts`).
          loginHref={doorPathFor(site.workspaceSlug)}
        />
      }
      footer={
        <>
          <WebsiteFooterView
            commercialName={site.commercialName}
            logoUrl={site.logoUrl}
            contact={site.contact}
            navItems={navItems}
            designPresets={site.designPresets}
            socialLinks={site.settings.socialLinks}
          />
          {/* Ajustes del sitio: medición, WhatsApp flotante y protección de fotos. Este armazón es
              sólo del sitio público (las vistas previas del panel usan `SiteFrame` directo). */}
          <PublicSiteExtras settings={site.settings} workspaceSlug={site.workspaceSlug} />
        </>
      }
    >
      {children}
    </SiteFrame>
  );
}
