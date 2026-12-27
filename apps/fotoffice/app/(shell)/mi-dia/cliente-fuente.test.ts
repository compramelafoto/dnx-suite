import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * El CI no corre `next build`: si `MiDiaCliente` ("use client") arrastrara, aunque sea de rebote,
 * un módulo de servidor (`server-only`, Prisma, `datos.ts`), recién fallaría el deploy. Se siguen
 * los `import` que no son `import type`; una acción ("use server") corta el camino porque al
 * navegador sólo llega la referencia.
 */
const RAIZ = join(__dirname, "..", "..", "..");
const PROHIBIDO = /["']server-only["']|["']node:|from ["']@repo\/db["']/;

function resolverImport(desde: string, ruta: string): string | null {
  const base = ruta.startsWith("@/") ? join(RAIZ, ruta.slice(2)) : ruta.startsWith(".") ? resolve(dirname(desde), ruta) : null;
  if (!base) return null;
  for (const c of [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts"), join(base, "index.tsx")]) {
    if (existsSync(c) && /\.(ts|tsx)$/.test(c)) return c;
  }
  return null;
}

function alcanzables(entrada: string): { archivo: string; fuente: string }[] {
  const vistos = new Map<string, string>();
  const pendientes = [entrada];
  while (pendientes.length > 0) {
    const a = pendientes.pop()!;
    if (vistos.has(a)) continue;
    const fuente = readFileSync(a, "utf8");
    vistos.set(a, fuente);
    if (/^\s*["']use server["']/.test(fuente)) continue;
    for (const m of fuente.matchAll(/^import\s+(type\s+)?([\s\S]*?)\sfrom\s+["']([^"']+)["'];?/gm)) {
      if (m[1]) continue;
      const r = resolverImport(a, m[3]!);
      if (r) pendientes.push(r);
    }
  }
  return [...vistos].map(([archivo, fuente]) => ({ archivo, fuente }));
}

describe("«Mi día»: el componente de cliente no arrastra código de servidor", () => {
  it("MiDiaCliente sólo llega a módulos puros y a sus acciones", () => {
    const entrada = join(__dirname, "MiDiaCliente.tsx");
    const archivos = alcanzables(entrada);
    // Que el recorrido de verdad siga los imports (si no, la prueba pasaría vacía).
    expect(archivos.map((a) => a.archivo)).toContain(join(__dirname, "acciones.ts"));
    const malos = archivos.filter((a) => !/^\s*["']use server["']/.test(a.fuente) && PROHIBIDO.test(a.fuente)).map((a) => a.archivo);
    expect(malos).toEqual([]);
    expect(readFileSync(entrada, "utf8")).not.toMatch(/lib\/mi-dia\/datos/);
  });
  it("RespuestasParaAprobar tampoco", () => {
    const archivos = alcanzables(join(__dirname, "RespuestasParaAprobar.tsx"));
    expect(archivos.map((a) => a.archivo)).toContain(join(__dirname, "acciones-respuestas.ts"));
    expect(archivos.filter((a) => !/^\s*["']use server["']/.test(a.fuente) && PROHIBIDO.test(a.fuente))).toEqual([]);
  });
});
