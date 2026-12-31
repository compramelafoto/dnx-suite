import type { NextConfig } from "next";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildConsentCsp } from "./lib/mcp-oauth/csp";

const appDir = path.dirname(fileURLToPath(import.meta.url));
const monorepoRoot = path.join(appDir, "../..");

// vercel.live siempre permitido (Vercel lo inyecta en previews; en prod no se carga)
// va.vercel-scripts.com: Vercel Web Analytics en desarrollo y previews. En
// producción el script se sirve desde /_vercel/insights (mismo origen), pero
// sin este origen la analítica de las landings /dnx no carga fuera de prod.
// connect.facebook.net: píxel de Meta para medir campañas pagas (components/analytics/MetaPixel.tsx).
// Card Payment Brick (homologation) — official MP origins only (no wildcards).
// Observed Brick frames: sdk / http2.mlstatic / secure-fields / mercadolibre.com (device).
const scriptSrcValue =
  "'self' 'unsafe-inline' 'unsafe-eval' https://sdk.mercadopago.com https://www.mercadopago.com https://www.mercadopago.com.ar https://http2.mlstatic.com https://secure-fields.mercadopago.com https://www.mercadolibre.com https://vercel.live https://va.vercel-scripts.com https://connect.facebook.net";

const frameSrcValue = [
  "https://www.mercadopago.com",
  "https://www.mercadopago.com.ar",
  "https://sdk.mercadopago.com",
  "https://http2.mlstatic.com",
  "https://secure-fields.mercadopago.com",
  "https://www.mercadolibre.com",
  "https://www.youtube.com",
  "https://www.youtube-nocookie.com",
  "https://vercel.live",
  "https://www.google.com",
  "https://maps.google.com",
  // Formulario de consulta de DNX Estudio en las landings /dnx (components/dnx/DnxPresupuesto.tsx).
  "https://fotoffice.com",
].join(" ");

const csp = [
  "default-src 'self'",
  `script-src ${scriptSrcValue}`,
  `script-src-elem ${scriptSrcValue}`,
  `script-src-attr ${scriptSrcValue}`,
  `worker-src 'self' 'unsafe-inline' 'unsafe-eval' blob:`,
  "style-src 'self' 'unsafe-inline' https:",
  "img-src 'self' data: blob: https:",
  "connect-src 'self' blob: https: https://api.mercadopago.com https://api.mercadolibre.com https://events.mercadopago.com https://auth.mercadopago.com https://sdk.mercadopago.com https://http2.mlstatic.com https://secure-fields.mercadopago.com https://www.mercadolibre.com https://vercel.live wss://vercel.live",
  `frame-src ${frameSrcValue}`,
  "child-src 'self' blob: https://secure-fields.mercadopago.com https://www.mercadolibre.com https://sdk.mercadopago.com https://http2.mlstatic.com",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self' https://www.mercadopago.com https://www.mercadopago.com.ar",
  "frame-ancestors *",
  "font-src 'self' https://fonts.gstatic.com data:",
].join("; ");

/** Evita que el trace de `/api/photos/[id]/view` empaquete assets estáticos pesados (límite Vercel 250 MB). */
const photoViewTraceExcludes = [
  "./data/**",
  "./public/**",
  "./docs/**",
  "./scripts/**",
  "./visual-checks/**",
  "./app/lab/**",
  "./*.md",
  "./**/*.md",
  "node_modules/@swc/**",
  "node_modules/@esbuild/**",
  "node_modules/terser/**",
  "node_modules/webpack/**",
  "node_modules/@img/sharp-libvips-linuxmusl-x64/**",
  "node_modules/@img/sharp-linuxmusl-x64/**",
];

