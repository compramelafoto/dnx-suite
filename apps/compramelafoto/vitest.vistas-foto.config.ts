import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const root = path.dirname(fileURLToPath(import.meta.url));

/**
 * Config aislada para las pruebas de cómo se entregan las fotos de los álbumes (permisos y caché).
 * Usa el Vitest ya presente en el monorepo, igual que `vitest.payments.config.ts`.
 */
export default defineConfig({
  root,
  resolve: {
    alias: {
      "@": root,
    },
  },
  test: {
    environment: "node",
    include: ["app/api/photos/**/view/route.test.ts"],
  },
});
