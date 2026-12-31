"use client";

import dynamic from "next/dynamic";
import type { ToolSlug } from "@/lib/camofduty/tools/catalog";

/*
 * Las herramientas se dibujan sólo en el navegador: los diagramas usan
 * trigonometría y el servidor y el navegador redondean distinto el último
 * decimal, lo que rompía la hidratación de los SVG.
 */
const loading = () => <div className="cod-tool cod-tool--loading" aria-busy="true" />;

const TOOL_COMPONENTS: Record<ToolSlug, React.ComponentType> = {
  "profundidad-de-campo": dynamic(() => import("./DepthOfFieldTool"), { ssr: false, loading }),
  "triangulo-de-exposicion": dynamic(() => import("./ExposureTriangleTool"), { ssr: false, loading }),
  "angulo-de-vision": dynamic(() => import("./FieldOfViewTool"), { ssr: false, loading }),
  movimiento: dynamic(() => import("./MotionTool"), { ssr: false, loading }),
  "luz-y-distancia": dynamic(() => import("./LightDistanceTool"), { ssr: false, loading }),
  "temperatura-de-color": dynamic(() => import("./ColorTemperatureTool"), { ssr: false, loading }),
  composicion: dynamic(() => import("./CompositionTool"), { ssr: false, loading }),
};

export default function ToolRenderer({ slug }: { slug: ToolSlug }) {
  const Tool = TOOL_COMPONENTS[slug];
  return <Tool />;
}
