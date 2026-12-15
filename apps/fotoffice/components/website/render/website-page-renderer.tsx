import type { CSSProperties } from "react";
import type { WebsitePageContent } from "@/lib/website/blocks";
import type { WebsiteColors } from "@/lib/website/branding-defaults";
import { DEFAULT_DESIGN_PRESETS, websiteDesignCssVars, type WebsiteDesignPresets } from "@/lib/website/design-presets";
import { anchorMapForBlocks } from "@/lib/website/navigation";
import type { WebsiteDynamicData } from "@/lib/website/dynamic-data";
import { BlockErrorBoundary } from "./block-error-boundary";
import { WebsiteBlockRenderer } from "./website-block-renderer";
import { DoodleMargin } from "./doodle-margin";
import { onAccentVars } from "@/lib/website/site-theme";

/**
 * Renderer real de una página de `WebsiteSections`: recibe los bloques de una página y los
 * renderiza en orden. `WebsitePageRenderer → WebsiteBlockRenderer → <Tipo>BlockView`.
 * Extensible: un bloque nuevo se agrega al registro de `WebsiteBlockRenderer`, nunca acá.
 *
 * `designPresets` es opcional (default = `DEFAULT_DESIGN_PRESETS`) para no romper ningún caller
 * viejo — pero todo caller nuevo debería pasarlo explícitamente.
 *
 * `dynamicData`: lo que los bloques dinámicos necesitan de otros módulos, ya leído en el
 * servidor (ver `lib/website/dynamic-data.ts`). Sólo lo pasa el sitio público; el builder no.
 */
export function WebsitePageRenderer({
  blocks,
  colors,
  designPresets = DEFAULT_DESIGN_PRESETS,
  dynamicData,
}: {
  blocks: WebsitePageContent;
  colors: WebsiteColors;
  designPresets?: WebsiteDesignPresets;
  dynamicData?: WebsiteDynamicData;
}) {
  const themeVars = {
    "--wsite-primary": colors.primaryColor,
    "--wsite-secondary": colors.secondaryColor,
    "--wsite-bg": colors.backgroundColor,
    "--wsite-text": colors.textColor,
    "--wsite-accent": colors.accentColor,
    ...onAccentVars(colors.accentColor),
    ...websiteDesignCssVars(designPresets),
  } as CSSProperties;

  const ordered = [...blocks].sort((a, b) => a.order - b.order);
  const animationClass =
    designPresets.animationPreset === "none" ? "" : designPresets.animationPreset === "soft" ? "wsite-anim-soft" : "wsite-anim-dynamic";
  const anchors = anchorMapForBlocks(blocks);
  const conDibujos = designPresets.decorationPreset === "doodles";

  return (
    <div
      style={{
        ...themeVars,
        backgroundColor: "var(--wsite-bg)",
        color: "var(--wsite-body-color)",
        fontFamily: "var(--wsite-body-font)",
        lineHeight: "var(--wsite-line-height)",
      }}
    >
      {ordered.length === 0 ? (
        <div className="px-6 py-24 text-center opacity-50" style={{ color: "var(--wsite-text)" }}>
          Esta página todavía no tiene secciones.
        </div>
      ) : (
        ordered.map((block, i) => (
          <BlockErrorBoundary key={block.id}>
            <div
              id={anchors.get(block.id)}
              // El encabezado transparente sólo flota sobre la página si ésta empieza con un banner
              // (ver `REGLA_ENCABEZADO_TRANSPARENTE` en `site-frame.tsx`).
              data-primer-bloque={i === 0 ? "" : undefined}
              className={`${animationClass} ${conDibujos ? "relative" : ""}`}
              style={animationClass ? { animationDelay: `${Math.min(i, 5) * 80}ms` } : undefined}
            >
              <WebsiteBlockRenderer block={block} data={dynamicData} />
              {conDibujos && block.type !== "HERO" ? <DoodleMargin index={i} /> : null}
            </div>
          </BlockErrorBoundary>
        ))
      )}
    </div>
  );
}
