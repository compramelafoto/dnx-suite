import type { Metadata, Viewport } from "next";

/**
 * App «Sobres» del celular del equipo: se instala en la pantalla de inicio (manifest propio,
 * alcance `/equipo`). Nunca se indexa.
 */
export const metadata: Metadata = {
  title: "Sobres",
  manifest: "/equipo/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Sobres", statusBarStyle: "default" },
  icons: {
    icon: [{ url: "/equipo/icono-192.png", sizes: "192x192", type: "image/png" }],
    apple: [{ url: "/equipo/icono-192.png", sizes: "192x192", type: "image/png" }],
  },
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
  referrer: "no-referrer",
  // Next emite sólo `mobile-web-app-capable`; los iPhone con iOS viejo todavía leen la etiqueta de Apple.
  other: { "apple-mobile-web-app-capable": "yes" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#ffffff",
};

export default function EquipoLayout({ children }: { children: React.ReactNode }) {
  return <main className="min-h-dvh bg-[#f9fafb]">{children}</main>;
}
