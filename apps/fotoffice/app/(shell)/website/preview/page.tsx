import type { CSSProperties } from "react";
import Link from "next/link";
import { prisma } from "@repo/db";
import { loadWebsiteCmsContext } from "@/lib/website/page-context";
import { resolveWebsiteColors } from "@/lib/website/branding-defaults";
import { websiteDesignCssVars } from "@/lib/website/design-presets";
import { resolveSiteNav, toPreviewNav } from "@/lib/website/site-menu";
import { getEnabledModuleKeysForWorkspace } from "@/lib/modules/gating";
import { loadPersonVocabulary } from "@/lib/vocabulario/load";
import { listBlogPosts } from "@/lib/blog/public";
import { hayTrabajosPublicados } from "@/lib/trabajos/publico";
import { hayTestimoniosPublicados } from "@/lib/testimonios/publico";
import { withTestimoniosPage, withTrabajosPage } from "@/lib/website/public-modules";
import { HOME_PAGE_KEY } from "@/lib/website/pages";
import type { WebsiteDynamicData } from "@/lib/website/dynamic-data";
import { WebsitePageRenderer } from "@/components/website/render/website-page-renderer";
import { WebsiteHeaderView } from "@/components/website/render/website-header-view";
import { SiteFrame } from "@/components/website/render/site-frame";
import { onAccentVars } from "@/lib/website/site-theme";

/**
 * Vista previa del BORRADOR (nunca de la versión publicada) — ver Parte 11 del pedido. Ruta
 * protegida: hereda el gate de `(shell)/layout.tsx` (auth + acceso a la app) y además
 * `loadWebsiteCmsContext` exige el workspace activo con el módulo Website habilitado. No usa
 * `WebsiteShell` a propósito: debe parecerse al sitio, no al panel de administración.
 */
export default async function WebsitePreviewPage({ searchParams }: { searchParams: Promise<{ pagina?: string | string[] }> }) {
  const { pagina } = await searchParams;
  const { workspace, sections, designPresets, menu } = await loadWebsiteCmsContext();

  const [branding, modulosEncendidos, personVocabulary, hasPublishedBlog, hasPublishedTrabajos, hasPublishedTestimonios] = await Promise.all([
    prisma.fotofficeWorkspaceBranding.findUnique({
      where: { workspaceId: workspace.id },
      select: { primaryColor: true, secondaryColor: true, backgroundColor: true, textColor: true, accentColor: true, logoUrl: true, commercialName: true },
    }),
    getEnabledModuleKeysForWorkspace(workspace.id),
    loadPersonVocabulary(workspace.id),
    listBlogPosts({ workspaceId: workspace.id, slug: "", nombre: workspace.name, logoUrl: null }, { limit: 1 }).then((p) => p.length > 0),
    // Y Trabajos, con al menos un trabajo publicado.
    hayTrabajosPublicados(workspace.id).catch((err: unknown) => {
      console.error("[fotoffice][website] no se pudo saber si hay trabajos publicados:", err);
      return false;
    }),
    // Y Testimonios, con al menos un testimonio publicado.
    hayTestimoniosPublicados(workspace.id).catch((err: unknown) => {
      console.error("[fotoffice][website] no se pudo saber si hay testimonios publicados:", err);
      return false;
    }),
  ]);
  const enabledModuleKeys = withTestimoniosPage(withTrabajosPage(modulosEncendidos, hasPublishedTrabajos), hasPublishedTestimonios);
  const colors = resolveWebsiteColors(branding);
  // `?pagina=<clave>` dibuja esa página propia del borrador; sin ella (o con una clave que no
  // existe), el inicio. El menú se arma siempre con el inicio, como en el sitio.
  const homeBlocks = sections.pages.home ?? [];
  const paginaKey = typeof pagina === "string" ? pagina : "";
  const blocks = paginaKey !== HOME_PAGE_KEY && Object.hasOwn(sections.pageMeta, paginaKey) ? (sections.pages[paginaKey] ?? []) : homeBlocks;
  const navItems = toPreviewNav(
    resolveSiteNav({ workspaceSlug: "vista-previa", homeBlocks, enabledModuleKeys, hasPublishedSite: true, menu, personVocabulary, hasPublishedBlog, sections }),
  );
  // Los botones `/quien-soy` llevan a esa página del borrador. `muestra`: los bloques dinámicos
  // siguen mostrando sus ejemplos, como hasta ahora (no se leen datos reales acá).
  const dynamicData: WebsiteDynamicData = {
    muestra: true,
    paginasDelSitio: Object.fromEntries(
      Object.entries(sections.pageMeta).map(([key, meta]) => [meta.slug, `/website/preview?pagina=${encodeURIComponent(key)}`]),
    ),
  };
  const themeVars = {
    "--wsite-primary": colors.primaryColor,
    "--wsite-secondary": colors.secondaryColor,
    "--wsite-bg": colors.backgroundColor,
    "--wsite-text": colors.textColor,
    "--wsite-accent": colors.accentColor,
    ...onAccentVars(colors.accentColor),
    ...websiteDesignCssVars(designPresets),
  } as CSSProperties;

  return (
    <div className="min-h-screen">
      <div className="sticky top-0 z-20 flex items-center justify-between gap-3 bg-[var(--fo-text)] px-4 py-2.5 text-white text-sm">
        <span>Vista previa del borrador — esto todavía no es lo publicado.</span>
        <Link href="/website" className="underline underline-offset-2 shrink-0">
          Volver al editor
        </Link>
      </div>
      <div className="relative">
        <SiteFrame
          designPresets={designPresets}
          style={themeVars}
          header={
            <WebsiteHeaderView
              logoUrl={branding?.logoUrl ?? null}
              workspaceName={branding?.commercialName ?? workspace.name}
              navItems={navItems}
              designPresets={designPresets}
              homeHref="#"
              loginHref="#"
            />
          }
        >
          <WebsitePageRenderer blocks={blocks} colors={colors} designPresets={designPresets} dynamicData={dynamicData} />
        </SiteFrame>
      </div>
    </div>
  );
}
