import type { ReactNode } from "react";
import type { Metadata } from "next";
import localFont from "next/font/local";
import { buildSiteMetadata } from "@/lib/website/site-metadata";
import { loadSiteMetadataInput } from "@/lib/website/site-metadata.server";

/*
 * Letra clásica de los títulos de la galería (Cormorant Garamond), guardada en el proyecto como
 * Geist en `app/layout.tsx`: nunca se baja de Google. La usa `.fo-gal-titulo` (app/globals.css).
 */
const cormorant = localFont({
  variable: "--font-cormorant",
  src: [
    { path: "../../_fonts/cormorant-garamond-400.woff2", weight: "400", style: "normal" },
    { path: "../../_fonts/cormorant-garamond-600.woff2", weight: "600", style: "normal" },
  ],
});

/**
 * Ícono del estudio y vista previa al compartir (su logo), como en el resto del sitio público.
 * El título y el `noindex` los pone cada página y pisan a estos.
 */
export async function generateMetadata({ params }: { params: Promise<{ workspaceSlug: string }> }): Promise<Metadata> {
  const input = await loadSiteMetadataInput((await params).workspaceSlug);
  return input ? buildSiteMetadata(input) : {};
}

/**
 * El marco de la galería del cliente: sin el encabezado, el menú ni el pie del sitio público
 * (`PublicSiteShell` vive en `app/w/[workspaceSlug]/layout.tsx` y acá no se hereda).
 *
 * Nadie entra por esta dirección: el proxy reescribe `/w/<slug>/galeria/<token>[/...]` (y
 * `/galeria/<token>[/...]` en el dominio propio) a esta ruta. Ver lib/galerias/ruta-interna.ts.
 *
 * Cada página resuelve el estudio y el token por su cuenta (y responde 404 si no sirven). El
 * tema (claro u oscuro) lo pone la raíz de cada pantalla con `clasesTema`.
 */
export default function GaleriaClienteLayout({ children }: { children: ReactNode }) {
  return <div className={`${cormorant.variable} min-h-dvh`}>{children}</div>;
}
