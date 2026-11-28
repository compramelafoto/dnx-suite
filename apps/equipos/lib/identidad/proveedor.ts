import type { ProviderResult } from "./resultado";
import { DiditProvider } from "./proveedor-didit";
import { PropioProvider } from "./proveedor-propio";
import { SimulatedProvider, simuladorPermitido } from "./proveedor-simulado";

/** Un aviso con firma válida que no cambia nada (p. ej. «en curso»): se responde 200 y se descarta. */
export type WebhookIgnorado = { ignorado: string };

export interface IdentityProvider {
  name: string;
  startSession(input: {
    userId: number;
    returnUrl: string;
  }): Promise<{ redirectUrl: string; providerRef: string }>;
  /** `null` = firma inválida (o cuerpo ilegible). */
  parseWebhook(rawBody: string, headers: Headers): Promise<ProviderResult | WebhookIgnorado | null>;
}

export function getIdentityProvider(): IdentityProvider {
  const name = process.env.IDENTITY_PROVIDER;
  if (name === "simulado") {
    if (!simuladorPermitido()) {
      throw new Error("El proveedor de identidad simulado no puede usarse en producción.");
    }
    return new SimulatedProvider();
  }
  if (name === "propio") return new PropioProvider();
  if (name === "didit") return new DiditProvider();
  throw new Error(`Proveedor de identidad no configurado: ${name ?? "(vacío)"}`);
}