const nextConfig: NextConfig = {
  // Reduce parallel workers during typecheck/static generation (Vercel 8–16 GB builders).
  experimental: {
    cpus: 1,
  },
  // El chequeo de tipos NO corre en el build: corre en CI, antes de mergear.
  //
  // Por qué. `next build` compila esta app en 3 minutos y después se quedaba
  // colgado en "Running TypeScript" hasta que la máquina de Vercel lo mataba
  // por falta de memoria. Son 250 páginas y 579 rutas de API: `tsc` necesita
  // más de los 7 GB que tiene el build, y por eso NINGÚN deploy llegaba a
  // producción. Apagarlo acá no afloja el control, lo mueve: el workflow
  // `.github/workflows/chequeos.yml` corre `typecheck` en cada pull request
  // contra main, así un error de tipos frena el merge en vez de frenar el
  // despliegue.
  //
  // Si alguna vez se saca el workflow, hay que volver a prender esto o nadie
  // estaría chequeando tipos en ningún lado.
  typescript: {
    ignoreBuildErrors: true,
  },
  // Evita que un pnpm-lock.yaml fuera del monorepo hijackee la resolución de @prisma/client.
  outputFileTracingRoot: monorepoRoot,
  transpilePackages: [
    "@repo/quick-search",
    "@repo/guided-tour",
    "@repo/dnx-bot",
    "@repo/db",
    "@repo/gear",
    "@repo/partners",
    "@repo/auth",
    "@repo/auth-ui",
    "@repo/auth-guards",
    "@repo/payments",
    "@repo/design-system",
    "@repo/cuanto-cobro-core",
    "@repo/template-editor-core",
    "@repo/template-editor-ui",
    "@mercadopago/sdk-react",
  ],
  serverExternalPackages: [
    "sharp",
    "sanitize-html",
    // Binario nativo del rasterizado de PDF: si webpack intenta empaquetarlo, falla el build.
    // Llega acá por @repo/template-editor-core → @repo/design-studio. Mismo criterio que
    // apps/fotoffice, que consume el mismo paquete.
    "pdf-to-png-converter",
    "@napi-rs/canvas",
    // Los diseños aprobados (`lib/design-v2/render.ts`) se rasterizan a JPG con `mupdf`, que es
    // WebAssembly: igual en todos los sistemas, corre en Vercel. Webpack no sabe empaquetar su
    // `.wasm`; lo carga Node en tiempo de ejecución. Mismo criterio que FOTOFFICE y Clickatón.
    "mupdf",
  ],
  // @repo/payments usa imports ESM con extensión .js apuntando a fuentes .ts.
  webpack: (config, { isServer, dev }) => {
    /**
     * En Vercel, sin caché de webpack: el caché restaurado del deploy anterior crece hasta que
     * cargarlo pasa los 8 GB de la máquina y el build muere sin mensaje (15/10/2026). Mismo
     * arreglo que FOTOFFICE (PR 459). En local el caché sigue (sin `VERCEL`).
     */
    if (!dev && process.env.VERCEL) config.cache = false;

    config.resolve = config.resolve ?? {};
    config.resolve.extensionAlias = {
      ...(config.resolve.extensionAlias ?? {}),
      ".js": [".ts", ".tsx", ".js"],
      ".mjs": [".mts", ".mjs"],
    };

    if (isServer) {
      // `serverExternalPackages` no alcanza: el import de pdf-to-png-converter vive DENTRO
      // de @repo/design-studio, y ese sí se transpila (llega por @repo/template-editor-core),
      // así que webpack lo resuelve y termina intentando empaquetar el binario de skia.
      // Externalizarlo a mano es lo que lo saca del grafo. Copiado de apps/fotoffice.
      //
      // CompraMeLaFoto no rasteriza: la vista previa de plantillas usa el renderer propio.
      // Esto existe para que el código del módulo de diseño no rompa la compilación.
      const externals = Array.isArray(config.externals) ? config.externals : [config.externals];
      config.externals = [
        ...externals.filter(Boolean),
        ({ request }: { request?: string }, callback: (err?: unknown, result?: string) => void) => {
          if (
            request === "pdf-to-png-converter" ||
            request === "@napi-rs/canvas" ||
            request?.startsWith("@napi-rs/canvas-") ||
            // Las historias de Instagram (`lib/social/`) llaman a `sharp` desde
            // @repo/social-pieces, que se transpila: sin esto webpack empaqueta sharp y no
            // puede cargar su binario («Could not load the "sharp" module»). Así se usa el
            // sharp instalado de la app, el mismo que ya corre en Vercel.
            request === "sharp"
          ) {
            return callback(undefined, `commonjs ${request}`);
          }
          // `mupdf` es ESM con `await` en el nivel superior: va como `import()` nativo.
          if (request === "mupdf") {
            return callback(undefined, "import mupdf");
          }
          return callback();
        },
      ];
    }

    return config;
  },
  images: {
    localPatterns: [
      {
        pathname: "/**",
      },
    ],
    remotePatterns: [
      {
        protocol: "https",
        hostname: "api.qrserver.com",
        pathname: "/v1/create-qr-code/**",
      },
      {
        protocol: "https",
        hostname: "*.r2.cloudflarestorage.com",
        pathname: "/**",
      },
      {
        protocol: "https",
        hostname: "*.r2.dev",
        pathname: "/**",
      },
      {
        protocol: "https",
        hostname: "images.unsplash.com",
        pathname: "/**",
      },
    ],
  },
  async redirects() {
    return [
      // La página de Ceci Donnelly se llamaba «donelly» (mal escrito): los links viejos siguen andando.
      {
        source: "/donelly",
        destination: "/donnelly",
        permanent: true,
      },
      {
        source: "/donelly/:path*",
        destination: "/donnelly/:path*",
        permanent: true,
      },
      {
        source: "/organizadores",
        destination: "/organizador",
        permanent: true,
      },
      {
        source: "/Organizadores",
        destination: "/organizador",
        permanent: true,
      },
      // camofduty.com cuelga de este proyecto y lleva a Cam Of Duty.
      // Temporal (307) para poder darle su propia app más adelante.
      {
        source: "/",
        has: [{ type: "host", value: "camofduty.com" }],
        destination: "https://www.compramelafoto.com/camofduty",
        permanent: false,
      },
      {
        source: "/camofduty/:path*",
        has: [{ type: "host", value: "camofduty.com" }],
        destination: "https://www.compramelafoto.com/camofduty/:path*",
        permanent: false,
      },
      {
        source: "/:path*",
        has: [{ type: "host", value: "camofduty.com" }],
        destination: "https://www.compramelafoto.com/camofduty/:path*",
        permanent: false,
      },
    ];
  },
  async rewrites() {
    return [
      {
        source: "/fotografoescolar",
        destination: "/land/fotografo-escolar",
      },
      {
        source: "/escuelas",
        destination: "/land/escuelas-leads",
      },
      {
        source: "/Escuelas",
        destination: "/land/escuelas-leads",
      },
    ];
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(self)",
          },
        ],
      },
      // App «Sobres» del celular del equipo: lee el QR con la cámara trasera. Va después de la regla general
      // para pisar su `Permissions-Policy` (con dos reglas que coinciden, gana la última); el resto sigue sin cámara.
      ...["/equipo", "/equipo/:path*"].map((source) => ({
        source,
        headers: [{ key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=(self)" }],
      })),
      // Pantallas de consentimiento de los conectores de Claude (fotógrafos y admin): un clic autoriza, así que no pueden mostrarse dentro de un marco ajeno.
      ...["/conectar/claude", "/conectar/claude-admin"].map((source) => ({
        source,
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: buildConsentCsp(csp) },
          { key: "Cache-Control", value: "no-store" },
        ],
      })),
      // Enlace secreto del lote para el laboratorio, QR del sobre del pedido y código de vinculación del celular: el código va en la URL, que no se filtre ni se guarde.
      ...["/lab/lote/:path*", "/api/lab-lote/:path*", "/q/:path*", "/api/e/:path*", "/pedido/entrega/:path*", "/equipo/vincular/:path*"].map((source) => ({
        source,
        headers: [
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "Cache-Control", value: "no-store" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      })),
    ];
  },
  outputFileTracingIncludes: {
    "/api/photos/**": ["./assets/fonts/Roboto-Regular.ttf", "./assets/watermark.png"],
    /*
     * El motor que pasa el diseño aprobado a JPG. Solo en la ruta que lo usa: el `.wasm` pesa
     * 10 MB y Next lo copia una vez por función (aplicado a todas, el build se queda sin disco).
     */
    "/api/fotografo/disenos/[id]/approve": [
      "../../node_modules/.pnpm/mupdf@*/node_modules/mupdf/dist/*.js",
      "../../node_modules/.pnpm/mupdf@*/node_modules/mupdf/dist/*.wasm",
      "../../node_modules/.pnpm/mupdf@*/node_modules/mupdf/package.json",
    ],
  },
  outputFileTracingExcludes: {
    "/api/photos/**": photoViewTraceExcludes,
    "/api/**": ["./data/**", "./public/**", "./visual-checks/**", "./*.md", "./**/*.md"],
  },
};

export default nextConfig;
