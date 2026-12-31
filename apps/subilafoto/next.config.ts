import type { NextConfig } from "next";
import path from "node:path";
import { fileURLToPath } from "node:url";

const appDir = path.dirname(fileURLToPath(import.meta.url));

const nextConfig: NextConfig = {
  // Los tipos NO se chequean en el build de Vercel: el 10/12/2026 el paso «Running TypeScript»
  // se quedó sin memoria (SIGKILL) cada vez que cambió el esquema compartido de Prisma, y
  // SubiLaFoto dejó de publicarse aunque el código compilaba. Se chequean en GitHub Actions
  // (`.github/workflows/chequeos.yml`, «Chequear tipos de SubiLaFoto»), que frena el PR antes
  // del merge. Mismo criterio que FOTOFFICE, CompraMeLaFoto y Clickatón.
  // Si alguna vez se saca ese paso del workflow, hay que volver a prender esto.
  typescript: {
    ignoreBuildErrors: true,
  },
  // @repo/db no se transpila: se externaliza para conservar el Query Engine de Prisma.
  // Mismo criterio que fotoffice y clickaton — con webpack, el motor nativo no llega al
  // bundle si se transpila, y toda consulta falla en runtime.
  serverExternalPackages: ["@prisma/client", "@repo/db"],
  transpilePackages: ["@repo/payments"],
  // @repo/payments usa imports ESM con extensión .js apuntando a fuentes .ts.
  // Mismo criterio que apps/fotoffice y apps/clickaton, que consumen el mismo paquete.
  webpack: (config: { resolve?: Record<string, unknown> }) => {
    config.resolve = config.resolve ?? {};
    config.resolve.extensionAlias = {
      ...((config.resolve.extensionAlias as Record<string, string[]>) ?? {}),
      ".js": [".ts", ".tsx", ".js"],
      ".mjs": [".mts", ".mjs"],
    };
    return config;
  },
  outputFileTracingRoot: path.join(appDir, "../.."),
  outputFileTracingIncludes: {
    "/**": [
      "../../node_modules/.pnpm/@prisma+client@*/node_modules/.prisma/client/**",
      "../../node_modules/.pnpm/@prisma+client@*/node_modules/@prisma/client/**",
      "../../packages/db/prisma/**",
    ],
  },
  turbopack: {
    // Silencia la detección errónea de root por lockfiles fuera del monorepo.
    root: path.join(appDir, "../.."),
  },
};

export default nextConfig;
