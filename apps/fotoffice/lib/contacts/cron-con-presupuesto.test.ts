import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Barrera del presupuesto de tiempo de la corrida de contactos.
 *
 * El defecto que cuida no se ve en ninguna prueba de comportamiento porque no hay error: Vercel
 * corta la función a los 300 segundos y las instituciones del final de la lista simplemente no
 * se sincronizan. Pasó de verdad —la SFPR estuvo del 10/11 al 09/12 sin una sola pasada— y el
 * síntoma es una fecha vieja en pantalla, que se lee como «no hubo cambios».
 */
const RUTA = "app/api/cron/contactos-sync/route.ts";

describe("la corrida de contactos termina sola antes de que la corten", () => {
  const fuente = readFileSync(RUTA, "utf8");

  it("tiene un presupuesto de tiempo menor que el maxDuration", () => {
    const presupuesto = /const PRESUPUESTO_MS = ([\d_]+);/.exec(fuente);
    const maxDuration = /export const maxDuration = (\d+);/.exec(fuente);
    expect(presupuesto).not.toBeNull();
    expect(maxDuration).not.toBeNull();
    const ms = Number(presupuesto?.[1].replace(/_/g, ""));
    const limiteMs = Number(maxDuration?.[1]) * 1000;
    expect(ms).toBeGreaterThan(0);
    // Con margen de sobra: la institución que ya empezó tiene que poder terminar, y la
    // respuesta tiene que salir.
    expect(ms).toBeLessThanOrEqual(limiteMs - 60_000);
  });

  it("lo mira ANTES de empezar otra institución, no después", () => {
    // Mirarlo después no sirve de nada: el tiempo ya se gastó.
    const i = fuente.indexOf("for (const workspaceId of workspaces)");
    const j = fuente.indexOf("syncWorkspaceContacts(workspaceId)");
    expect(i).toBeGreaterThan(-1);
    expect(j).toBeGreaterThan(i);
    const entre = fuente.slice(i, j);
    expect(entre).toContain("PRESUPUESTO_MS");
  });

  it("dice cuántas quedaron sin atender, para que no parezca que no había nada que hacer", () => {
    expect(fuente).toContain("sinAtender");
  });
});
