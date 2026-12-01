import type { ReactNode } from "react";

/**
 * El marco de la galería del cliente: sin el encabezado, el menú ni el pie del sitio público
 * (`PublicSiteShell` vive en `app/w/[workspaceSlug]/layout.tsx` y acá no se hereda).
 *
 * Nadie entra por esta dirección: el proxy reescribe `/w/<slug>/galeria/<token>[/...]` (y
 * `/galeria/<token>[/...]` en el dominio propio) a esta ruta. Ver lib/galerias/ruta-interna.ts.
 *
 * Por ahora es un envoltorio simple; las tipografías y el tema de la galería se cargan acá más
 * adelante. Cada página resuelve el estudio y el token por su cuenta (y responde 404 si no sirven).
 */
export default function GaleriaClienteLayout({ children }: { children: ReactNode }) {
  return <div className="min-h-dvh">{children}</div>;
}
