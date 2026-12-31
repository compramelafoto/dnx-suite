import type { NextConfig } from "next";
import path from "node:path";
import { fileURLToPath } from "node:url";

const appDir = path.dirname(fileURLToPath(import.meta.url));
const monorepoRoot = path.join(appDir, "../..");

const nextConfig: NextConfig = {
  /*
   * El tope de las acciones de servidor es 1 MB si no se dice nada. La postulación de jurados
   * manda la foto de perfil por una acción y la noche del 12/12 dos altas de Santa Fe en Foco
   * murieron con «Body exceeded 1 MB limit» sin que la persona viera un mensaje útil. Vercel
   * corta en 4,5 MB, así que se sube a 4 MB; la foto igual se achica en el navegador.
   */
  experimental: {
    serverActions: {
      bodySizeLimit: "4mb",
    },
  },
  // El chequeo de tipos se apagó acá y corre en GitHub (.github/workflows/chequeos.yml).
  // En Vercel se quedaba sin memoria en "Running TypeScript" y mataba el deploy con
  // SIGKILL: el 09-10/10/2026 cayeron así casi todos los deploys de producción.
  // Si alguna vez se saca el paso del workflow, hay que volver a prender esto o nadie
  // estaría chequeando tipos en ningún lado.
  typescript: {
    ignoreBuildErrors: true,
  },
  /**
   * pdf-to-png-converter → @napi-rs/canvas (binarios nativos). Turbopack no puede empaquetarlos;
   * deben resolverse en runtime con require en Node (Vercel incluye el paquete en node_modules).
   */
  serverExternalPackages: [
    "pdf-to-png-converter",
    "@napi-rs/canvas",
    "@prisma/client",
    "@repo/db",
    /*
     * El diseñador (diplomas e imágenes de ganadores) rasteriza con `mupdf`, que es WebAssembly:
     * un solo archivo igual para todos los sistemas, apto Vercel. El bundler no sabe empaquetar
     * su `.wasm` de 10 MB; lo carga Node en tiempo de ejecución. `sharp` prepara las fotos.
     */
    "mupdf",
    "sharp",
  ],
  transpilePackages: [
    "@repo/auth",
    "@repo/quick-search",
    "@repo/jury-ranking",
    "@repo/payments",
    // El diseñador compartido con FOTOFFICE, Clickatón y ComprameLaFoto (TypeScript fuente).
    "@repo/design-studio",
    "@repo/template-editor-core",
    "@repo/template-editor-ui",
  ],
  outputFileTracingRoot: monorepoRoot,
  /**
   * Prisma en las funciones de Vercel: solo lo que Node necesita para ejecutar en Linux.
   *
   * Antes se incluían `.prisma/client/**` y `@prisma/client/**` enteros en todas las rutas. Eso
   * metía en cada función los tipos (`index.d.ts` ≈ 80 MB), el motor de macOS, las variantes
   * edge/wasm y `@prisma/client/runtime` completo (≈ 73 MB de wasm en base64 y source maps), y
   * "dashboard/concursos/[id]/diplomas" llegaba a 251 MB (tope: 250). Excluir después no
   * alcanzaba: el comodín `/**` del include volvía a agregar todo.
   *
   * Al ejecutar, la cadena es: `@prisma/client/default.js` → `.prisma/client/default.js` →
   * (`#main-entry-point`, condición `node`, declarada en su `package.json`) `index.js` →
   * `@prisma/client/runtime/library.js` + `libquery_engine-rhel-openssl-3.0.x.so.node`. El esquema
   * ya viaja dentro de `index.js`; `schema.prisma` se suma solo como respaldo (pesa < 1 MB).
   * Las migraciones no se usan en runtime: las corre el deploy, no el cliente.
   */
  outputFileTracingIncludes: {
    "/**": [
      "../../node_modules/.pnpm/@prisma+client@*/node_modules/.prisma/client/*.js",
      "../../node_modules/.pnpm/@prisma+client@*/node_modules/.prisma/client/package.json",
      "../../node_modules/.pnpm/@prisma+client@*/node_modules/.prisma/client/schema.prisma",
      "../../node_modules/.pnpm/@prisma+client@*/node_modules/.prisma/client/libquery_engine-rhel-openssl-3.0.x.so.node",
      "../../node_modules/.pnpm/@prisma+client@*/node_modules/@prisma/client/*.js",
      "../../node_modules/.pnpm/@prisma+client@*/node_modules/@prisma/client/package.json",
      "../../node_modules/.pnpm/@prisma+client@*/node_modules/@prisma/client/runtime/library.js",
      "../../node_modules/.pnpm/@prisma+client@*/node_modules/@prisma/client/runtime/index-browser.js",
      "../../packages/db/prisma/schema.prisma",
    ],
    /*
     * El motor de rasterizado del diseñador, sólo en las rutas que dibujan: el `.wasm` pesa 10 MB
     * y Next lo copia una vez por función; aplicado a todas, el build se queda sin disco (pasó en
     * Clickatón). La emisión de diplomas corre como acción de servidor de sus páginas.
     */
    ...Object.fromEntries(
      [
        "/dashboard/concursos/[id]/diplomas",
        "/dashboard/tools/diplomas-masivos",
        "/api/fotorank/diplomas/templates/[templateId]/preview",
        "/api/fotorank/contests/[contestId]/ganadores/[entryId]/[format]",
        "/api/fotorank/contests/[contestId]/ganadores/zip",
      ].map((ruta) => [
        ruta,
        [
          "../../node_modules/.pnpm/mupdf@*/node_modules/mupdf/dist/*.js",
          "../../node_modules/.pnpm/mupdf@*/node_modules/mupdf/dist/*.wasm",
          "../../node_modules/.pnpm/mupdf@*/node_modules/mupdf/package.json",
        ],
      ]),
    ),
  },
  /**
   * Segunda barrera, por si el rastreo automático de Next (o un include futuro) vuelve a sumar
   * lo que no corre en Linux: tipos, motores de macOS, variantes edge/wasm y source maps.
   */
  outputFileTracingExcludes: {
    "/**": [
      "../../node_modules/.pnpm/@prisma+client@*/node_modules/.prisma/client/*.d.ts",
      "../../node_modules/.pnpm/@prisma+client@*/node_modules/.prisma/client/libquery_engine-darwin*",
      "../../node_modules/.pnpm/@prisma+client@*/node_modules/.prisma/client/query_engine_bg.wasm",
      "../../node_modules/.pnpm/@prisma+client@*/node_modules/@prisma/client/**/*.d.ts",
      "../../node_modules/.pnpm/@prisma+client@*/node_modules/@prisma/client/**/*.d.mts",
      "../../node_modules/.pnpm/@prisma+client@*/node_modules/@prisma/client/runtime/*.map",
      "../../node_modules/.pnpm/@prisma+client@*/node_modules/@prisma/client/runtime/*.wasm-base64.*",
      "../../node_modules/.pnpm/@prisma+client@*/node_modules/@prisma/client/runtime/query_*",
    ],
    /* Fuente embebida en la marca de agua de las vistas previas que se le dan a FOTOFFICE. */
    "/api/fotorank/external/entry-image": ["./assets/fonts/Roboto-Regular.ttf"],
  },
  /** Playwright y otros clientes que usan 127.0.0.1 necesitan HMR; sin esto Next 16 bloquea el bundle y no hidrata. */
  allowedDevOrigins: ["127.0.0.1", "localhost"],
  turbopack: {
    root: monorepoRoot,
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "images.unsplash.com",
        pathname: "/**",
      },
    ],
  },
};

export default nextConfig;
