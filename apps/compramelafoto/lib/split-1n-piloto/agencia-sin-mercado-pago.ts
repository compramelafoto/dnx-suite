import type { PilotoConfig } from "./config";

/** Vuelve a ofrecer «Pagar con Mercado Pago» en los álbumes de agencia, aunque no reparta. */
export const AGENCIA_CON_MERCADO_PAGO_FLAG = "DNX_CLF_SPLIT_1N_AGENCIA_CON_MERCADO_PAGO" as const;

/**
 * En un álbum de agencia cada fotógrafo del equipo cobra lo suyo. La tarjeta reparte; el botón
 * «Pagar con Mercado Pago» sin reparto manda todo a la agencia. Mientras ese botón no reparta
 * (`planBSplit` apagado), en esos álbumes no se ofrece.
 *
 * Se sigue ofreciendo si la tarjeta no puede cobrar (piloto apagado, sin clave pública o la
 * agencia sin cuenta para el reparto): ahí es la única forma de pagar y no se pierde la venta.
 */
export function ocultarMercadoPagoEnAgencia(params: {
  config: PilotoConfig;
  /** Dueño de la agencia del álbum, o null si el álbum no es de una agencia. */
  agenciaOwnerUserId: number | null;
  env?: NodeJS.ProcessEnv;
}): boolean {
  const { config, agenciaOwnerUserId } = params;
  if (agenciaOwnerUserId == null) return false;
  if ((params.env ?? process.env)[AGENCIA_CON_MERCADO_PAGO_FLAG]?.trim().toLowerCase() === "true") return false;
  if (!config.enabled || !config.publicKey || !config.equipoAgencia || config.planBSplit) return false;
  return config.receiverByUserId.has(agenciaOwnerUserId);
}
